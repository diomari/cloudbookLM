# Runtime Validation Run Log — 2026-05-28

## Commands used

- `pnpm exec wrangler whoami`
- `pnpm exec wrangler d1 list`
- `pnpm exec wrangler r2 bucket list`
- `pnpm exec wrangler d1 execute cloudnotebook-db --remote --file schema.sql`
- `pnpm types`
- `pnpm check`
- `pnpm build`
- `pnpm exec wrangler deploy`
- `pnpm exec wrangler workflows describe notebook-output-workflow`
- `pnpm exec wrangler workflows list`
- local smoke requests against `pnpm dev`
- deployed smoke requests against `https://cloudnotebook.diom-dev.workers.dev`
- remote D1 inspection via `pnpm exec wrangler d1 execute cloudnotebook-db --remote --command "..."`
- R2 deletion check via `pnpm exec wrangler r2 object get cloudnotebook-files/...`

## Resource verification

- Account: `Diom`
- Account ID: `6f1126ffc89ba6c9f15cab05c40504e8`
- D1 database: `cloudnotebook-db`
- D1 database_id: `6fa7114f-bd5c-4111-b1d5-7280e44f2535`
- R2 bucket: `cloudnotebook-files` exists
- AI Search namespace: `default` bound successfully
- Workflow resource: `notebook-output-workflow`
- Workflow ID: `04129ecf-5765-4d2d-8a53-a27f72ed3a23`
- Deployed worker URL: `https://cloudnotebook.diom-dev.workers.dev`
- Deployed version at end of run: `286f1c8e-d99a-455b-8c79-3b5750662543`

## Config / code updates made during validation

- Updated `wrangler.jsonc` with the real D1 `database_id`
- Enabled remote AI binding in local config
- Switched source upload code away from `Blob` serialization
- Replaced `uploadAndPoll()` with manual AI Search polling
- Simplified AI Search query requests so `/api/jobs/:id` preview no longer returns `Invalid input`

## Schema / types

- Remote D1 schema apply: ✅
- Local D1 schema apply: ✅
- `pnpm types`: ✅
- `pnpm check`: ✅
- `pnpm build`: ✅
- `pnpm dev`: ✅
- `pnpm exec wrangler deploy`: ✅

## Local dev smoke flow

- Root served successfully from local Vite/Workers dev
- Page title returned: `CloudNotebook`
- API notebook creation succeeded locally
- Example local notebook created:
  - notebook_id: `b6b6c03e-80d8-46b1-8806-7a59cf95b204`
  - search_instance_id: `nb-b6b6c03e-80d8-46b1-8806-7a59cf95b204`

## Deployed smoke results

### Notebook creation

- Remote notebook creation: ✅
- Example deployed notebook IDs created during run:
  - TXT validation notebook: `9ef4dc56-8ae2-4285-bd83-63a56465699c`
  - PDF validation notebook: `99bb2368-f3ef-4922-aa4f-738f56ca0406`

### Source ingest

- TXT upload: ✅ indexed
  - source_id: `b855f639-6561-4b4a-8eba-c7ee9bba52dd`
  - ai_search_item_id: `00def60300f549ce9117ee1fdcc5e3cf`
- PDF upload: ✅ indexed
  - source_id: `18d8829d-ba80-4691-98bf-d412e0feb8af`
  - ai_search_item_id: `f7c40750797846e3a23859b31ed94e17`
- DOCX upload: ⚠️ request exceeded harness timeout; remote source rows remained `pending`
  - latest observed source_id: `9e6674dc-8db5-4670-9523-d4cfb22a1ae6`
- URL ingest (`https://www.cloudflare.com/robots.txt`): ⚠️ request exceeded harness timeout; remote source row remained `pending`
  - latest observed source_id: `0a5d0da5-b180-419c-a1b1-5703ce0e3745`
- Oversized upload (>4 MB): ✅ rejected before indexing
  - response: `400 {"error":"Source exceeds 4 MB AI Search item limit","details":null}`

### Workflow validation

- Summary job creation: ✅ queued
- Summary workflow execution: ❌ failed
  - job_id: `8abebabd-29bb-42ff-806d-e3975411db12`
  - error: `AiGatewayError: 2001: Please configure AI Gateway in the Cloudflare dashboard`
- Image job creation: ✅ queued
- Image workflow execution: ❌ failed
  - job_id: `76f85cac-b0b0-4bbb-9caa-5161f14c6d26`
  - error: `AiGatewayError: 2001: Please configure AI Gateway in the Cloudflare dashboard`
- `/api/jobs/:id` preview endpoint: ✅ fixed during run

### Delete / cleanup validation

- Source deletion via API: ✅ `204`
- Deleted source disappeared from notebook payload: ✅
- Archived R2 source object missing after delete: ✅
  - checked key: `sources/9ef4dc56-8ae2-4285-bd83-63a56465699c/b855f639-6561-4b4a-8eba-c7ee9bba52dd/runtime-smoke.txt`

## Chat validation

- Not fully automated in this run
- Reason: current harness did not drive the app’s WebSocket chat UI end-to-end
- Prerequisites for meaningful chat validation now appear to be:
  - at least one reliably indexed source
  - AI Gateway configured so downstream model calls succeed

## Gateway follow-up completed

After `cloudnotebook-gateway` was created, task 1 was revalidated and the app was updated:

- `wrangler.jsonc`
  - `SUMMARY_MODEL` changed from `anthropic/claude-sonnet-4` to `@cf/meta/llama-4-scout-17b-16e-instruct`
- `src/workflows/notebook-workflow.ts`
  - summary and prompt-rewrite steps now use `createWorkersAI(...gateway...)` + `generateText(...)`
  - FLUX.2 image generation now sends multipart form data correctly
  - final image generation bypasses AI Gateway because gateway currently rejects `ReadableStream` multipart payloads

Validated on deployed worker `https://cloudnotebook.diom-dev.workers.dev`:

- Summary workflow: ✅
  - job_id: `ae23a44a-c132-4d2e-9d3a-9eb96fce4c3b`
  - artifact: `jobs/ae23a44a-c132-4d2e-9d3a-9eb96fce4c3b/summary.md`
- Image workflow: ✅
  - job_id: `42c5d9cd-a6b2-4166-8658-6d241fedb9fb`
  - artifact: `jobs/42c5d9cd-a6b2-4166-8658-6d241fedb9fb/image.png`
  - output size: `543327` bytes

## Remaining runtime issues

1. DOCX and URL ingest are not yet robust
   - request path can remain `pending` under current synchronous HTTP flow
   - likely needs async/background indexing instead of waiting inside the request

2. Chat flow still needs explicit browser/WebSocket smoke coverage
   - API and deployment are working
   - gateway-backed chat path should be validated in-browser now that summary/image flows are fixed

## Current assessment

- Build stabilization is complete
- AI Gateway task is complete for text generation and workflow orchestration
- Summary and image workflows are validated end-to-end on deployed infrastructure
- D1, R2, AI Search instance creation, workflow resource creation, and source deletion are validated
- TXT and PDF ingest are validated
- Main remaining blockers are async handling for slower DOCX/URL ingest and browser-level chat validation
