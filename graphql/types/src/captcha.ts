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
   * The hostnames a token may come from, from `CAPTCHA_EXPECTED_HOSTNAMES` as
   * a comma-separated list. An entry covers itself and its subdomains. While
   * the list is empty the server accepts a token from any hostname. A list
   * that holds anything other than valid hostnames refuses every token.
   */
  expectedHostnames?: string[];
}
