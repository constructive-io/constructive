import { Logger } from '@pgpmjs/logger';
import type { Pool } from 'pg';

import type { ApiStructure } from '../../types';
import {
  API_ROLE_VALIDATION_SQL, SERVER_LOGIN_VALIDATION_SQL, validateApiRoles, validateServerLogin
} from '../api-roles';

const api = {
  apiId: 'api-1', roleName: 'served_role', anonRole: 'served_anon', schema: ['served_schema']
} as ApiStructure;

describe('validateApiRoles', () => {
  it('checks both roles and served schemas in one query', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    await expect(validateApiRoles({ query } as unknown as Pool, api)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(API_ROLE_VALIDATION_SQL, [
      ['served_role', 'served_anon'], ['served_schema']
    ]);
  });

  describe.each([
    ['role_name', 'served_role'], ['anon_role', 'served_anon']
  ])('%s', (column, rolname) => {
    it.each([
      'superuser or BYPASSRLS', 'member of privileged role', 'owner of served RLS table'
    ])('attributes the SQL reason: %s', async (reason) => {
      const query = jest.fn().mockResolvedValue({ rows: [{ rolname, reason }] });
      await expect(validateApiRoles({ query } as unknown as Pool, api)).rejects.toMatchObject({
        code: 'API_ROLE_FORBIDDEN', column, apiId: 'api-1',
        message: `API api-1 ${column} can bypass RLS: ${reason}.`
      });
    });
  });

  it('propagates query errors rather than accepting the roles', async () => {
    const error = new Error('catalog query failed');
    const query = jest.fn().mockRejectedValue(error);
    await expect(validateApiRoles({ query } as unknown as Pool, api)).rejects.toBe(error);
  });
});

describe('validateServerLogin', () => {
  const env = process.env.NODE_ENV;
  const login = (reason: string | null) =>
    jest.fn().mockResolvedValue({ rows: [{ rolname: 'platform_login', reason }] });
  const poolOf = (query: jest.Mock) => ({ query } as unknown as Pool);

  afterEach(() => {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
    jest.restoreAllMocks();
  });

  it('checks the session login once per pool', async () => {
    const query = login(null);
    const pool = poolOf(query);
    await expect(validateServerLogin(pool, true)).resolves.toBeUndefined();
    await expect(validateServerLogin(pool, true)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(SERVER_LOGIN_VALIDATION_SQL, [null]);
  });

  it('shares one in-flight check between concurrent callers', async () => {
    const query = login(null);
    const pool = poolOf(query);
    await Promise.all([validateServerLogin(pool, true), validateServerLogin(pool, true)]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each(['superuser or BYPASSRLS', 'member of privileged role'])(
    'refuses a login that is %s',
    async (reason) => {
      await expect(validateServerLogin(poolOf(login(reason)), true)).rejects.toMatchObject({
        code: 'SERVER_LOGIN_FORBIDDEN',
        login: 'platform_login',
        message: `Server login platform_login can bypass RLS: ${reason}.`
      });
    }
  );

  it('keeps refusing from the remembered result', async () => {
    const query = login('superuser or BYPASSRLS');
    const pool = poolOf(query);
    await expect(validateServerLogin(pool, true)).rejects.toMatchObject({ code: 'SERVER_LOGIN_FORBIDDEN' });
    await expect(validateServerLogin(pool, true)).rejects.toMatchObject({ code: 'SERVER_LOGIN_FORBIDDEN' });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('only warns, once per pool, when not refusing', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const pool = poolOf(login('superuser or BYPASSRLS'));
    await expect(validateServerLogin(pool, false)).resolves.toBeUndefined();
    await expect(validateServerLogin(pool, false)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      'Server login platform_login can bypass RLS: superuser or BYPASSRLS.'
    );
  });

  it('refuses by default only when NODE_ENV is production', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    process.env.NODE_ENV = 'production';
    await expect(validateServerLogin(poolOf(login('superuser or BYPASSRLS')))).rejects.toMatchObject({
      code: 'SERVER_LOGIN_FORBIDDEN'
    });
    process.env.NODE_ENV = 'development';
    await expect(validateServerLogin(poolOf(login('superuser or BYPASSRLS')))).resolves.toBeUndefined();
  });

  it('retries a failed check instead of remembering the failure', async () => {
    const error = new Error('catalog query failed');
    const query = jest.fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({ rows: [{ rolname: 'platform_login', reason: null }] });
    const pool = poolOf(query);
    await expect(validateServerLogin(pool, true)).rejects.toBe(error);
    await expect(validateServerLogin(pool, true)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(2);
  });
});
