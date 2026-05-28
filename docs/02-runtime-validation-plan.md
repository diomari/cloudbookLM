# Runtime Validation Plan

## Goal

Prove that the app works end-to-end against real Cloudflare resources after build stabilization is complete.

## Prerequisite

Do not start this plan until:

- `npm run check` passes
- `npm run build` passes
- `npm run dev` starts successfully

## Task Group 1: Resource verification

### Work

- Confirm the configured D1 database exists and the `database_id` in [wrangler.jsonc](/Users/diomarimad/code/cloudflare-agent/wrangler.jsonc) is real.
- Confirm the R2 bucket `cloudnotebook-files` exists.
- Confirm the AI Gateway referenced by `AI_GATEWAY_ID` exists in the same account.
- Confirm the Worker is using AI Search namespace `default`.
- Confirm the account has access to:
  - Workers AI
  - AI Search
  - Workflows
  - Durable Objects

### Acceptance criteria

- No resource-lookup failures when starting local dev or deploying preview builds.

## Task Group 2: Schema and type generation

### Work

- Run:
```bash
npx wrangler d1 execute cloudnotebook-db --file schema.sql
npm run types
```
- Verify the generated bindings file still matches the current runtime config after any config edits.

### Acceptance criteria

- D1 schema applies cleanly
- Generated env types are current

## Task Group 3: Local dev smoke flow

### Work

- Start the app:
```bash
npm run dev
```
- Open the local UI and verify notebook bootstrap.
- Confirm the default notebook is created successfully in D1 and AI Search.

### Acceptance criteria

- The landing workspace renders without crashing
- A notebook is created automatically on first load

## Task Group 4: Source ingest validation

### Work

- Upload:
  - one `.txt`
  - one `.pdf`
  - one `.docx`
- Add one public URL via the URL ingest form.
- Attempt to upload a file larger than 4 MB.

### Acceptance criteria

- Small supported files reach `indexed`
- URL ingest reaches `indexed`
- Oversized files are rejected with a clear error before indexing

## Task Group 5: Chat validation

### Work

- Ask a question with a known answer from a single uploaded source.
- Verify the answer streams.
- Verify citations render under the assistant response.
- Ask a follow-up question in the same session.
- Refresh the page and confirm the chat session and notebook linkage still behave correctly.

### Acceptance criteria

- Responses are source-grounded
- Citation cards correspond to the retrieved sources
- Follow-up turns use prior context

## Task Group 6: Workflow validation

### Work

- Trigger one summary job.
- Trigger one image job.
- Observe D1 job states transition through `queued -> running -> done`.
- Confirm artifacts are retrievable from `/api/jobs/:id/output`.

### Acceptance criteria

- Summary returns markdown artifact
- Image returns PNG artifact
- Failed jobs surface readable error state

## Task Group 7: Delete and cleanup validation

### Work

- Delete an indexed source from the UI.
- Confirm:
  - D1 row removal
  - AI Search item deletion
  - archived R2 source deletion when applicable

### Acceptance criteria

- Deleted sources disappear from the UI and no longer participate in retrieval

## Deliverables

- A short run log with:
  - commands used
  - any resource IDs created
  - smoke-test results
  - remaining runtime issues, if any
