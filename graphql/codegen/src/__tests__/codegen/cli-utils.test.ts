import {
  coerceAnswers,
  coerceNestedAnswers,
  ensureOk,
  lossyNumericFlags,
} from '../../core/codegen/templates/cli-utils';

describe('generated CLI utils', () => {
  describe('JSON arguments', () => {
    it('sends a JSON flag as a value, not as its text', () => {
      const out = coerceNestedAnswers(
        { input: { defaults: '{"seats":5}', reason: 'x' } },
        { 'input.defaults': 'json' },
      );
      expect(out).toEqual({ input: { defaults: { seats: 5 }, reason: 'x' } });
    });

    it('rejects invalid JSON instead of dropping the field', () => {
      expect(() => coerceAnswers({ meta: '{seats' }, { meta: 'json' })).toThrow(
        '--meta must be valid JSON',
      );
    });
  });

  describe('large numbers', () => {
    it('keeps a BigInt flag exact as a string', () => {
      const out = coerceAnswers(
        { max: '9007199254740993', small: 5 },
        { max: 'bigint', small: 'bigint' },
      );
      expect(out).toEqual({ max: '9007199254740993', small: '5' });
    });

    it('flags only numbers a JS number would change', () => {
      expect(
        lossyNumericFlags([
          'usage:app-limit-cap',
          'create',
          '--max',
          '9007199254740993',
          '--limit',
          '10',
          '--input.amount=0.10',
          '--year',
          '2e3',
          '--pad',
          '007',
          '--price=1234567890.1234567',
          '--rate=.12345678901234567',
          '--mass=1.2345678901234567e10',
          '--big=9e15',
          '--code',
          '012345',
          '--name',
          'x',
          '--no-tty',
        ]),
      ).toEqual(['max', 'pad', 'price', 'rate', 'mass', 'code']);
    });
  });

  describe('other flags', () => {
    it('drops an empty nested flag instead of sending an empty string', () => {
      const out = coerceNestedAnswers(
        { input: { defaults: '', reason: 'x' } },
        { 'input.defaults': 'json' },
      );
      expect(out).toEqual({ input: { reason: 'x' } });
    });

    it('reads booleans case-insensitively and rejects anything else', () => {
      expect(
        coerceAnswers({ a: 'TRUE', b: 'no', c: true }, { a: 'boolean', b: 'boolean', c: 'boolean' }),
      ).toEqual({ a: true, b: false, c: true });
      expect(() => coerceAnswers({ a: 'maybe' }, { a: 'boolean' })).toThrow(
        '--a must be true or false',
      );
    });
  });

  describe('numbers', () => {
    it('reads integers and floats, and rejects anything else', () => {
      expect(
        coerceAnswers({ a: '007', b: 2000, c: '0.30' }, { a: 'int', b: 'int', c: 'float' }),
      ).toEqual({ a: 7, b: 2000, c: 0.3 });
      expect(coerceAnswers({ a: ' ', b: '  ' }, { a: 'int', b: 'float' })).toEqual({
        a: undefined,
        b: undefined,
      });
      expect(() => coerceAnswers({ a: 'abc' }, { a: 'int' })).toThrow('--a must be an integer');
      expect(() => coerceAnswers({ a: '1.5' }, { a: 'int' })).toThrow('--a must be an integer');
      expect(() => coerceNestedAnswers({ input: { maxTicks: 'abc' } }, { 'input.maxTicks': 'int' })).toThrow(
        '--input.maxTicks must be an integer',
      );
      expect(() => coerceAnswers({ a: 'x1' }, { a: 'float' })).toThrow('--a must be a number');
    });
  });

  describe('rejected commands', () => {
    it('throws the server error for a failed result', () => {
      expect(() =>
        ensureOk({
          ok: false,
          data: null,
          errors: [{ message: 'permission denied' }, { message: 'second' }],
        }),
      ).toThrow('permission denied\nsecond');
    });

    it('returns a successful result unchanged', () => {
      const result = { ok: true, data: { id: 1 } };
      expect(ensureOk(result)).toBe(result);
    });
  });
});
