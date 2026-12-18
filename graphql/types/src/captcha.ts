/**
 * What the server needs to verify a captcha token with Cloudflare Turnstile.
 */
export interface CaptchaOptions {
  /**
   * The Turnstile widget's secret key, from `CAPTCHA_SECRET_KEY`. The server
   * refuses every token while it is unset.
   */
  secretKey?: string;
  /**
   * The Turnstile site key paired with `secretKey`, from `CAPTCHA_SITE_KEY`.
   * A realm whose `captcha_site_key` differs from it has its gated calls
   * refused, and so does every realm while this is unset.
   */
  siteKey?: string;
  /**
   * The hostnames a token may come from, from `CAPTCHA_EXPECTED_HOSTNAMES` as
   * a comma-separated list. An entry covers itself and its subdomains. A token
   * solved on the host of the request is also accepted. While the list is
   * empty and the request names no host, the server accepts a token from any
   * hostname. A list that holds anything other than valid hostnames refuses
   * every token.
   */
  expectedHostnames?: string[];
  /**
   * Whether a token Cloudflare answers with its testing-key flag may stamp a
   * step-up proof, from `CAPTCHA_ALLOW_TESTING_KEY`. Defaults to false: a
   * testing key does not check for bots, so it must not satisfy a human
   * check. The anonymous gate is unchanged.
   */
  allowTestingKey?: boolean;
}
