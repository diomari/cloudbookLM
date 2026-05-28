# Production Hardening Plan

## Goal

Close the gap between a working MVP and a deployable internal or public service.

## Task Group 1: Access control

### Problem

There is no end-user authentication or access boundary in v1.

### Work

- Decide the first security boundary:
  - Cloudflare Access in front of the Worker, or
  - application-level auth if public multi-user support is planned next
- Protect:
  - `/`
  - `/api/*`
  - `/agents/*`
- Document local-dev vs protected-prod behavior.

### Acceptance criteria

- The app is not publicly exposed without a gate.

## Task Group 2: Observability and debugging

### Work

- Standardize structured logs across:
  - notebook creation
  - source ingest
  - retrieval
  - workflow execution
  - agent response lifecycle
- Add consistent IDs to all logs:
  - `notebookId`
  - `sourceId`
  - `jobId`
  - `sessionId`
- Document `wrangler tail` usage for support and debugging.

### Acceptance criteria

- A failed ingest, chat, or job run can be traced from logs alone.

## Task Group 3: Automated testing

### Work

- Add unit coverage for:
  - URL normalization
  - source size validation
  - prompt assembly
  - D1 helper behavior
- Add API-level tests for:
  - notebook creation
  - source creation validation
  - job creation validation
- Add one browser smoke test for:
  - bootstrap
  - source upload UI state
  - chat submission
  - job list rendering

### Acceptance criteria

- The repo has at least one automated path covering server logic and one covering the UI shell.

## Task Group 4: Failure handling and UX hardening

### Work

- Make agent and workflow failures surface clear user-facing messages.
- Add retry affordances for:
  - failed summary jobs
  - failed image jobs
  - failed source indexing
- Add empty-state and partial-state handling for:
  - no sources
  - pending-only notebook
  - artifact fetch failure

### Acceptance criteria

- Common failures do not collapse into generic crashes or blank UI regions.

## Task Group 5: Cost and quota controls

### Work

- Set explicit request-time guardrails for:
  - max retrieval results
  - chat output length
  - summary output length
  - image generation dimensions/steps
- Decide whether to add user-facing quotas before multi-user rollout.
- Document AI Search, Workers AI, and Workflow usage assumptions.

### Acceptance criteria

- The system has bounded default resource usage per action.

## Task Group 6: Post-MVP product extensions

### Candidate next features

- multi-user auth
- multiple notebooks per user
- richer source metadata filters
- full-site crawl ingestion
- citation click-through to source chunks
- artifact history/versioning
- export/share flows

These are not required for MVP stabilization and should not block the build/runtime plans.
