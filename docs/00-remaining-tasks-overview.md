# Remaining Tasks Overview

This folder captures the work still needed after the initial CloudNotebook scaffold.

Current status as of 2026-05-28:

- The project structure, Worker routes, workflow, agent, and SPA exist.
- Cloudflare binding configuration has been updated to use the built-in AI Search `default` namespace.
- `npm run check` currently fails with TypeScript and API-shape issues.
- `npm run build` currently fails with both project-level API mismatches and a dependency-level `agents`/`zod` incompatibility.

## Priority Order

1. [01-build-stabilization-plan.md](/Users/diomarimad/code/cloudflare-agent/docs/01-build-stabilization-plan.md)
   Fix the code and dependency issues so the repo type-checks and builds.

2. [02-runtime-validation-plan.md](/Users/diomarimad/code/cloudflare-agent/docs/02-runtime-validation-plan.md)
   Validate the real Cloudflare resource setup and run the end-to-end smoke flow.

3. [03-production-hardening-plan.md](/Users/diomarimad/code/cloudflare-agent/docs/03-production-hardening-plan.md)
   Add the missing auth, testing, resilience, and operability layers needed beyond a local MVP.

## Immediate Blocking Findings

From `npm run check`:

- `@cloudflare/ai-chat` API assumptions are incorrect for the installed version.
- `ai` package exports do not match the current code path (`convertToModelMessages` is missing).
- Cloudflare runtime types are not available in the current TypeScript setup (`D1Database`, `ExportedHandler`, `cloudflare:workers` types).
- The `NotebookChatAgent` code assumes an `env` property shape and message/session APIs that do not match the installed SDK types.
- Client `agent.setState()` calls do not satisfy the full `NotebookChatState` type.

From `npm run build`:

- The project fails on the same `convertToModelMessages` import mismatch.
- The installed `agents` package also hits a dependency-level issue with `zod`:
  - `fromJSONSchema` is not exported from `zod/v3/external.js`

## Definition of Done for the next implementation pass

- `npm run check` passes
- `npm run build` passes
- `npm run types` produces usable Cloudflare env/runtime typings
- `npm run dev` starts cleanly
- The smoke flow in the runtime validation doc passes against a real Cloudflare account
