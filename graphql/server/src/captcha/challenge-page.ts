import '../middleware/types'; // for Request type

import type { Request, RequestHandler, Response } from 'express';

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
 * The script of the page, served from `/captcha.js`. It is a separate
 * response and never inline, so the policy needs no allowance for inline
 * scripts. It lives here as text because the package build compiles
 * TypeScript only, so a script file of its own would never reach `dist`,
 * the only tree a consumer of this package runs.
 *
 * It renders the widget with the site key the page carries and hands the
 * first solved token to the app through a navigation to
 * `constructive://captcha?token=...`, which the desktop app's main process
 * is built to intercept. One page load hands off once. The app closes the
 * window on it, and a token the server refuses gets a fresh window, so the
 * page then shows a done line and removes the widget instead of resetting it.
 */
const SCRIPT = `(() => {
  'use strict';

  const RETRY_AFTER_ERROR_MS = 2000;
  const RETRY_LINE = 'The check could not finish. Wait a moment, then try again.';
  const DONE_LINE = 'Check complete. You can close this window.';

  const mount = document.getElementById('captcha');
  const notice = document.getElementById('notice');
  const retry = document.getElementById('retry');
  const turnstile = window.turnstile;

  if (!turnstile) {
    notice.hidden = false;
    notice.textContent = RETRY_LINE;
    // A reload comes from the user alone, so a network that stays down makes no loop.
    retry.hidden = false;
    retry.addEventListener('click', () => window.location.reload());
    return;
  }

  let handedOff = false;
  const widget = turnstile.render(mount, {
    sitekey: mount.getAttribute('data-sitekey'),
    callback: (token) => {
      // A reset here starts another challenge, and a page left open solves
      // again and again. Nothing needs a second token from one page load.
      if (handedOff) return;
      handedOff = true;
      window.location.href = 'constructive://captcha?token=' + encodeURIComponent(token);
      document.getElementById('prompt').hidden = true;
      notice.hidden = false;
      notice.textContent = DONE_LINE;
      turnstile.remove(widget);
    },
    'error-callback': () => {
      notice.hidden = false;
      notice.textContent = RETRY_LINE;
      // A pause, so a network that stays down does not turn the retry into a tight loop.
      setTimeout(() => {
        if (!handedOff) turnstile.reset(widget);
      }, RETRY_AFTER_ERROR_MS);
    }
  });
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
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" defer></script>
<script src="/captcha.js" defer></script>
</head>
<body>
<main>
<h1>Security check</h1>
<p id="prompt">Complete the check to continue.</p>
<div id="captcha" data-sitekey="${attribute(siteKey)}"></div>
<p id="notice" role="status" hidden></p>
<button id="retry" type="button" hidden>Retry</button>
</main>
</body>
</html>
`;

/**
 * The site key of the realm the request's host resolved to. It is null when
 * the realm has the check off or no key, and the page does not exist there.
 */
const siteKeyOf = (req: Request): string | null => {
  const { enableCaptcha, captchaSiteKey } = req.api?.authSettings ?? {};
  const siteKey = captchaSiteKey?.trim();
  return enableCaptcha && siteKey ? siteKey : null;
};

const notFound = (res: Response): void => {
  // A 404 is cacheable by default, and the realm can turn the check on later.
  res.set('Cache-Control', 'no-store').status(404).end();
};

/** GET /captcha: the page the desktop app opens to solve the check. */
export const challengePage: RequestHandler = (req, res) => {
  const siteKey = siteKeyOf(req);
  if (!siteKey) {
    notFound(res);
    return;
  }
  res.set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' });
  res.type('html').send(renderPage(siteKey));
};

/** GET /captcha.js: the script of that page, served from this origin. */
export const challengeScript: RequestHandler = (req, res) => {
  if (!siteKeyOf(req)) {
    notFound(res);
    return;
  }
  res.set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' });
  res.type('js').send(SCRIPT);
};
