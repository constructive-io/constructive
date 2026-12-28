import { smokeSignup } from '../src/deploy/smoke-signup';
import { CdpConnection, type CdpTransport } from '../src/headless/cdp';
import { findChromiumPath, launchChromium } from '../src/headless/chromium';

jest.mock('../src/headless/chromium', () => ({
  findChromiumPath: jest.fn(),
  launchChromium: jest.fn()
}));

const origin = 'https://app.example.test';
const auth = 'https://auth.example.test/query';

function mockBrowser(outcome: 'ok' | 'cors' | 'error-boundary' | 'graphql-errors') {
  const navigated: string[] = [];
  let submitted: string | undefined;
  let receive: (message: string) => void;
  const transport: CdpTransport = {
    onMessage(listener) { receive = listener; },
    onClose: jest.fn(),
    close: jest.fn(),
    send(message) {
      const { id, method, params } = JSON.parse(message);
      const reply = (result: unknown = {}) => receive(JSON.stringify({ id, result }));
      const event = (method: string, params = {}) => receive(JSON.stringify({ method, params, sessionId: 'session' }));
      switch (method) {
      case 'Target.createTarget':
        return reply({ targetId: 'target' });
      case 'Target.attachToTarget':
        return reply({ sessionId: 'session' });
      case 'Page.navigate':
        navigated.push(params.url);
        reply();
        return event('Page.loadEventFired');
      case 'Network.getResponseBody': {
        const body = JSON.stringify(outcome === 'graphql-errors' ? { errors: [{ message: 'Signup rejected' }] } : { data: {}, errors: [] });
        return reply({ body: Buffer.from(body).toString('base64'), base64Encoded: true });
      }
      case 'Runtime.evaluate':
        if (params.expression.includes('const setValue')) {
          submitted = params.expression;
          event('Network.requestWillBeSent', { requestId: 'signup', type: 'Fetch', request: { url: auth, method: 'POST' } });
          if (outcome === 'cors') {
            event('Network.loadingFailed', { requestId: 'signup', corsErrorStatus: { corsError: 'MissingAllowOriginHeader' } });
          } else {
            event('Network.responseReceived', { requestId: 'signup', response: { status: 200 } });
            event('Network.loadingFinished', { requestId: 'signup' });
          }
          return reply({ result: { value: true } });
        }
        if (params.expression.includes('const emailInput')) return reply({ result: { value: true } });
        return reply({ result: { value: submitted && outcome === 'error-boundary' ? 'Rendered an app error boundary' : null } });
      default:
        return reply();
      }
    }
  };
  const close = jest.fn(async () => {});
  jest.mocked(findChromiumPath).mockReturnValue('/opt/chromium');
  jest.mocked(launchChromium).mockResolvedValue({ cdp: new CdpConnection(transport), close });
  return { navigated, submission: () => submitted, close };
}

describe('deployed browser signup', () => {
  it('submits a disposable signup with browser web security enabled and closes the browser', async () => {
    const browser = mockBrowser('ok');
    const email = 'smoke-test@example.com';
    await expect(smokeSignup(origin, { email })).resolves.toEqual({ ran: true, ok: true, url: `${origin}/signup` });
    expect(launchChromium).toHaveBeenLastCalledWith(expect.objectContaining({ untrustedPage: true }));
    expect(browser.navigated).toEqual([`${origin}/signup`]);
    expect(browser.submission()).toContain(email);
    expect(browser.close).toHaveBeenCalled();
  });

  it.each([
    ['cors', `${auth}: CORS failure`],
    ['graphql-errors', `${auth}: HTTP 200 with GraphQL errors`],
    ['error-boundary', 'Rendered an app error boundary']
  ] as const)('reports %s when the signup cannot finish', async (outcome, error) => {
    const browser = mockBrowser(outcome);
    await expect(smokeSignup(origin, {})).resolves.toEqual({ ran: true, ok: false, url: `${origin}/signup`, error });
    expect(browser.submission()).toMatch(/smoke-\d+@example\.com/);
    expect(browser.close).toHaveBeenCalled();
  });
});
