import { DEFAULT_REQUEST_PROTECTION } from '@constructive-io/express-context';
import express, { type Response } from 'express';
import type { AddressInfo } from 'net';

import { createAdmissionControlMiddleware } from '../admission-control';
import { cors } from '../cors';

it('exposes Retry-After to an allowed cross-origin caller on an admission 429', async () => {
  const origin = 'https://app.example.com';
  const app = express();
  const routedCors = cors(origin);
  app.use(routedCors);
  app.use((req, _res, next) => {
    req.databaseId = 'db-1';
    req.requestProtection = {
      ...DEFAULT_REQUEST_PROTECTION,
      maxConcurrentRequests: 1,
      maxQueueWaitMs: 0
    };
    next();
  });
  app.use(routedCors);
  app.use('/graphql', createAdmissionControlMiddleware({ trustedProxyHops: 0 }));
  let admit: (res: Response) => void;
  const admitted = new Promise<Response>((resolve) => { admit = resolve; });
  app.post('/graphql', (_req, res) => { admit(res); });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const { port } = server.address() as AddressInfo;
  const request = () => fetch(`http://127.0.0.1:${port}/graphql`, {
    method: 'POST',
    headers: { Origin: origin, Connection: 'close' },
    signal: AbortSignal.timeout(2_000)
  });
  const first = request();
  let held: Response | undefined;
  try {
    held = await Promise.race([
      admitted,
      first.then(() => { throw new Error('first request completed before the refusal'); })
    ]);
    const refused = await request();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      errors: [{ extensions: { code: 'CONCURRENCY_LIMIT_REACHED' } }]
    });
    expect(refused.headers.get('Retry-After')).toBe('1');
    expect(refused.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(refused.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
  } finally {
    held?.sendStatus(200);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
