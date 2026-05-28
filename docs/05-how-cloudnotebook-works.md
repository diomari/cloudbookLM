# How CloudNotebook Works

## Overview

CloudNotebook is a **single-worker, source-grounded agentic AI workspace** built on Cloudflare.

It lets a user:

- create a notebook
- upload files or add URLs as sources
- index those sources into searchable knowledge
- chat with an AI agent grounded in the notebook
- run background jobs that produce:
  - markdown summaries
  - generated images

The system is designed around a simple idea:

> combine **retrieval**, **state**, **memory**, and **asynchronous actions** so the AI behaves more like an agent than a stateless chatbot.

---

## What makes it “agentic”

CloudNotebook is not just sending prompts to a model. It uses multiple Cloudflare primitives to give the system core agent behaviors:

1. **Perception / grounding**
   - reads notebook sources through **AI Search**
   - retrieves relevant document chunks before answering

2. **Memory**
   - stores notebook metadata and job/source state in **D1**
   - stores chat state in a **Durable Object chat agent**
   - keeps lightweight durable conversational memory via the Agents session API

3. **Reasoning**
   - uses **Workers AI** models for chat, rewriting, summarization, and prompt generation

4. **Action / orchestration**
   - launches asynchronous work through **Workflows**
   - generates output artifacts and updates job state over time

5. **Persistence**
   - stores raw uploaded files and generated artifacts in **R2**

6. **Realtime interaction**
   - streams grounded chat responses through **@cloudflare/ai-chat** on top of Cloudflare Agents

That combination is what gives the project its agentic character.

---

## Cloudflare services used

### 1. Cloudflare Workers

The project runs as a Worker and acts as the main application server.

It handles:

- API routes under `/api/*`
- agent routes under `/agents/*`
- static asset serving for the frontend SPA
- orchestration between storage, search, chat, and workflows

Main entry point:

- `src/index.ts`

---

### 2. Cloudflare Agents + Durable Objects

The chat system is implemented as a **Durable Object-backed agent** using:

- `agents`
- `@cloudflare/ai-chat`

Main class:

- `src/agent/notebook-chat-agent.ts`

This agent is responsible for:

- maintaining chat session state
- persisting messages in SQLite-backed Durable Object storage
- streaming assistant responses
- storing citations per assistant message
- maintaining lightweight durable memory for follow-up turns

Why this matters:

- each chat session becomes stateful
- the AI can keep context over multiple turns
- the system can stream responses in realtime instead of waiting for a full completion

---

### 3. D1 Database

D1 stores application metadata and operational state.

Schema:

- `schema.sql`

Tables:

- `notebooks`
  - notebook identity
  - linked AI Search instance id
- `sources`
  - uploaded or URL-based sources
  - status (`pending`, `indexed`, `failed`)
  - linked AI Search item id
  - archive object key in R2
- `jobs`
  - summary/image jobs
  - status (`queued`, `running`, `done`, `failed`)
  - output artifact key

Why this matters:

- D1 is the system-of-record for notebook structure
- the Worker, chat agent, and workflows can all coordinate through shared relational state

---

### 4. R2

R2 is used for object storage.

It stores:

- uploaded source files
- generated markdown summary artifacts
- generated image artifacts

Examples:

- source archive keys like `sources/{notebookId}/{sourceId}/{filename}`
- job outputs like `jobs/{jobId}/summary.md` and `jobs/{jobId}/image.png`

Why this matters:

- the app separates metadata from file/blob storage
- large or binary outputs stay out of D1

---

### 5. AI Search

AI Search is the grounding layer.

Each notebook gets its own AI Search instance.

Flow:

- notebook created
- Worker creates an AI Search instance for it
- sources are uploaded into that instance
- later, the agent queries that instance for relevant chunks

Main implementation:

- `src/lib/search.ts`

What it does:

- create per-notebook search instances
- upload source content for indexing
- poll indexing status
- retrieve chunks for a user query
- build citation-ready context blocks for the chat agent and workflows

Why this matters:

- it turns raw source files into retrievable semantic context
- this is what grounds answers in the user’s notebook rather than general model knowledge

