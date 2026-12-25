/**
 * Express router — OpenAI-compatible LLM proxy with multi-provider routing.
 *
 * Supports:
 *   - Multiple providers (OpenAI, Anthropic, Ollama) configured at startup
 *   - Model-based routing: "anthropic/claude-3.5-sonnet" → anthropic provider
 *   - Header-based routing: X-LLM-Provider: ollama → ollama provider
 *   - Fire-and-forget inference metering via an injected InferenceSink
 *   - Streaming chat completions relayed as server-sent events
 *   - /v1/usage reporting endpoint for external usage submission
 */

import { Logger } from '@pgpmjs/logger';
import { Router } from 'express';

import { BadRequestError } from './errors';
import { listServedModels, MODEL_LIST_HINT } from './models';
import { buildProviderHeaders, resolveProvider, resolveUpstreamUrl } from './providers';
import { relayEventStream, withUsageStreamOptions } from './streaming';
import {
  providerName,
  transformChatRequest,
  transformChatResponse,
  transformEmbedRequest,
  transformEmbedResponse
} from './transforms';
import type { AgenticServerOptions, InferenceAttribution, ResolvedProvider } from './types';

const log = new Logger('agentic-server');

/**
 * Answer a request the gateway rejects itself — before any upstream call —
 * with `400`, or report that `err` was something else. A client mistake must
 * not be metered or reported as a provider failure.
 */
/**
 * A signal that fires when the caller hangs up before its response is sent, so
 * the upstream call it was waiting on stops too: a worker restart or a timed-out
 * caller otherwise leaves the provider computing an answer nobody reads, billed
 * and holding the provider's capacity from the retry that replaces it. The
 * request stream's own 'close' fires as soon as its body is consumed, so the
 * response is what reports the disconnect.
 */
function abortOnHangUp(res: any): AbortSignal {
  const abort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  return abort.signal;
}

function rejectBadRequest(res: any, err: unknown): boolean {
  if (!(err instanceof BadRequestError)) return false;
  res.status(err.status).json({ error: { message: err.message } });
  return true;
}

function selectProvider(options: AgenticServerOptions, req: any, res: any): ResolvedProvider | undefined {
  try {
    return resolveProvider(options, req.body?.model, req.get('X-LLM-Provider'));
  } catch (err) {
    if (rejectBadRequest(res, err)) return undefined;
    throw err;
  }
}

/** How long an upstream reason may be before it stops being a message. */
const UPSTREAM_REASON_LIMIT = 300;

/**
 * Name the upstream reason in the message itself.
 *
 * Harnesses surface `error.message` and nothing else, so a bare
 * `LLM provider error: 400` reached a run as an unattributable failure while the
 * reason — a rejected request shape, a missing key, an unknown model — sat
 * unread in `error.upstream`.
 */
function upstreamErrorMessage(
  provider: ResolvedProvider,
  status: number,
  body: string
): string {
  const parsed = ((): string => {
    try {
      const error = (JSON.parse(body) as { error?: unknown }).error;
      if (typeof error === 'string') return error;
      const message = (error as { message?: unknown } | undefined)?.message;
      return typeof message === 'string' ? message : body;
    } catch {
      // Not every provider answers an error with JSON; the raw body is the reason.
      return body;
    }
  })().trim().replace(/\s+/g, ' ');

  const reason = parsed.length > UPSTREAM_REASON_LIMIT
    ? `${parsed.slice(0, UPSTREAM_REASON_LIMIT)}…`
    : parsed;

  const message = reason
    ? `${provider.type} provider error ${status}: ${reason}`
    : `${provider.type} provider error ${status}`;

  // 404 is how every dialect answers a model it does not serve, and a run
  // configured with one fails on its first call: say where the served ones are.
  return status === 404 ? `${message} — ${MODEL_LIST_HINT}` : message;
}

/**
 * Who the call is for and which task it is a cost of. Identity comes from the
 * caller's identity headers; task linkage from the correlation headers the
 * runtimes forward (`X-Invocation-Id`, `X-Job-Id`, `X-Attempt`, `X-Run-Id`).
 * `X-Attempt` must be a non-negative integer or it is dropped.
 */
export const readAttribution = (req: any): InferenceAttribution => {
  const rawAttempt = req.get('X-Attempt');
  const attempt = typeof rawAttempt === 'string' && /^\d+$/.test(rawAttempt) ? Number(rawAttempt) : undefined;
  return {
    databaseId: req.get('X-Database-Id'),
    entityId: req.get('X-Entity-Id'),
    actorId: req.get('X-Actor-Id'),
    invocationId: req.get('X-Invocation-Id'),
    jobId: req.get('X-Job-Id'),
    attempt,
    runId: req.get('X-Run-Id')
  };
};

