import { toError } from '../src';

/** The shape errors.raise_error gives node-postgres: P0001 with the payload in DETAIL. */
const raised = (code: string, context: Record<string, unknown>, errorClass: 'public' | 'internal') =>
  Object.assign(new Error(code), {
    code: 'P0001',
    detail: JSON.stringify({ code, context, class: errorClass })
  });

describe('flow run refusals raised by the database', () => {
  it('tells the user to cancel a run that is deleted while in flight', () => {
    const err = toError(
      raised('EXECUTION_IN_FLIGHT', { execution_id: '6f1c2f0e-0000-4000-8000-000000000001' }, 'public')
    );

    expect(err).toMatchObject({
      code: 'EXECUTION_IN_FLIGHT',
      errorClass: 'public',
      http: 409
    });
    expect(err.message).toBe('This run is still in progress. Cancel the run before deleting it.');
  });
});
