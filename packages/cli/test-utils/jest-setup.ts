import { AGENT_VARIABLES } from '@agentic-kit/command';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { versionRequest } from '../src/commands/account';

// A test that leaves CONSTRUCTIVE_STASH_DIR unset would open the real ~/.constructive. appstash takes
// APPSTASH_BASE_DIR in that case, so every test file gets a temporary one.
process.env.APPSTASH_BASE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-appstash-'));

// These tests may run in an agent's shell, which would make every run an agent's: a test that wants one sets it.
for (const name of AGENT_VARIABLES) delete process.env[name];

// status asks every backend it shows for its version, and a test's backend may be a real host (api.example.com),
// so no test reaches the network through it unless the test gives it a fetch of its own.
versionRequest.fetch = () => Promise.reject(new TypeError('fetch failed: the tests reach no network'));
