import '../middleware/types'; // for Request type

import type { CaptchaOptions } from '@constructive-io/graphql-types';
import type { Request, RequestHandler, Response } from 'express';

import { logRefusal, routedHostOf, widgetOf } from './providers';

/**
 * The headers of the page, of its script and of its style sheet. The policy
 * lets scripts, frames and connections come from Turnstile alone, and a style
 * sheet come from this origin alone. The page belongs to a sign-in in progress
 * and to one realm, so no cache keeps it and it names no referrer.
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
  const CHECKING_LIMIT_MS = 30000;
  const RETRY_LINE = 'The check could not finish. Wait a moment, then try again.';
  const DONE_LINE = 'Check complete. You can close this window.';

  const parts = {
    captcha: document.getElementById('captcha'),
    prompt: document.getElementById('prompt'),
    status: document.getElementById('status'),
    notice: document.getElementById('notice'),
    retry: document.getElementById('retry')
  };

  // A reload comes from the user alone, so a network that stays down makes no loop.
  parts.retry.addEventListener('click', () => window.location.reload());

  let handedOff = false;
  let autoResets = 0;
  let resetTimer = null;
  let checkingTimer = null;

  const stopResetTimer = () => {
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  // What is on screen in each state of the check, named by the parts that are on.
  // The widget, the checking line, the retry line and Retry share one place of
  // a fixed height, so moving between states moves nothing around it. The
  // widget is off whenever a line speaks about it, because its own failure
  // message would sit under that line.
  const ON = {
    checking: ['captcha', 'prompt', 'status'],
    click: ['captcha', 'prompt'],
    retrying: ['notice'],
    failed: ['notice', 'retry'],
    done: ['captcha', 'notice']
  };

  // A widget that never answers would leave the checking line turning for good,
  // so the line has a time limit, and every other state stops it.
  const show = (state) => {
    if (checkingTimer !== null) {
      clearTimeout(checkingTimer);
      checkingTimer = null;
    }
    if (state === 'checking') checkingTimer = setTimeout(fail, CHECKING_LIMIT_MS);
    for (const name of Object.keys(parts)) parts[name].hidden = !ON[state].includes(name);
  };

  // The page stops here and offers Retry.
  const fail = () => {
    if (handedOff) return;
    stopResetTimer();
    show('failed');
    parts.notice.textContent = RETRY_LINE;
  };

  const start = (turnstile) => {
    let widget;
    try {
      widget = turnstile.render(parts.captcha, {
        sitekey: parts.captcha.getAttribute('data-sitekey'),
        retry: 'never',
        // The widget stays hidden while it needs no click, and shows itself when it does.
        appearance: 'interaction-only',
        'before-interactive-callback': () => {
          if (handedOff) return;
          show('click');
        },
        // A challenge that times out starts again by itself, and the widget hides again while it needs no click.
        'timeout-callback': () => {
          if (handedOff) return;
          show('checking');
        },
        callback: (token) => {
          // A reset here starts another challenge, and a page left open solves
          // again and again. Nothing needs a second token from one page load.
          if (handedOff) return;
          handedOff = true;
          stopResetTimer();
          window.location.href = 'constructive://captcha?token=' + encodeURIComponent(token);
          show('done');
          parts.notice.textContent = DONE_LINE;
          turnstile.remove(widget);
        },
        'error-callback': () => {
          if (handedOff) return;
          if (autoResets >= MAX_AUTO_RESETS) {
            fail();
            return;
          }
          autoResets += 1;
          show('retrying');
          parts.notice.textContent = RETRY_LINE;
          stopResetTimer();
          // A pause, so a network that stays down does not turn the retry into a tight loop.
          resetTimer = setTimeout(() => {
            resetTimer = null;
            if (handedOff) return;
            show('checking');
            try {
              turnstile.reset(widget);
            } catch {
              fail();
            }
          }, RETRY_AFTER_ERROR_MS);
        }
        // No callback for an expired token, because a token is handed off as soon as it arrives.
        // The refresh settings of Turnstile stay at their default, auto, so a challenge that
        // times out starts again by itself.
      });
    } catch {
      fail();
      return;
    }
    if (widget == null) {
      fail();
      return;
    }
    if (!handedOff && !parts.status.hidden) show('checking');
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
    else fail();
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
    else fail();
  }, LOAD_TIMEOUT_MS);

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', onDocumentReady);
  }
})();
`;

/**
 * The style of the page, served from `/captcha.css`. Like the script, it is a
 * constant and not a file of its own, because the package build compiles
 * TypeScript only. The policy of the page admits a style sheet from this
 * origin and no style inside the markup, so this is the only place the page is
 * styled. It loads nothing.
 */
