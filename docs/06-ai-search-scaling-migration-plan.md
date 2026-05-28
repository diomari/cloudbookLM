# AI Search Scaling Migration Plan

## Goal

Move CloudNotebook from:

- **one AI Search instance per notebook**

to a more scalable model such as:

- **one shared AI Search instance per workspace / tenant**, or
- **one shared AI Search instance for the whole app**

while preserving:

- notebook-level grounding
- source-level citations
- clean deletion behavior
- future multi-tenant safety

---

## Why this change is needed

The current architecture creates a new AI Search instance every time a notebook is created.

That is acceptable for an MVP, but it becomes operationally expensive over time.

### Current drawbacks

- too many AI Search instances to manage
- harder lifecycle cleanup
- harder observability and support
- harder reindexing/migrations later
- more complex account-level operations as notebook count grows
- scaling story depends on instance sprawl

### What we want instead

A model where indexing is partitioned by metadata, not by creating a new AI Search instance per notebook.

---

## Recommended target architecture

## Preferred option

Use:

- **one shared AI Search instance per workspace / account / tenant**

and store item metadata such as:

- `workspaceId`
- `notebookId`
- `sourceId`
- `sourceKind`
- `filename`
- `originUrl`

If the app is still single-user and not yet multi-tenant, a simpler intermediate option is:

- **one shared AI Search instance for the entire app**

This should still use metadata partitioning, so later migration to per-workspace instances is easy.

---

## Target design

### Today

```text
Notebook A -> AI Search instance A
Notebook B -> AI Search instance B
Notebook C -> AI Search instance C
```

### Target

```text
Shared AI Search instance
  |- item metadata: notebookId = A
  |- item metadata: notebookId = B
  |- item metadata: notebookId = C
```

Retrieval becomes:

- search shared instance
- constrain results to the active notebook/workspace by metadata filtering

---

## Core design principles

1. **Metadata is the partition boundary**
   - notebook identity must be first-class metadata on every indexed item

2. **D1 remains the source of truth**
   - notebooks/sources/jobs still live in D1
   - AI Search is a retrieval index, not the authoritative database

3. **Deletion must stay deterministic**
   - deleting a source should still delete its AI Search item id directly

4. **Migration must be incremental**
   - avoid a big-bang cutover
   - prefer dual-write + backfill + switch-over

5. **Multi-tenant evolution should stay possible**
   - do not hardcode assumptions that prevent future workspace-level search partitioning

---

## What changes in the data model

## Current D1 state

`notebooks.search_instance_id` stores the AI Search instance created for that notebook.

This tightly couples notebook identity to instance identity.

## Target D1 state

Recommended transition:

### Keep temporarily
- `search_instance_id` during migration only

### Add
- `search_scope_id` or `workspace_search_instance_id`
  - identifies the shared AI Search instance used by that notebook
- optionally `workspace_id` if not present yet

### Long-term
- deprecate notebook-specific `search_instance_id`
- notebooks should reference a shared search scope instead

---

## Metadata contract for indexed items

Every AI Search item should include at minimum:

- `notebookId`
- `sourceId`
- `sourceKind`
- `filename`

Recommended additions:

- `workspaceId`
- `displayName`
- `originUrl`
- `uploadedAt`
- `mimeType`

This metadata becomes critical for:

- notebook scoping
- retrieval filtering
- support/debugging
- future analytics

---

## Code areas that will change

## 1. Notebook creation

Current behavior:

- notebook creation also creates an AI Search instance

Target behavior:

- notebook creation should **not** create a new search instance
- instead it should:
  - assign notebook to an existing shared search scope, or
  - create one only at workspace/account bootstrap time

Files involved:

- `src/index.ts`
- `src/lib/search.ts`
- D1 schema / notebook insert path

---

## 2. Source indexing

Current behavior:

- source upload looks up notebook’s dedicated search instance
- item is uploaded into that isolated notebook instance

Target behavior:

- source upload writes into the shared search instance
- item metadata carries notebook identity

Files involved:

- `src/lib/search.ts`
- source create handlers in `src/index.ts`

---

## 3. Retrieval

Current behavior:

- retrieval looks only inside the notebook’s own AI Search instance

Target behavior:

- retrieval queries the shared instance
- results must be filtered/scoped to active notebook metadata
- overview fallback and source-matching logic should continue to work on top

Files involved:

- `src/lib/search.ts`
- `src/agent/notebook-chat-agent.ts`
- `src/workflows/notebook-workflow.ts`

---

## 4. Source deletion

Current behavior:

- source deletion deletes the specific item id from notebook’s instance

Target behavior:

- source deletion still deletes by `ai_search_item_id`
- this remains straightforward even in shared-instance design

This is one reason item-id tracking in D1 remains important.

---

## Migration strategy

## Phase 1 — Prepare the codebase

### Task 1: introduce search-scope abstraction

Instead of treating search as “notebook instance”, create a small abstraction:

- `resolveSearchScope(env, notebookId)`
- `getSearchInstanceForNotebook(env, notebookId)`

