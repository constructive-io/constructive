import '../middleware/types'; // for Request type

import type { CaptchaOptions } from '@constructive-io/graphql-types';
import type { Request, RequestHandler, Response } from 'express';

import { logRefusal, routedHostOf, widgetOf } from './providers';

/**
 * The headers of the page and of its script. The policy lets scripts, frames
 * and connections come from Turnstile alone. The page belongs to a sign-in in
 * progress and to one realm, so no cache keeps it and it names no referrer.
 */
const PAGE_HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; " +
    'frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; ' +
    "style-src 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer'
} as const;

/**
 * The script of the page, served from `/captcha.js`. It is a constant and not
 * a file of its own, because the package build compiles TypeScript only, so a
 * `.js` beside the sources would never reach `dist`.
 */
const SCRIPT = `(() => {
  'use strict';

  const LOAD_TIMEOUT_MS = 15000;
  const LOAD_POLL_MS = 100;
  const RETRY_AFTER_ERROR_MS = 2000;
  const MAX_AUTO_RESETS = 3;
  const RETRY_LINE = 'The check could not finish. Wait a moment, then try again.';
  const DONE_LINE = 'Check complete. You can close this window.';

  const mount = document.getElementById('captcha');
  const prompt = document.getElementById('prompt');
  const notice = document.getElementById('notice');
  const retry = document.getElementById('retry');

  // A reload comes from the user alone, so a network that stays down makes no loop.
  retry.addEventListener('click', () => window.location.reload());

  let handedOff = false;
  let autoResets = 0;
  let resetTimer = null;

  const showRetry = () => {
    if (handedOff) return;
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    prompt.hidden = true;
    notice.hidden = false;
    notice.textContent = RETRY_LINE;
    retry.hidden = false;
  };

  const start = (turnstile) => {
    let widget;
    try {
      widget = turnstile.render(mount, {
        sitekey: mount.getAttribute('data-sitekey'),
        retry: 'never',
        callback: (token) => {
          // A reset here starts another challenge, and a page left open solves
          // again and again. Nothing needs a second token from one page load.
          if (handedOff) return;
          handedOff = true;
          if (resetTimer !== null) {
            clearTimeout(resetTimer);
            resetTimer = null;
          }
          window.location.href = 'constructive://captcha?token=' + encodeURIComponent(token);
          prompt.hidden = true;
          retry.hidden = true;
          notice.hidden = false;
          notice.textContent = DONE_LINE;
          turnstile.remove(widget);
        },
        'error-callback': () => {
          if (handedOff) return;
          if (autoResets >= MAX_AUTO_RESETS) {
            showRetry();
            return;
          }
          autoResets += 1;
          prompt.hidden = true;
          notice.hidden = false;
          notice.textContent = RETRY_LINE;
          if (resetTimer !== null) clearTimeout(resetTimer);
          // A pause, so a network that stays down does not turn the retry into a tight loop.
          resetTimer = setTimeout(() => {
            resetTimer = null;
            if (handedOff) return;
            prompt.hidden = false;
            notice.hidden = true;
            try {
              turnstile.reset(widget);
            } catch {
              showRetry();
            }
          }, RETRY_AFTER_ERROR_MS);
        }
        // No callback for an expired token or a challenge that times out. A token is handed off as
        // soon as it arrives, and the refresh settings of Turnstile stay at their default, auto,
        // so the widget starts a timed-out challenge again by itself.
      });
    } catch {
      showRetry();
      return;
    }
    if (widget == null) {
      showRetry();
      return;
    }
  };

  if (window.turnstile) {
    start(window.turnstile);
    return;
  }

  let settled = false;
  let pollTimer = null;
  let loadTimer = null;

  const onDocumentReady = () => {
    if (settled) return;
    stopWaiting();
    if (window.turnstile) start(window.turnstile);
    else showRetry();
  };

  const stopWaiting = () => {
    settled = true;
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (loadTimer !== null) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('DOMContentLoaded', onDocumentReady);
    }
  };

  pollTimer = setInterval(() => {
    if (settled || !window.turnstile) return;
    stopWaiting();
    start(window.turnstile);
  }, LOAD_POLL_MS);

  loadTimer = setTimeout(() => {
    if (settled) return;
    stopWaiting();
    if (window.turnstile) start(window.turnstile);
    else showRetry();
  }, LOAD_TIMEOUT_MS);

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', onDocumentReady);
  }
})();
`;

const ATTRIBUTE_ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' };

/** A site key is a setting a realm admin typed, so it is encoded before it enters the markup. */
const attribute = (value: string): string => value.replace(/[&"<>]/g, (char) => ATTRIBUTE_ESCAPES[char]);

const renderPage = (siteKey: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Security check</title>
</head>
<body>
<main>
<h1>Security check</h1>
<p id="prompt">Complete the check to continue.</p>
<div id="captcha" data-sitekey="${attribute(siteKey)}"></div>
<p id="notice" role="status" hidden></p>
<button id="retry" type="button" hidden>Retry</button>
</main>
<script src="/captcha.js"></script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" defer></script>
</body>
</html>
`;

/**
 * The site key the page renders with, or null when both routes answer 404.
 *
 * A realm with the check off gets the 404 of any unknown route, and nothing
 * is logged. A realm with the check on and a site key this server cannot
 * verify for is a misconfiguration, and so is a server without a secret, so
 * the 404 comes with an error line. The page would offer a challenge whose
 * token the gate can only refuse.
 */
const siteKeyOf = (req: Request, settings?: CaptchaOptions): string | null => {
  if (!req.api?.authSettings?.enableCaptcha) return null;

  const consequence = `answering 404 on GET ${req.path} for ${routedHostOf(req) || 'a request without a host'}`;
  const widget = widgetOf(req.api.authSettings, settings);
  if (widget.outcome === 'refused') {
    logRefusal(widget.reason, consequence, widget.detail);
    return null;
  }
  if (!settings?.secretKey?.trim()) {
    logRefusal('missing-secret', consequence);
    return null;
  }
  return widget.siteKey;
};

const notFound = (res: Response): void => {
  // A 404 is cacheable by default, and the realm can turn the check on later.
  res.set('Cache-Control', 'no-store').status(404).end();
};

export const createChallengePage = (settings?: CaptchaOptions): RequestHandler => (req, res) => {
  const siteKey = siteKeyOf(req, settings);
  if (!siteKey) {
    notFound(res);
    return;
  }
  res.set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' });
  res.type('html').send(renderPage(siteKey));
};

export const createChallengeScript = (settings?: CaptchaOptions): RequestHandler => (req, res) => {
  if (!siteKeyOf(req, settings)) {
    notFound(res);
    return;
  }
  res.set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' });
  res.type('js').send(SCRIPT);
};
