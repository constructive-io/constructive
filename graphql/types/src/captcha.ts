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
   * Whether a token accepted under a Turnstile testing key may be recorded as
   * a step-up proof, from `CAPTCHA_TESTING_KEY_PROOF`. A testing key accepts
   * any token, so it proves nothing about a human and is refused unless this
   * is true. For test environments only.
   */
  testingKeyProof?: boolean;
}