Initially it may still return the notebook-specific instance.
Later it can return a shared instance.

**Why**

This minimizes app-wide rewrites.

---

### Task 2: standardize item metadata

Ensure every indexed item always includes:

- `notebookId`
- `sourceId`
- `sourceKind`
- `filename`
- optional `workspaceId`

Do this before switching to shared search.

**Why**

Metadata-first indexing is required no matter which migration path is chosen.

---

### Task 3: add schema support for shared scopes

Add the fields/tables needed for shared search scope management.

Possible options:

#### Option A: add to notebooks table
- `search_scope_id TEXT`

#### Option B: introduce workspaces table
- `workspaces.id`
- `workspaces.search_instance_id`
- notebooks reference `workspace_id`

If multi-tenant evolution is expected, **Option B is better**.

---

## Phase 2 — Create shared search scope

### Task 4: create the shared AI Search instance

Provision a single AI Search instance for the app or for a workspace.

Examples:

- `cloudnotebook-shared`
- `workspace-{workspaceId}`

Store that id in D1 or configuration.

---

### Task 5: dual-write new sources

For a transition period:

- continue writing to notebook-specific instance
- also write to shared instance

This lets retrieval be tested on the new design without cutting over immediately.

**Why**

Lower-risk migration path.

---

## Phase 3 — Switch retrieval

### Task 6: update retrieval to use shared instance

Change `searchNotebook(...)` so it:

- resolves the shared instance
- issues search there
- filters/scopes results to the active notebook

If AI Search metadata filtering is available and stable for the request shape, use it.
If not, fallback options include:

- filtering retrieved chunks by metadata client-side
- requesting larger candidate sets then narrowing them

**Important**

This is the most sensitive part of the migration because answer quality depends on it.

---

### Task 7: validate citations and overview logic

Make sure the following still work after switching retrieval:

- citations show the right source
- broad overview questions pull the right document chunks
- named-source queries prefer the named source
- follow-up queries don’t leak across notebooks

---

## Phase 4 — Backfill old content

### Task 8: backfill notebook-specific instances into shared scope

For all existing notebooks:

- read their indexed sources from D1
- re-upload/reindex them into the shared instance with proper metadata
- confirm item ids and retrieval quality

Options:

- re-upload from R2 if file-backed
- rehydrate from normalized source text if stored or reconstructable

**Recommendation**

Build a one-off migration job or Workflow for this.

---

### Task 9: compare results before cutover

For a subset of notebooks/questions, compare:

- old notebook-instance retrieval results
- new shared-instance retrieval results

Measure:

- relevance of top chunks
- citation correctness
- broad-document answer quality
- false abstention rate

---

## Phase 5 — Cut over and simplify

### Task 10: stop creating per-notebook instances

Once confidence is high:

- remove per-notebook AI Search instance creation from notebook creation flow
- create notebooks without provisioning new search instances

---

### Task 11: stop writing to notebook-specific instances

- all new sources go only to shared scope
- deletion continues by item id

---

### Task 12: deprecate notebook-specific instance references

Eventually:

- stop using `notebooks.search_instance_id`
- remove or archive obsolete instance references
- optionally clean up old AI Search instances

---

## Risk areas

### 1. Cross-notebook leakage

If retrieval filtering is weak, a shared instance can return chunks from the wrong notebook.

**Mitigation**

- strict metadata contract
- filtering in retrieval layer
- notebook-specific eval tests

---

### 2. Retrieval quality regression

Per-notebook isolation naturally narrows the search space. Shared-instance search may reduce relevance if filtering is not strong enough.

**Mitigation**

- use metadata filters where possible
- increase candidate pool before client-side filtering
- rerank notebook-matching chunks higher

---

### 3. Migration complexity

Backfilling old sources may be operationally messy.

**Mitigation**

- dual-write first
- backfill gradually
- keep rollback path during cutover

---

## Recommended implementation order

### Immediate
1. add metadata-first indexing everywhere
2. add search-scope abstraction
3. add D1 support for shared scope ids

### Next
4. create one shared AI Search instance
5. dual-write new sources
6. switch retrieval for a test cohort

### Then
7. backfill old notebooks
8. remove per-notebook instance creation
9. clean up old instances

---

## Success criteria

The migration is successful when:

- new notebooks do not create their own AI Search instances
- retrieval remains notebook-scoped and citation-correct
- answer quality is at least as good as before
- source deletion still works cleanly
- operational management is simpler because instance count stays bounded

---

## Recommendation for this repo

For CloudNotebook specifically, the best practical next target is:

- **one shared AI Search instance for the app now**
- design metadata and schema so it can become **one per workspace** later

That gives the simplest operational win now without overcomplicating the current product stage.

---

## Immediate next implementation recommendation

Start with these 3 tasks:

1. add a **search-scope abstraction** in `src/lib/search.ts`
2. standardize **metadata-first indexing** for every source
3. stop tying notebook creation directly to AI Search instance creation in the next architecture pass

These are the safest changes with the highest long-term payoff.