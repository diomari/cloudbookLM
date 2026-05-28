# CloudNotebook

CloudNotebook is a greenfield NotebookLM-style research workspace built as a single Cloudflare Worker app. It combines:

- AI Search for per-notebook retrieval
- Agents SDK and `AIChatAgent` for streaming chat
- D1 for notebook, source, and job metadata
- R2 for generated artifacts and optional source archival
- Workflows for summary and image jobs
- Workers AI plus AI Gateway for model execution

## Project Shape

- `src/index.ts`: main Worker entrypoint, REST API router, asset fallback, agent routing
- `src/agent/notebook-chat-agent.ts`: streaming grounded chat plus citation persistence
- `src/workflows/notebook-workflow.ts`: summary and image generation workflow
- `src/lib/*`: D1, AI Search, prompt, and normalization helpers
- `src/client/*`: React SPA
- `schema.sql`: D1 schema
- `wrangler.jsonc`: Cloudflare bindings and runtime config

## Prerequisites

1. Node.js 18 or newer
2. A Cloudflare account with Workers enabled
3. Wrangler authenticated with your account
4. A D1 database and R2 bucket created in the target account
5. An AI Gateway created in the same account

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create Cloudflare resources:

```bash
npx wrangler r2 bucket create cloudnotebook-files
npx wrangler d1 create cloudnotebook-db
```

3. Update [wrangler.jsonc](/Users/diomarimad/code/cloudflare-agent/wrangler.jsonc) with:

- the real D1 `database_id`
- your preferred `AI_GATEWAY_ID`
- any model overrides you want in `vars`

AI Search note:

- This scaffold uses the built-in `default` AI Search namespace so it works without provisioning a separate namespace first.
- If you later want a dedicated namespace, create it explicitly and then change the `ai_search_namespaces[0].namespace` value:

```bash
npx wrangler ai-search namespace create cloudnotebook
```

4. Apply the schema:

```bash
npx wrangler d1 execute cloudnotebook-db --file schema.sql
```

5. Generate binding types:

```bash
npm run types
```

## Local Development

Start the full-stack dev server:

```bash
npm run dev
```

Notes:

- The app uses `remote: true` on the AI Search namespace binding so local dev can talk to deployed AI Search resources.
- The SPA auto-creates one default notebook on first load and persists the notebook ID and chat session ID in local storage.

## Smoke Test

1. Open the app locally.
2. Confirm a default notebook appears.
3. Upload a small `.txt`, `.pdf`, or `.docx` file and wait for `indexed`.
4. Add one public URL and wait for `indexed`.
5. Ask a grounded chat question and confirm citations appear under the assistant response.
6. Ask a follow-up question in the same session and confirm the response uses prior context.
7. Run a summary job and confirm it transitions to `done`, then preview the markdown artifact.
8. Run an image job and confirm the generated image is viewable.
9. Delete a source and confirm it disappears from the source list.

## Important Limits

- AI Search built-in item upload limit is currently 4 MB per file.
- URL ingest in this version is single-page fetch plus normalization, not recursive crawl.
- There is no end-user auth in v1. Put the Worker behind Cloudflare Access before exposing it outside a trusted environment.
