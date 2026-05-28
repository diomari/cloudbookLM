# CloudNotebook Dashboard Redesign

Date: 2026-05-29
Register: product
Goal: Simplify the dashboard to its main functionality (sources, grounded chat, outputs), remove sidebar furniture, and make every element consistent.

## Problem

The current dashboard spends most of its real estate on chrome that does not serve the core task:

- A left sidebar holding a gradient brand tile, a three-line description, a session/latest-output meta-list, a 4-card metric grid, and a "Workspace health" note.
- A topbar that repeats the notebook name and description already shown in the sidebar.
- Two "action toolbar" cards, one of which ("Stay oriented") is pure orientation copy.
- A right rail of three stacked `Panel` cards (Sources, Outputs, Output preview), each with title + description, where list rows are themselves bordered cards (nested cards).

Net effect: the notebook name appears three times, descriptions restate the obvious, and the chat (the primary task) competes with decorative metric cards for attention.

## Target structure

Single main area, no sidebar. Chat-primary split.

```
┌─────────────────────────────────────────────────┐
│  CloudNotebook          [Add file] [Clear chat]  │  ← 48px header, bottom border
├──────────────[inline notice strip when active]───┤
├───────────────────────────┬─────────────────────┤
│                           │  Sources        (n)  │
│    Chat thread            │  [url input] [Add]   │
│    (scrolls)              │  · source row        │
│                           │  · source row        │
│                           │  ──────────────      │
│                           │  Outputs        (n)  │
│    [composer, pinned]     │  [prompt textarea]   │
│                           │  [Summary] [Image]   │
│                           │  · job row           │
│                           │    └ inline preview  │
└───────────────────────────┴─────────────────────┘
       ~1fr (chat)              22rem (panel)
```

### Layout
- Root grid: two rows (48px header, then `1fr` content filling viewport height).
- Content area: two columns, `minmax(0, 1fr)` chat | `22rem` panel.
- Header fixed; chat column and panel scroll independently. No whole-page scroll.
- `1600px` max-width cap removed; layout fills the viewport.
- Below 900px: panel stacks under chat. Touch targets >= 44px.

### Header (48px)
- Left: "CloudNotebook" plain wordmark, 1rem / weight 600, `--text`. No gradient tile, no tagline.
- Right: "Add file" (secondary, sm) + "Clear chat" (ghost, sm). When background jobs run, a small muted "Indexing…" / "Working…" text label appears left of the buttons.
- Removed: brand block, active-notebook meta-list, metric grid, workspace-health note.
- Error/busy notices render as a thin full-width inline strip directly below the header, so they do not push layout around.

### Chat column (primary)
- No card wrapper, no title, no description. The chat is the column.
- Thread fills and scrolls independently. Two-role treatment kept (user tinted `accent-soft`, assistant subtle accent border). Padding tightened so more conversation fits. Citations stay as compact cards under assistant messages.
- Empty state: centered quiet block via existing `EmptyState`, guiding to add a source or ask a question.
- Composer pinned to column bottom (does not scroll with thread). Single input + Send. Label dropped; placeholder carries it. Send disabled until an indexed source exists, with a small hint explaining why.
- Auto-scroll-to-bottom on new messages (from prior polish) preserved.

### Right panel (Sources + Outputs stacked)
- One bordered column, `22rem`, scrolls independently. Two sections divided by a single hairline. The panel is the only card; contents are flat rows (no nested cards).

Sources section:
- Heading row: "Sources" + count badge.
- Compact URL intake under heading: one input + "Add" button, same input vocabulary as composer.
- Flat source rows: name + kind, URI as muted secondary text, status badge, Remove action. Hairline separators, no per-row border/shadow/hover-lift.
- Empty state when none.

Outputs section:
- Heading row: "Outputs" + count badge.
- Prompt textarea + "Summary" / "Image" buttons.
- Flat job rows: kind + timestamp, query text, status badge, Preview button on completed jobs.
- Inline preview: Preview expands the artifact inside that job's row (markdown in `<pre>` or image inline); second click collapses. The standalone "Output preview" panel is removed.

### Consistency rules (applied across the whole surface)
- One badge style, one row style, one button vocabulary, one input style.
- Identical section-heading treatment in both panel sections.
- Composer input and Sources URL input share identical height, radius, focus ring (via existing tokens).
- No new one-off styles; all states (hover, focus, active, disabled, loading, error) use existing tokens.

## What is removed
- Sidebar (brand block, meta-list, metric grid, health note).
- Topbar with repeated notebook name + description.
- Both action-toolbar cards.
- Standalone "Output preview" panel.
- `MetricCard` component (no longer used anywhere).
- Redundant panel titles/descriptions.

## What is preserved
- OKLCH token system, dark mode, `prefers-reduced-motion`.
- `Button`, `StatusBadge`, `EmptyState` components (and `Panel` if still useful for the right column; otherwise inlined).
- All data flow / API calls in `App.tsx` (createNotebook, getNotebook, createUrlSource, uploadFileSource, deleteSource, createJob, getJobOutput, agent chat). This is a presentation-layer redesign; no API or agent behavior changes.
- Loading skeleton, updated to mirror the new header + split layout.

## Files affected
- `src/client/App.tsx` — restructure render tree; remove sidebar/topbar/toolbar markup; move URL form into panel; add inline preview state per job; update `LoadingShell`.
- `src/client/styles.css` — replace sidebar/topbar/toolbar/metric styles with header + split-column styles; flatten panel rows; adjust responsive breakpoints (900px).
- `src/client/ui.tsx` — remove `MetricCard`; keep/adjust `Panel`, `Button`, `StatusBadge`, `EmptyState`.

## Out of scope
- No backend, API, agent, or workflow changes.
- No new features (multi-notebook, auth, etc.).
- No new dependencies.

## Success criteria
- No sidebar; chat is the dominant surface.
- Sources and Outputs both visible in one right panel, no nested cards.
- Output preview expands inline within its job row.
- Notebook name / descriptions no longer repeated as chrome.
- Consistent badge / row / button / input vocabulary throughout.
- Dark mode, reduced-motion, keyboard focus, and >=44px touch targets all intact.
- `tsc --noEmit` passes.
