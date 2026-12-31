import assert from 'node:assert/strict';

import { settledToolStatus } from '../src/tool-status';

test('a call the user denied stays denied when the harness reports it as an error', () => {
  assert.equal(settledToolStatus('denied', false, true), 'denied');
});

test('other calls settle on their result, and a stop wins over a denial', () => {
  assert.equal(settledToolStatus('approved', false, false), 'ok');
  assert.equal(settledToolStatus('running', false, true), 'error');
  assert.equal(settledToolStatus('denied', true, true), 'aborted');
});
