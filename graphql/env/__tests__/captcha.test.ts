import { getGraphQLEnvVars } from '../src/env';
import { getEnvOptions } from '../src/merge';

describe('captcha environment variables', () => {
  it('omits captcha when neither variable is set', () => {
    expect(getGraphQLEnvVars({}).captcha).toBeUndefined();
  });

  it('leaves expectedHostnames unset when only CAPTCHA_SECRET_KEY is set', () => {
    expect(getGraphQLEnvVars({ CAPTCHA_SECRET_KEY: 'test-secret' }).captcha).toEqual({
      secretKey: 'test-secret'
    });
  });

  it('parses CAPTCHA_SITE_KEY and trims surrounding whitespace', () => {
    expect(getGraphQLEnvVars({ CAPTCHA_SITE_KEY: ' 0x4AAAAAAA ' }).captcha).toEqual({
      siteKey: '0x4AAAAAAA'
    });
  });

  it('omits captcha when CAPTCHA_SITE_KEY is blank and no other captcha variable is set', () => {
    expect(getGraphQLEnvVars({ CAPTCHA_SITE_KEY: '   ' }).captcha).toBeUndefined();
  });

  it('preserves CAPTCHA_SITE_KEY through getEnvOptions', () => {
    const opts = getEnvOptions({}, process.cwd(), {
      CAPTCHA_SECRET_KEY: 'test-secret',
      CAPTCHA_SITE_KEY: '0x4AAAAAAA'
    });
    expect(opts.captcha).toEqual({
      secretKey: 'test-secret',
      siteKey: '0x4AAAAAAA'
    });
  });

  it.each([
    ['blank', '', ['']],
    ['whitespace only', '   ', ['']],
    ['commas only', ',,', ['', '', '']],
    ['commas and spaces only', ' , , ', ['', '', '']],
    ['one entry with a trailing comma', 'launchql.dev,', ['launchql.dev', '']]
  ])('keeps empty entries when CAPTCHA_EXPECTED_HOSTNAMES is %s', (_case, value, expected) => {
    expect(getGraphQLEnvVars({ CAPTCHA_EXPECTED_HOSTNAMES: value }).captcha).toEqual({
      expectedHostnames: expected
    });
  });

  it('splits and trims a normal comma-separated hostname list', () => {
    expect(
      getGraphQLEnvVars({
        CAPTCHA_SECRET_KEY: 'test-secret',
        CAPTCHA_EXPECTED_HOSTNAMES: ' launchql.dev , constructive.sh '
      }).captcha
    ).toEqual({
      secretKey: 'test-secret',
      expectedHostnames: ['launchql.dev', 'constructive.sh']
    });
  });

  it('preserves a blank hostname list through getEnvOptions', () => {
    const opts = getEnvOptions({}, process.cwd(), {
      CAPTCHA_SECRET_KEY: 'test-secret',
      CAPTCHA_EXPECTED_HOSTNAMES: '   '
    });
    expect(opts.captcha).toEqual({
      secretKey: 'test-secret',
      expectedHostnames: ['']
    });
  });

  it.each([
    ['true', true],
    ['false', false]
  ])('reads CAPTCHA_TESTING_KEY_PROOF=%s', (value, expected) => {
    expect(getGraphQLEnvVars({ CAPTCHA_TESTING_KEY_PROOF: value }).captcha).toEqual({ testingKeyProof: expected });
  });

  it('leaves testingKeyProof unset when CAPTCHA_TESTING_KEY_PROOF is unset', () => {
    expect(getGraphQLEnvVars({ CAPTCHA_SECRET_KEY: 'a-secret' }).captcha).toEqual({ secretKey: 'a-secret' });
  });
});