---

### 6. Workers AI

Workers AI provides the actual model execution.

Used for:

- chat responses
- summary generation
- prompt rewriting
- image generation

Configured models include:

- chat model
- summary model
- rewrite model
- image model

The app uses two patterns:

1. **AI SDK + workers-ai-provider**
   - used for chat and some workflow text generation
2. **direct `env.AI.run(...)`**
   - used where lower-level request control is needed, such as multipart image generation

Why this matters:

- different model tasks are separated by responsibility
- the system uses the right model interface for the job instead of forcing everything through one path

---

### 7. AI Gateway

AI Gateway is used to route and observe supported model traffic.

Configured through:

- `AI_GATEWAY_ID`

Used for:

- chat model calls
- summary generation
- prompt rewriting

Current note:

- final image generation is routed directly to Workers AI because multipart `ReadableStream` payloads are not currently supported through the gateway path used here

Why this matters:

- gives a central policy and observability point for model traffic
- enables a cleaner model-routing layer for text workflows

---

### 8. Cloudflare Workflows

Workflows handle longer-running background operations.

Main class:

- `src/workflows/notebook-workflow.ts`

Jobs supported:

- `summary`
- `image`

Flow:

- user creates a job
- Worker inserts a D1 job row
- Workflow is triggered
- workflow marks job running
- workflow performs model + retrieval work
- workflow writes artifact to R2
- workflow marks job done or failed

Why this matters:

- keeps expensive work out of the request-response path
- gives retry and step orchestration support
- moves the system toward true agent actions rather than only interactive chat

---

## High-level architecture

```mermaid
flowchart TD
    U[User Browser SPA] --> W[Cloudflare Worker]
    W --> D1[(D1)]
    W --> R2[(R2)]
    W --> AIS[AI Search]
    W --> AG[NotebookChatAgent Durable Object]
    W --> WF[NotebookWorkflow]

    AG --> AIS
    AG --> AI[Workers AI]
    AG --> D1

    WF --> AIS
    WF --> AI
    WF --> R2
    WF --> D1
```

---

## Application layers

## 1. Frontend SPA

Client code lives in:

- `src/client/*`

Main UI responsibilities:

- bootstrap a notebook
- upload files
- add URLs
- show source status
- open a persistent chat session
- create summary/image jobs
- preview generated outputs

The SPA talks to:

- REST API endpoints for notebook/source/job operations
- chat agent APIs for streaming conversation

---

## 2. Worker API layer

`src/index.ts` is the main server/router.

It handles:

- notebook creation
- file ingest
- URL ingest
- source deletion
- job creation
- job retrieval
- artifact serving
- health checks
- agent routing

This is the integration hub where all Cloudflare services are wired together.

---

## 3. Search / grounding layer

`src/lib/search.ts` turns source content into retrieval context.

Key behaviors:

- creates one AI Search instance per notebook
- uploads content to AI Search
- polls until indexing completes
- executes search queries
- builds retrieved citation snippets
- applies extra logic for broad document-overview questions

This layer is central to answer quality.

---

## 4. Stateful chat agent layer

`src/agent/notebook-chat-agent.ts` is the conversational core.

It does more than call a model:

- reads the latest user message
- searches the notebook for relevant evidence
- loads notebook snapshot context
- loads durable memory context
- combines these into a system prompt
- streams the answer back to the client
- stores citations for the final assistant message
- appends memory for future follow-ups

This is the main “agent loop” of the app.

---

## 5. Background job layer

`src/workflows/notebook-workflow.ts` runs non-chat actions.

It performs:

- grounded summary generation
- image prompt rewriting
- image generation
- artifact persistence
- job status updates

This gives the system a second mode beyond chat: **task execution**.

---

## End-to-end flows

## Flow A: Create a notebook

1. Browser loads app
2. If no notebook exists locally, frontend calls `POST /api/notebooks`
3. Worker creates:
   - notebook id
   - per-notebook AI Search instance
   - D1 notebook row
4. frontend stores notebook id locally

---

## Flow B: Upload a source

