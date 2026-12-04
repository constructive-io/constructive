# @constructive-io/captcha

Verifies a Cloudflare Turnstile token on the server. It has no framework and
no dependencies: it takes a token and a settings object, and returns a verdict.

## Usage

```ts
import { verifyTurnstileToken } from '@constructive-io/captcha';

const verdict = await verifyTurnstileToken(token, {
  secretKey: process.env.CAPTCHA_SECRET_KEY,
  expectedHostname: 'app.launchql.dev',
  expectedHostnames: ['launchql.dev'],
  remoteip: req.clientIp
});

if (verdict.testingKey) {
  log.warn('[captcha] the secret key is a Turnstile testing key, which does not check for bots');
}

if (verdict.outcome === 'refused') {
  log.warn(`[captcha] ${verdict.reason}: ${verdict.detail ?? ''}`);
}
```

Take `expectedHostname` from the host your server routed the request on, for
example the `Host` header without its port. Do not take it from a framework's
`req.hostname`. Behind a proxy that value can come from `X-Forwarded-Host`,
which the caller writes.

## Options

| Option | Required | Meaning |
|---|---|---|
| `secretKey` | yes | The Turnstile secret key. Without it every token is refused as `missing-secret`. |
| `expectedHostname` | no | The host the token must have been solved on. An exact match, ignoring case. |
| `expectedHostnames` | no | Hosts a token may have been solved on. An entry covers itself and its subdomains. |
| `remoteip` | no | The address the request came from, sent to Cloudflare as `remoteip`. |
| `signal` | no | An `AbortSignal` that ends the wait early. It is combined with the timeout. |
| `timeoutMs` | no | How long to wait for the whole answer, headers and body. An integer from 0 to 2147483647. The default is 5000. Node clamps a value from 2147483648 to 4294967295 to 1 ms and prints `TimeoutOverflowWarning`. |

## Verdict

Every call resolves with a verdict and never throws, as long as `timeoutMs` is an integer from 0 to 4294967295. A negative number, a fraction, `NaN`, `Infinity` or a larger integer makes the call reject with Node's `ERR_OUT_OF_RANGE`.

```ts
type TurnstileVerdict =
  | { outcome: 'accepted'; testingKey?: true }
  | { outcome: 'refused'; reason: TurnstileRefusal; detail?: string; testingKey?: true };
```

`testingKey` is present when Cloudflare's answer says the secret key is one it
publishes for testing. See "Testing keys".

| `reason` | When |
|---|---|
| `token_missing` | The token is blank, longer than 2048 characters, or not a string. Decided before any request. |
| `missing-secret` | `secretKey` is blank. Decided before any request. |
| `hostname-list` | `expectedHostnames` is not an array of valid hostnames. An empty array means no list rule. Decided before any request. |
| `unreachable` | The request failed, timed out, was aborted, or Cloudflare answered a status other than 2xx. `detail` is `HTTP <status>` when there was one. |
| `malformed` | The answer is not JSON, or has no boolean `success`. |
| `rejected` | Cloudflare answered `success: false`. `detail` lists its `error-codes`, and any code Cloudflare does not document appears as `unknown`. |
| `hostname` | The token was solved on a host that is neither `expectedHostname` nor at or under an entry of `expectedHostnames`. `detail` is the host. |

## What a `detail` can hold

A `detail` goes into a server log. It never holds the secret key or the token.
It holds a Cloudflare error code, an HTTP status, or a hostname.

## The hostname rule

A token is accepted when its host equals `expectedHostname`, or equals or sits
under an entry of `expectedHostnames`. With neither option set, any host is
accepted.

`expectedHostname` is the host the server received the request on. A server
that routes by host has already matched it to a tenant. `expectedHostnames` is
the list the operator pins, and it is the one to set on a server that does not
route by host.

## Testing keys

Cloudflare publishes three secret keys for testing. Its always-pass key
accepts any token, so a testing key in production leaves a server with no bot
check. An answer made with one of them carries
`metadata.result_with_testing_key: true` and names the host `example.com`.

For such an answer the hostname rule is skipped and `success` is still
required. The verdict then carries `testingKey: true`. Log a warning each time
it is present, because that is the only sign in a running server that its
secret is a testing key.

The field is not in the reference of Cloudflare. It was read in the answers of
all three testing keys on 2026-12-04. Only the exact boolean `true` counts, so
an answer without the field gets the full hostname rule.

`TURNSTILE_TEST_SITE_KEYS` lists the five site keys Cloudflare publishes for
testing. They take no part in the verdict. A server can warn at start when one
of them is configured.