export const createRouter = (options: AgenticServerOptions): Router => {
  const router = Router();
  // Metering is backend-agnostic: the caller injects an InferenceSink. When
  // none is provided, no usage is recorded.
  const sink = options.inferenceSink;

  // POST /v1/chat/completions — multi-provider LLM proxy
  router.post('/v1/chat/completions', async (req: any, res: any) => {
    const databaseId = req.get('X-Database-Id');
    if (!databaseId) {
      res.status(400).json({ error: { message: 'X-Database-Id is required' } });
      return;
    }
    const attribution = readAttribution(req);
    const { entityId } = attribution;
    const startTime = process.hrtime.bigint();

    const provider = selectProvider(options, req, res);
    if (!provider) return;

    log.info('chat/completions', {
      databaseId,
      entityId,
      provider: provider.type,
      model: req.body?.model
    });

    // Only the OpenAI-compatible wire carries stream frames the gateway can
    // relay; translating Ollama's or Anthropic's stream formats is separate
    // work, and answering a stream request with a whole JSON body would break
    // the client silently.
    const streaming = req.body?.stream === true;
    if (streaming && provider.type !== 'openai') {
      res.status(501).json({
        error: {
          message: `streaming is not supported for provider type '${provider.type}'`
        }
      });
      return;
    }

    try {
      const upstreamUrl = resolveUpstreamUrl(provider, '/v1/chat/completions');
      const transformed = transformChatRequest(provider, req.body || {});
      const body = streaming ? withUsageStreamOptions(transformed) : transformed;
      const headers = buildProviderHeaders(provider, {
        opencodeSession: req.get('x-opencode-session')
      });

      const upstream = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: abortOnHangUp(res)
      });

      const latencyMs = Number(process.hrtime.bigint() - startTime) / 1e6;

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        log.error('upstream error', { status: upstream.status, provider: provider.type, body: text });

        if (sink) {
          sink.logInference({
            ...attribution,
            model: String(req.body?.model || body.model || ''),
            provider: provider.type,
            service: 'chat',
            operation: 'chat/completions',
            inputTokens: 0, outputTokens: 0, totalTokens: 0,
            latencyMs,
            status: 'error',
            errorType: `upstream_${upstream.status}`
          });
        }

        res.status(upstream.status).json({
          error: { message: upstreamErrorMessage(provider, upstream.status, text), upstream: text }
        });
        return;
      }

      if (streaming) {
        const streamUsage = await relayEventStream(upstream, res);
        const streamLatencyMs = Number(process.hrtime.bigint() - startTime) / 1e6;

        log.info('inference complete', {
          databaseId,
          provider: provider.type,
          model: req.body?.model,
          promptTokens: streamUsage?.prompt_tokens,
          completionTokens: streamUsage?.completion_tokens,
          streamed: true
        });

        if (sink) {
          sink.logInference({
            ...attribution,
            model: String(req.body?.model || body.model || ''),
            provider: provider.type,
            service: 'chat',
            operation: 'chat/completions',
            inputTokens: streamUsage?.prompt_tokens || 0,
            outputTokens: streamUsage?.completion_tokens || 0,
            totalTokens: streamUsage?.total_tokens || 0,
            latencyMs: streamLatencyMs,
            status: 'ok',
            ...(streamUsage ? { rawUsage: streamUsage } : {})
          });
        }
        return;
      }

      const data = await upstream.json() as Record<string, unknown>;
      const { body: responseBody, usage } = transformChatResponse(data, provider);

      log.info('inference complete', {
        databaseId,
        provider: provider.type,
        model: req.body?.model,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens
      });

      if (sink) {
        sink.logInference({
          ...attribution,
          model: String(req.body?.model || body.model || ''),
          provider: provider.type,
          service: 'chat',
          operation: 'chat/completions',
          inputTokens: usage.prompt_tokens || 0,
          outputTokens: usage.completion_tokens || 0,
          totalTokens: usage.total_tokens || 0,
          latencyMs,
          status: 'ok',
          rawUsage: usage
        });
      }

      res.json(responseBody);
    } catch (err: any) {
      if (!res.headersSent && rejectBadRequest(res, err)) return;
      const latencyMs = Number(process.hrtime.bigint() - startTime) / 1e6;
      log.error('chat/completions error', err);

      if (sink) {
        sink.logInference({
          ...attribution,
          model: String(req.body?.model || ''),
          provider: provider.type,
          service: 'chat',
          operation: 'chat/completions',
          inputTokens: 0, outputTokens: 0, totalTokens: 0,
          latencyMs,
          status: 'error',
          errorType: err.message
        });
      }

      // A stream that failed mid-relay has already sent its status and frames;
      // the client sees the truncated stream rather than a JSON error.
      if (res.headersSent) {
        res.end();
        return;
      }

      res.status(502).json({
        error: { message: 'Failed to reach LLM provider', details: err.message }
      });
    }
  });

  // POST /v1/embeddings — multi-provider embedding proxy
  router.post('/v1/embeddings', async (req: any, res: any) => {
    const databaseId = req.get('X-Database-Id');
    if (!databaseId) {
      res.status(400).json({ error: { message: 'X-Database-Id is required' } });
      return;
    }
    const attribution = readAttribution(req);
    const { entityId } = attribution;
    const startTime = process.hrtime.bigint();

    const provider = selectProvider(options, req, res);
    if (!provider) return;

    log.info('embeddings', { databaseId, entityId, provider: provider.type, model: req.body?.model });

    try {
      const upstreamUrl = resolveUpstreamUrl(provider, '/v1/embeddings');
      const body = transformEmbedRequest(provider, req.body || {});
      const headers = buildProviderHeaders(provider, {
        opencodeSession: req.get('x-opencode-session')
      });

      const upstream = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: abortOnHangUp(res)
      });

      const latencyMs = Number(process.hrtime.bigint() - startTime) / 1e6;

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        log.error('upstream embed error', { status: upstream.status, provider: provider.type });

        if (sink) {
          sink.logInference({
            ...attribution,
            model: String(req.body?.model || body.model || ''),
            provider: provider.type,
            service: 'embed',
            operation: 'embeddings',
            inputTokens: 0, outputTokens: 0, totalTokens: 0,
            latencyMs,
            status: 'error',
            errorType: `upstream_${upstream.status}`
          });
        }

        res.status(upstream.status).json({
          error: { message: upstreamErrorMessage(provider, upstream.status, text), upstream: text }
        });
        return;
      }

      const data = await upstream.json() as Record<string, unknown>;
      const { body: responseBody, usage } = transformEmbedResponse(data, provider);

      log.info('embed complete', { databaseId, entityId, provider: provider.type });

      if (sink) {
        sink.logInference({
          ...attribution,
          model: String(req.body?.model || body.model || ''),
          provider: provider.type,
          service: 'embed',
          operation: 'embeddings',
          inputTokens: usage.prompt_tokens || 0,
          outputTokens: 0,
          totalTokens: usage.total_tokens || 0,
          latencyMs,
          status: 'ok',
          rawUsage: usage
        });
      }

      res.json(responseBody);
    } catch (err: any) {
      if (rejectBadRequest(res, err)) return;
      const latencyMs = Number(process.hrtime.bigint() - startTime) / 1e6;
      log.error('embeddings error', err);

      if (sink) {
        sink.logInference({
          ...attribution,
          model: String(req.body?.model || ''),
          provider: provider.type,
          service: 'embed',
          operation: 'embeddings',
          inputTokens: 0, outputTokens: 0, totalTokens: 0,
          latencyMs,
          status: 'error',
          errorType: err.message
        });
      }

      res.status(502).json({
        error: { message: 'Failed to reach LLM provider', details: err.message }
      });
    }
  });

  // POST /v1/usage — external usage reporting endpoint
  router.post('/v1/usage', (req: any, res: any) => {
    const databaseId = req.get('X-Database-Id');
    if (!databaseId) {
      res.status(400).json({ error: { message: 'X-Database-Id is required' } });
      return;
    }
    const attribution = readAttribution(req);

    const {
      model,
      provider: reportedProvider,
      service,
      operation,
      input_tokens,
      output_tokens,
      total_tokens,
      latency_ms,
      status,
      error_type,
      raw_usage
    } = req.body || {};

    if (!model) {
      res.status(400).json({ error: { message: 'model is required' } });
      return;
    }

    if (sink) {
      sink.logInference({
        ...attribution,
        model: String(model),
        provider: String(reportedProvider || 'unknown'),
        service: (service === 'embed' ? 'embed' : 'chat') as 'chat' | 'embed',
        operation: operation || 'external',
        inputTokens: Number(input_tokens) || 0,
        outputTokens: Number(output_tokens) || 0,
        totalTokens: Number(total_tokens) || 0,
        latencyMs: Number(latency_ms) || 0,
        status: status === 'error' ? 'error' : 'ok',
        errorType: error_type || undefined,
        rawUsage: raw_usage || undefined
      });
    }

    res.status(202).json({ accepted: true });
  });

  // GET /v1/models — the models a caller can run: id and display name, nothing
  // of the providers behind them. Asked for with the identity a run carries.
  router.get('/v1/models', async (req: any, res: any) => {
    if (!req.get('X-Database-Id')) {
      res.status(400).json({ error: { message: 'X-Database-Id is required' } });
      return;
    }
    try {
      res.json({ object: 'list', data: await listServedModels(options) });
    } catch (err: any) {
      // The reason names a provider; it is the operator's to read, in the log.
      log.error('models error', err);
      res.status(502).json({ error: { message: 'the model list is unavailable' } });
    }
  });

  // GET /v1/providers — list configured providers
  router.get('/v1/providers', (_req: any, res: any) => {
    const providers = options.providers || [{
      type: options.providerType || 'ollama',
      baseUrl: options.providerBaseUrl || 'http://localhost:11434'
    }];
    res.json({
      providers: providers.map((p) => ({
        name: providerName(p),
        type: p.type,
        defaultModel: p.defaultModel
      }))
    });
  });

  // GET /healthz — liveness only. It is unauthenticated, and whatever forwards
  // to this gateway forwards here too, so it describes no provider.
  router.get('/healthz', (_req: any, res: any) => {
    res.json({ status: 'ok' });
  });

  return router;
};
