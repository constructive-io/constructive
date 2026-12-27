# `@agentic-kit/fast-app`

Host-neutral fast-app kit shared across the Constructive CLI (`@constructive-io/cli`), MCP server (`@agentic-kit/mcp`), and Constructive Desktop:

- **AppSpec contract & delta engine** (`src/app-spec/`): bundled `app-spec.schema.json` fallback (never fails with `No AppSpec schema`), validation with exact paths, translation to blueprint definitions, live model & drift detection.
- **Curated blueprints** (`src/blueprints/`): `agent`, `agentic_crm`, `data_room`, `fundraise`.
- **CORS & origins doctor** (`src/origins/`): additive `cors_settings` + `storage_module.allowed_origins` sync, server cache refresh, and preflight probes.
- **Static site deploy** (`src/deploy/`): `ensureAuthSite` (provisions or reuses a bucket-backed app site, skipping the locked account site) + `@constructive-io/site-deploy` immutable CAS releases + live URL verification.
- **Template preflight & unpack** (`src/template/`): loud `node >= 22.19.0` & `pnpm` preflight, zip-slip/symlink/SHA-256 safe Option B `.tgz` unpack, and Option A `compose.ts` fallback preserving `packages/app/` + `.constructive/`.
- **Headless verification** (`src/headless/`, `src/pipeline/`): `tsc --noEmit`, ephemeral `next dev` server with process-group teardown, pure-Node CDP render checks, and static export verification.

## App builder phases

Use the host's published API records, never a hostname pattern. Static
apps call generated `loadEndpoints()` to load the same-origin gateway config
at `/.well-known/constructive/config.json`; the dev plugin serves that path
from the CLI context. SSR calls `defineEndpoints(context)` with the projected
`EndpointContext`. Do not write endpoints into app env files or source. Send
object, bucket, and site file uploads to `storage`, not to the site metadata
and release API. See the [endpoint and CORS rules](../../.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

- **Plan:** Use `planAppSpec` for a new app or `planAppUpdate` with a rendered view and the current live model for an existing app. `resolveAppPlan` selects only the destructive changes explicitly approved by the caller and preserves declined removals in the resulting spec.
- **Provision:** Use `provisionAppDatabase` with the host's authenticated request and optional held-name policy. It prepares once and resumes pending requests without changing their target.
- **Build:** Pass the resolved spec and approved calls to `generateApp` using its `schema` option, or use `applyAppSchema` separately. The host supplies the authenticated mutation and metadata readers. Calls run once, in order, and generation waits for the API to expose their changes. Database bindings, approval UI, and credentials stay with the host.
- **Seed:** Use `runAppSeedPipeline` to apply sample rows, start a host preview, verify, and commit in that order. The host supplies the owner session, metadata, and preview/commit callbacks. With no seed input it can still verify a sign-in-only run.
- **Verify:** Use `verifyApp` with its own ephemeral server or supply `devServer` for an existing preview. If the host supplies a restart callback, verification retries only the routes that returned 404, after one restart. The host still owns the preview lifecycle.
- **Deploy:** `prepareStaticDeploy` runs an injected build and fingerprints the deployable output, excluding host-managed `.well-known/`. Use `deployStaticApp` for the upload and release flow.
