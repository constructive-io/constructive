/**
 * The gate's lane set against the auth schema the server exposes: a gated
 * name must be a `Mutation` field, and the fields it stops and lets through
 * are the ones their input decides. A field that takes an address or a phone
 * sends something to it, so it is gated. A field that takes a mailed token or
 * a texted code spends what the user already holds, so it is not.
 */
import { readFileSync } from 'fs';
import { Kind, ObjectTypeDefinitionNode,parse } from 'graphql';
import { join } from 'path';

import { CAPTCHA_PROTECTED_FIELDS, protectedMutationFields } from './captcha-plugin';

const schemaPath = join(__dirname, '..', '..', '..', '..', 'sdk', 'constructive-sdk', 'schemas', 'auth.graphql');

const schemaMutationFields = (): string[] => {
  const mutation = parse(readFileSync(schemaPath, 'utf8')).definitions.find(
    (def): def is ObjectTypeDefinitionNode =>
      def.kind === Kind.OBJECT_TYPE_DEFINITION && def.name.value === 'Mutation'
  );
  return mutation?.fields?.map((field) => field.name.value) ?? [];
};

const stopped = (field: string): string[] => protectedMutationFields(parse(`mutation { ${field} }`));

describe('the fields the gate stops', () => {
  it('are all Mutation fields of the auth schema', () => {
    const missing = [...CAPTCHA_PROTECTED_FIELDS].filter((name) => !schemaMutationFields().includes(name));

    expect(missing).toEqual([]);
  });

  it('are the fields that create an account or send a message, and no others', () => {
    expect([...CAPTCHA_PROTECTED_FIELDS].sort()).toEqual(
      ['forgotPassword', 'requestMagicLink', 'sendSmsOtp', 'sendVerificationEmail', 'signUp'].sort()
    );
  });

  it.each(['signIn', 'signUpMagicLink', 'signUpSms', 'resetPassword', 'sendMfaChallengeCode'])(
    'lets %s through without a token',
    (field) => {
      expect(stopped(field)).toEqual([]);
    }
  );
});