1. User uploads a file or submits a URL
2. Worker creates a D1 source row with `pending`
3. File is stored in R2 if applicable
4. Worker uploads normalized content to AI Search
5. Worker polls indexing status
6. D1 source row becomes `indexed` or `failed`

Result:

- the source is now searchable by the agent

---

## Flow C: Ask a chat question

1. User sends a chat message
2. `NotebookChatAgent` receives the turn
3. Agent extracts the user text
4. Agent searches the notebook via AI Search
5. Agent loads:
   - notebook snapshot
   - durable memory
   - prior related turn memory
6. Agent builds grounded prompt context
7. Agent streams model output back to the UI
8. Agent stores citations and memory after completion

Result:

- answers are grounded in notebook evidence, not only general model knowledge

---

## Flow D: Run a summary job

1. User submits summary prompt
2. Worker inserts D1 job row as `queued`
3. Workflow starts and marks it `running`
4. Workflow retrieves grounded context from AI Search
5. Workflow generates markdown summary with Workers AI
6. Workflow stores artifact in R2
7. Workflow marks job `done`
8. UI can fetch output from `/api/jobs/:id/output`

---

## Flow E: Run an image job

1. User submits image prompt
2. Worker inserts D1 job row as `queued`
3. Workflow starts and marks it `running`
4. Workflow retrieves notebook context
5. Workflow rewrites the prompt into a visual scene description
6. Workflow generates image bytes
7. Image stored in R2
8. Job marked `done`

---

## How the project uses Cloudflare features well

## Durable Objects for conversational state

Instead of treating chat as stateless HTTP, the app uses a Durable Object agent.

Benefit:

- each session can retain context, state, citations, and memory naturally

---

## AI Search for notebook grounding

Instead of embedding everything manually and building custom vector plumbing, the app uses AI Search as a first-class retrieval service.

Benefit:

- simpler per-notebook semantic search
- source chunk retrieval with metadata
- easy grounding layer for agent responses

---

## D1 + R2 split for structured data vs files

This is a clean architectural separation:

- D1 for metadata and orchestration state
- R2 for binary and large artifacts

Benefit:

- easier scaling and simpler data model

---

## Workflows for asynchronous actions

Summary and image generation are modeled as jobs, not blocking requests.

Benefit:

- better user experience
- clearer retry semantics
- more agent-like behavior

---

## AI Gateway as a model routing layer

Text flows go through AI Gateway where supported.

Benefit:

- better centralization of text-model traffic
- easier observability and routing evolution

---

## Current strengths

The project already has a strong foundation:

- grounded notebook retrieval
- stateful multi-turn chat
- durable source/job persistence
- asynchronous artifact generation
- citation-aware answers
- per-notebook knowledge isolation

This is already more agentic than a standard RAG chatbot because it combines:

- retrieval
- memory
- orchestration
- persistence
- realtime interaction
- background task execution

---

## Current limitations

A few limitations remain:

1. chat is still mostly chunk-driven
   - broad “what is this whole document about?” questions can still be weaker than targeted questions

2. DOCX and URL ingest are less robust than TXT/PDF
   - slower paths still need stronger async handling

3. browser-level chat validation is still incomplete
   - backend paths are working, but full end-to-end conversational QA can be improved further

4. source-level overview memory is not yet fully implemented
   - this would improve broad summary questions significantly

---

## Why this architecture is a good fit for agentic AI on Cloudflare

Cloudflare is a strong fit here because the platform provides all the building blocks in one deployment model:

- **Workers** for app logic
- **Durable Objects / Agents** for stateful conversation
- **D1** for relational state
- **R2** for artifacts and raw sources
- **AI Search** for grounding
- **Workers AI** for inference
- **AI Gateway** for model routing
- **Workflows** for asynchronous tasks

That allows CloudNotebook to behave like a coordinated AI system instead of a single prompt template.

In short:

> CloudNotebook works by combining Cloudflare’s state, storage, search, inference, and orchestration services into a grounded, persistent, multi-turn AI workspace.

It is an example of how to build an **agentic AI application** by treating the model as just one component inside a larger stateful system.