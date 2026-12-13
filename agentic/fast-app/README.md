# `@agentic-kit/fast-app`

Host-neutral fast-app kit shared across the Constructive CLI (`@constructive-io/cli`), MCP server (`@agentic-kit/mcp`), and Constructive Desktop:

- **AppSpec contract & delta engine** (`src/app-spec/`): bundled `app-spec.schema.json` fallback (never fails with `No AppSpec schema`), validation with exact paths, translation to blueprint definitions, live model & drift detection.
- **Curated blueprints** (`src/blueprints/`): `agent`, `agentic_crm`, `data_room`, `fundraise`.
- **CORS & origins doctor** (`src/origins/`): additive `cors_settings` + `storage_module.allowed_origins` sync, server cache refresh, and preflight probes.
- **Static site deploy** (`src/deploy/`): `ensureAuthSite` + `@constructive-io/site-deploy` immutable CAS releases + live URL verification.
- **Template preflight & unpack** (`src/template/`): loud `node >= 22.19.0` & `pnpm` preflight, zip-slip/symlink/SHA-256 safe Option B `.tgz` unpack, and Option A `compose.ts` fallback preserving `packages/app/` + `.constructive/`.
- **Headless verification** (`src/headless/`, `src/pipeline/`): `tsc --noEmit`, ephemeral `next dev` server with process-group teardown, pure-Node CDP render checks, and static export verification.