const STYLESHEET = `:root {
  color-scheme: light dark;
  --page: #ffffff;
  --text: #1f2328;
  --muted: #59636e;
  --edge: #d0d7de;
  --control: #848d96;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #1c1c1e;
    --text: #f0f3f6;
    --muted: #9ea7b3;
    --edge: #484f58;
    --control: #6e7681;
  }
}
html,
body {
  margin: 0;
  height: 100%;
}
body {
  background: var(--page);
  color: var(--text);
  font: 13px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
/* The app opens the page in a window that fits it. A taller view, as the sheet of a phone, centres it. A page made larger than the view, as by Zoom In, keeps its start in view and scrolls to the rest. */
main {
  position: relative;
  box-sizing: border-box;
  height: 100%;
  padding: 22px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  align-items: safe center;
  justify-content: center;
  justify-content: safe center;
  text-align: center;
}
h1 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
}
#prompt {
  margin: 4px 0 0;
  color: var(--muted);
}
/* One place for the widget, the checking line, the retry line and Retry. Its height is fixed, so the page keeps its size in every state. */
#stage {
  position: relative;
  flex-shrink: 0;
  margin-top: 14px;
  width: 300px;
  max-width: 100%;
  height: 100px;
}
#captcha,
#status,
#notice,
#retry {
  position: absolute;
  left: 0;
  right: 0;
  margin: 0;
}
#captcha {
  top: 0;
  height: 65px;
  display: flex;
  justify-content: center;
  justify-content: safe center;
}
#status {
  top: 75px;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}
/* The way out of the check, in the corner where a person looks for one. */
#cancel {
  position: absolute;
  top: 5px;
  right: 6px;
  padding: 0 8px;
  line-height: 20px;
  color: var(--muted);
  font-size: 12px;
  text-decoration: none;
}
#cancel:hover,
#cancel:focus-visible {
  color: var(--text);
  text-decoration: underline;
}
#notice {
  top: 2px;
  padding: 0 12px;
}
#retry {
  left: 50%;
  right: auto;
  top: 56px;
  margin-left: -42px;
  width: 84px;
  padding: 9px 0;
  border: 1px solid var(--control);
  border-radius: 6px;
  background: none;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.spinner {
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 1.5px solid var(--edge);
  border-top-color: var(--muted);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
  }
}
/* The instruction keeps its space while it is hidden, so the title and the place below it do not move. */
#prompt[hidden] {
  display: block;
  visibility: hidden;
}
#captcha[hidden],
#status[hidden],
#notice[hidden],
#retry[hidden] {
  display: none;
}
`;

const ATTRIBUTE_ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' };

/** A site key is a setting a realm admin typed, so it is encoded before it enters the markup. */
const attribute = (value: string): string => value.replace(/[&"<>]/g, (char) => ATTRIBUTE_ESCAPES[char]);

const renderPage = (siteKey: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Security check</title>
<link rel="stylesheet" href="/captcha.css">
</head>
<body>
<main>
<h1>Security check</h1>
<p id="prompt">Complete the check to continue.</p>
<a id="cancel" href="constructive://captcha?cancelled">Cancel</a>
<div id="stage">
<div id="captcha" data-sitekey="${attribute(siteKey)}"></div>
<p id="status" role="status"><span class="spinner" aria-hidden="true"></span>Checking&hellip;</p>
<p id="notice" role="status" hidden></p>
<button id="retry" type="button" hidden>Retry</button>
</div>
</main>
<script src="/captcha.js"></script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" defer></script>
</body>
</html>
`;

/**
 * The site key the page renders with, or null when its three routes answer 404.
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

/**
 * Answers with one part of the page, and 404 wherever the page answers 404.
 * The gate and the headers are written here once, for the page, its script and
 * its style sheet.
 */
const servePart = (
  type: string,
  body: (siteKey: string) => string,
  settings?: CaptchaOptions
): RequestHandler => (req, res) => {
  const siteKey = siteKeyOf(req, settings);
  if (!siteKey) {
    notFound(res);
    return;
  }
  res.set({ ...PAGE_HEADERS, 'Cache-Control': 'no-store' });
  res.type(type).send(body(siteKey));
};

export const createChallengePage = (settings?: CaptchaOptions): RequestHandler =>
  servePart('html', renderPage, settings);

export const createChallengeScript = (settings?: CaptchaOptions): RequestHandler =>
  servePart('js', () => SCRIPT, settings);

export const createChallengeStylesheet = (settings?: CaptchaOptions): RequestHandler =>
  servePart('css', () => STYLESHEET, settings);
