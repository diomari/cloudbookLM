# Quiz Feature Design

Date: 2026-05-29
Feature: Interactive multiple-choice quiz generated from indexed notebook sources

## Overview

Users can generate a quiz from their indexed notebook sources and take it in a focused full-screen experience. The AI produces 8 multiple-choice questions grounded in the source material, each with 4 options, a correct answer, and a source-backed explanation. Questions appear one at a time; selecting an option locks the answer, shows feedback, then advances to the next question. A results screen closes out the session.

## Architecture

This follows the existing job/workflow pattern exactly:
- `"quiz"` is added as a third `JobKind`
- A Cloudflare Workflow runs quiz generation asynchronously
- The artifact (JSON) is stored in R2 and served by the existing output endpoint
- The UI adds a trigger button, a "Start" action on completed quiz job rows, and a full-screen overlay component

No new infrastructure required.

## Data Model

### types.ts

```ts
export type JobKind = "summary" | "image" | "quiz";
```

No DB schema changes. The existing `jobs` table handles quiz jobs via the `kind` column.

The `query` field for quiz jobs stores the fixed string:
`"Quiz: 8 questions from indexed sources"`

This gives the job row something meaningful to display.

### Quiz artifact schema (stored as `jobs/${jobId}/quiz.json`)

```ts
interface QuizArtifact {
  questions: Array<{
    id: string;                            // "q1" through "q8"
    question: string;
    options: [string, string, string, string]; // exactly 4
    correctIndex: 0 | 1 | 2 | 3;
    explanation: string;                   // grounded in source material
  }>;
}
```

Content-type: `application/json`.

## Backend

### API route: POST /api/jobs/quiz

Request body:
```json
{ "notebookId": "<uuid>" }
```

Response (same shape as existing job routes):
```json
{ "id": "<uuid>", "status": "queued" }
```

The route creates a job record with `kind = "quiz"` and `query = "Quiz: 8 questions from indexed sources"`, then triggers the Workflow. Validated and handled in `src/index.ts` alongside the existing `/api/jobs/summary` and `/api/jobs/image` routes.

### Artifact serving

No changes. `GET /api/jobs/:id/output` already proxies R2 artifacts.

### Workflow: runQuiz

New function in `src/workflows/notebook-workflow.ts`:

1. Search the notebook for top 12 chunks using `searchNotebook`.
2. Call `generateObject` (AI SDK) with a Zod schema matching `QuizArtifact`. This enforces JSON shape without parsing freeform text.
3. Model: `env.SUMMARY_MODEL` by default; `env.QUIZ_MODEL` env var overrides if present.
4. System prompt instructs the model to produce exactly 8 multiple-choice questions grounded in the retrieved source chunks, with plausible distractors and concise source-backed explanations.
5. Store the result as `jobs/${jobId}/quiz.json` in R2 with `content-type: application/json`.
6. Mark the job done via existing `markJobDone` helper.

Error handling follows the existing `markJobFailed` pattern.

## Frontend

### Files affected

- `src/lib/types.ts` — add `"quiz"` to `JobKind`
- `src/index.ts` — add `POST /api/jobs/quiz` route
- `src/workflows/notebook-workflow.ts` — add `runQuiz`, wire into dispatch
- `src/client/App.tsx` — trigger button, quiz job row action, overlay component, quiz state
- `src/client/styles.css` — overlay and quiz UI styles

### Header trigger

A "Take a quiz" ghost (`btn-ghost btn-sm`) button added to `.header-actions`, left of "Add file". Disabled when `indexedCount === 0` (nothing indexed yet). On click: calls `POST /api/jobs/quiz`, reloads workspace via existing `runAction` pattern.

### Outputs panel: quiz job row

`JobRow` component gains an `onStart` callback used only when `job.kind === "quiz"` and `job.status === "done"`. The "Preview" button is replaced by a "Start" button for quiz jobs. Clicking fetches the artifact JSON via `getJobOutput`, parses it, and opens the overlay by setting `quizState`.

### Full-screen quiz overlay

Rendered as a fixed full-viewport `<div>` (z-index above everything) when `quizState !== null`.

#### Quiz state shape (in App.tsx)

```ts
interface QuizState {
  questions: QuizArtifact["questions"];
  currentIndex: number;       // 0–7
  selectedIndex: number | null; // null = not yet answered
  showFeedback: boolean;
  score: number;              // running correct count
}
```

#### Interaction flow

1. **Question screen**: question text + 4 option buttons. Selecting an option immediately:
   - Sets `selectedIndex`
   - Sets `showFeedback = true`
   - Increments `score` if correct
   - Applies correct/incorrect styling to all 4 options (green tint on correct, red tint on chosen-wrong)
   - Reveals `explanation` text
   - Shows "Next →" button (or "See results" on question 8)

2. **Advancing**: "Next" increments `currentIndex`, clears `selectedIndex` and `showFeedback`.

3. **Results screen** (after question 8 is answered and "See results" clicked):
   - Score: `X / 8`
   - Summary line: ≥7 "Excellent", ≥5 "Good", <5 "Keep studying"
   - "Close" button clears `quizState` (returns to workspace)

No partial-credit logic. Each question is correct or wrong.

#### Overlay layout

```
┌─────────────────────────────────────────┐
│  CloudNotebook Quiz        Question 3/8  │  ← slim header
├─────────────────────────────────────────┤
│                                         │
│  Question text (large, centered)        │
│                                         │
│  ┌─ Option A ──────────────────────┐   │
│  ├─ Option B ──────────────────────┤   │
│  ├─ Option C ──────────────────────┤   │
│  └─ Option D ──────────────────────┘   │
│                                         │
│  [explanation after answer selected]    │
│                            [Next →]     │
└─────────────────────────────────────────┘
```

Options are full-width buttons, one per row. After answering, correct option gets success tint, wrong-chosen option gets danger tint, others stay neutral.

### Styles

New CSS classes scoped to quiz overlay:
- `.quiz-overlay` — fixed inset-0, z-index above `.app-header`, background `var(--bg)`
- `.quiz-header` — slim bar, question progress right-aligned
- `.quiz-body` — centered column, max-width 44rem, padding
- `.quiz-question` — large question text
- `.quiz-options` — flex column, gap
- `.quiz-option` — full-width button, border, rounded; modifier classes `.quiz-option-correct`, `.quiz-option-wrong`, `.quiz-option-neutral` applied after answer
- `.quiz-explanation` — muted text block below options, shown after answer
- `.quiz-footer` — right-aligned next/results button
- `.quiz-results` — results screen: score, summary, close button

All colors use existing OKLCH tokens. Correct: `--success` / `--success-soft`. Wrong: `--danger` / `--danger-soft`. Neutral (non-chosen after answer): unchanged.

## Out of scope

- Quiz score history or result persistence (the score exists only during the active overlay session)
- Saving quiz results / score history
- Custom question count (always 8)
- Open-ended question format
- Difficulty settings
- Multi-notebook quizzes

## Success criteria

- "Take a quiz" button disabled until sources are indexed
- Quiz job appears in Outputs panel, progresses through queued → running → done
- "Start" opens full-screen overlay with 8 questions
- Selecting an option locks it, shows feedback and explanation
- Results screen shows correct score out of 8, close returns to workspace
- `tsc --noEmit` passes
- Dark mode and `prefers-reduced-motion` respected
