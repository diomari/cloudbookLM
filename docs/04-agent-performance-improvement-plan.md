# Agent Performance Improvement Plan

## Goal

Improve CloudNotebook answer quality, especially for broad questions like:

- "What is this document about?"
- "Summarize this file"
- "What are the main themes?"
- "How does this relate to Cloudflare?"

The target is a noticeable improvement in:

- first-answer usefulness
- document-overview accuracy
- citation quality
- follow-up consistency
- reliability across TXT, PDF, DOCX, and URL sources

---

## Highest-Impact Priorities

### 1. Add document-level overview memory per source

**Why this matters**

The current chat path is chunk-driven. That works for narrow factual lookup, but weakens broad overview questions. The biggest improvement will come from giving the agent a document-level synopsis to use before or alongside chunk retrieval.

**Work**

- Generate a short structured overview after each source is indexed
- Store it in D1 for each source
- Include fields like:
  - title
  - 5-10 bullet summary
  - section outline
  - main entities/topics
  - likely user intents/questions the source can answer
- Use the overview first for:
  - "what is this about"
  - "summarize"
  - "main points"
  - section-outline questions
- Fall back to chunk retrieval for evidence/citations

**Expected gain**

Very high. This is the single most important quality improvement.

---

### 2. Make ingest asynchronous and source-normalization richer

**Why this matters**

DOCX and URL flows are still less robust than TXT/PDF, and the agent is only as good as the indexed content. Better indexing quality improves every later answer.

**Work**

- Move slow ingest/indexing into background jobs/workflows
- Return fast API acknowledgement instead of holding the request open
- Normalize extracted content before upload:
  - preserve headings
  - preserve lists/tables where possible
  - mark section boundaries clearly
  - strip boilerplate/navigation for URLs
- Persist ingest diagnostics:
  - extraction method used
  - chunk count
  - source text size
  - indexing duration

**Expected gain**

High. Improves reliability and retrieval quality at the root.

---

### 3. Introduce multi-stage retrieval for chat

**Why this matters**

Current retrieval is still relatively simple. Broad queries need a different retrieval strategy than narrow fact lookups.

**Work**

- Add query intent classification:
  - overview
  - fact lookup
  - comparison
  - follow-up clarification
  - source-specific question
- Route retrieval by intent:
  - overview -> source overview + top chunks
  - fact lookup -> focused top chunks
  - source-specific -> chunks from named source first
  - follow-up -> prior cited source boost
- Retrieve more than one chunk set when needed:
  - top semantic results
  - top source-matched results
  - top recency/prior-citation results
- Merge + dedupe results before prompting

**Expected gain**

High. Especially important for mixed notebooks and vague user phrasing.

---

### 4. Add reranking and source prioritization

**Why this matters**

The agent often loses performance not because data is absent, but because the best chunks are not ranked highest.

**Work**

- Add second-pass reranking over retrieved chunks
- Boost chunks by:
  - exact filename/source-name match
  - heading match
  - repeated term overlap
  - previously cited source in the conversation
  - section titles like "summary", "overview", "introduction", "conclusion"
- Prefer diversity across sections when answering broad questions

**Expected gain**

Medium-high. Makes answers sharper without changing UX.

---

### 5. Improve context packing before model call

**Why this matters**

Even with good retrieval, poor context packing leads to weak answers.

**Work**

- Split model context into clear blocks:
  - source overview(s)
  - best evidence chunks
  - prior turn context
  - user intent
- Add a compact answer plan block before the raw evidence:
  - likely answer focus
  - likely relevant sources
  - uncertainty notes
- Prefer fewer, better chunks over many shallow snippets
- Preserve source labels consistently

**Expected gain**

Medium-high. Better answers from the same retrieval set.

---

## Secondary Priorities

### 6. Add chat evaluation fixtures

**Work**

Create a repeatable eval set with queries like:

- what is this document about?
- summarize the key pillars
- what does the document say about Cloudflare?
- compare source A and source B
- answer a narrow factual question

Track:

- answer usefulness
- citation correctness
- whether the correct source was used
- false "insufficient context" rate

**Expected gain**

Medium. Prevents regressions and makes tuning measurable.

---

### 7. Add observability around retrieval misses

**Work**

Log for each chat turn:

- query
n- intent classification
- sources retrieved
- chunk count
- source names used in final prompt
- citation count
- whether the answer abstained

Create simple dashboards for:

- top failed query patterns
- top sources with poor retrieval
- abstention rate
- average indexed chunk count by source type

**Expected gain**

Medium. Helps target the next improvements quickly.

---

### 8. Add per-source cached embeddings/metadata features

**Work**

- store source-level metadata summaries
- store headings/section map separately
- store topic tags/entities
- allow retrieval to search these lightweight structures first

**Expected gain**

Medium. Good complement to document overviews.

---

### 9. Improve follow-up handling

**Work**

- remember last cited sources per conversation turn
- bias retrieval to those sources on ambiguous follow-ups
- track whether follow-up references:
  - "that"
  - "the second point"
  - "the document"
  - "the earlier source"

**Expected gain**

Medium. Strong UX improvement for multi-turn conversations.

---

### 10. Browser-level chat validation

**Work**

- test real WebSocket chat flow end-to-end
- verify streamed text, citations, refresh persistence, and follow-ups
- validate behavior on broad document-overview prompts

**Expected gain**

Medium. Required to confirm improvements are real in the user-facing path.

---

## Recommended Execution Order

### Phase 1 — Biggest wins
1. Document-level overview memory per source
2. Async ingest + richer source normalization
3. Multi-stage retrieval by query intent

### Phase 2 — Retrieval quality
4. Reranking + source prioritization
5. Better context packing
6. Follow-up retrieval bias

### Phase 3 — Measurement and hardening
7. Chat eval suite
8. Retrieval observability
9. Browser/WebSocket validation

---

## Definition of Success

We should consider this effort successful when the agent can reliably answer:

- "What is this document about?"
- "What are the main pillars?"
- "What does this say about Cloudflare?"
- "Summarize the source in 5 bullets"

with:

- correct source grounding
- relevant citations
- much lower false abstention
- consistent results across TXT, PDF, DOCX, and URL inputs

---

## Immediate next implementation recommendation

Start with **document-level overview generation and storage**.

If only one change is made first, this one should produce the most obvious improvement in broad document-summary questions.