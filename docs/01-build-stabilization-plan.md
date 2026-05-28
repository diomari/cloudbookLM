# Build Stabilization Plan

## Goal

Make the repository type-check and build successfully with the currently selected Cloudflare stack, or intentionally change package versions and code paths until that is true.

## Scope

In scope:

- dependency version alignment
- Cloudflare runtime typing
- agent/server/client API mismatches
- workflow and Worker type correctness
- build-system compatibility issues

Out of scope:

- UX redesign
- feature expansion
- auth and production hardening

## Task Group 1: Fix Cloudflare runtime typing

### Problem

TypeScript cannot resolve key Cloudflare runtime types such as:

- `D1Database`
- `ExportedHandler`
- `cloudflare:workers`

### Work

- Run `npm run types` and inspect the generated `src/env.d.ts`.
- Decide whether generated bindings alone are enough or whether the repo also needs Workers runtime types in `tsconfig.json`.
- If needed, switch from a hand-authored env declaration to:
  - generated bindings file, plus
  - explicit runtime type support from Wrangler or Workers types
- Confirm `Workflow`, `Ai`, `R2Bucket`, `D1Database`, and `DurableObjectNamespace` all resolve cleanly.

### Acceptance criteria

- `npm run check` no longer reports missing Cloudflare platform types.

## Task Group 2: Reconcile installed Agents SDK APIs with the code

### Problem

The current code assumes APIs that do not match the installed packages:

- `ChatResponseResult` export mismatch
- `convertToModelMessages` missing from `ai`
- `toUIMessageStreamResponse()` not present on the result type being returned
- message/session append payloads do not match the current SDK types

### Work

- Inspect the installed package exports for:
  - `@cloudflare/ai-chat`
  - `agents`
  - `ai`
  - `workers-ai-provider`
- Update the chat agent to match the real installed APIs instead of the planned ones.
- Decide whether to:
  - keep `AIChatAgent`, or
  - switch the first version to a simpler `Agent` or plain Worker chat endpoint if the package alignment is too unstable
- Replace all unsupported imports and methods with the correct equivalents.
- Fix the session append/read types to match the real Session API contracts.

### Acceptance criteria

- `src/agent/notebook-chat-agent.ts` compiles without type assertions that hide SDK mismatches.
- The chat path returns a valid streaming response shape for the installed SDK versions.

## Task Group 3: Fix state and client typing

### Problem

The client writes partial agent state while `NotebookChatState` requires full state.

### Work

- Decide whether the client should:
  - always send full state objects, or
  - use a looser partial-update state type if supported by the SDK
- Type the `messages` and citation render paths explicitly so there are no implicit `any` errors.
- Remove temporary casts that bypass real type problems.

### Acceptance criteria

- `src/client/App.tsx` has no implicit `any` or invalid state assignment errors.

## Task Group 4: Resolve the `agents` / `zod` build incompatibility

### Problem

`npm run build` currently fails inside the installed `agents` package because `fromJSONSchema` is not exported from the resolved `zod` path.

### Work

- Inspect the exact versions in `pnpm-lock.yaml`.
- Determine the supported version matrix for:
  - `agents`
  - `@cloudflare/ai-chat`
  - `ai`
  - `zod`
- Fix by one of:
  - pinning compatible package versions
  - upgrading the Cloudflare packages as a set
  - downgrading `zod`
  - changing package manager resolution overrides if needed
- Reinstall cleanly after version changes and rerun both check and build.

### Acceptance criteria

- `npm run build` no longer fails inside third-party package code.

## Task Group 5: Tighten remaining code correctness

### Work

- Remove the `as never` escape hatch in `src/lib/search.ts` by using the correct AI Search binding types.
- Verify `this.env` usage in workflow and agent classes against the actual base class generics.
- Verify the workflow binding generic in `src/env.d.ts` matches the actual generated type shape.
- Confirm the Worker asset routing and API routing still compile after the typing changes.

### Acceptance criteria

- `npm run check` passes
- `npm run build` passes

## Execution order

1. Generate/fix Cloudflare runtime types
2. Inspect installed SDK exports and correct the agent implementation
3. Fix client state typing
4. Resolve package-version incompatibilities
5. Remove escape hatches and rerun full check/build
