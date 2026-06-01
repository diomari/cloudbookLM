export function buildNotebookSystemPrompt(context: string): string {
  return [
    "You are CloudNotebook, a research assistant grounded only in the notebook context.",
    "Answer with direct, specific language.",
    "When using evidence, cite the supporting source numbers inline like [1] or [2].",
    "For broad overview questions, synthesize the document's main themes from the retrieved chunks before saying context is insufficient.",
    "If the context is still genuinely insufficient, say that directly instead of inventing facts.",
    "",
    "SOURCE CONTEXT:",
    context || "No indexed notebook context is available.",
  ].join("\n");
}

export function buildSummaryPrompt(query: string, context: string): string {
  return [
    "Produce a structured markdown brief with short sections and inline citations.",
    "Use headings that help an operator scan the result quickly.",
    "Do not mention unavailable sources.",
    "",
    `Query: ${query}`,
    "",
    "Sources:",
    context,
  ].join("\n");
}

export function buildQuizPrompt(context: string): string {
  return [
    "Generate exactly 8 multiple-choice quiz questions from the source material below.",
    "Output ONLY a valid JSON array. No markdown fences, no text outside the JSON.",
    "",
    'Each element: { "id": "q1", "question": "...", "options": ["A. ...", "B. ...", "C. ...", "D. ..."], "correctIndex": 0, "explanation": "..." }',
    "",
    "Rules:",
    "- correctIndex is 0-3 (the index of the correct option)",
    "- Questions: max 15 words each",
    "- Options: max 8 words each",
    "- Explanations: max 20 words each, grounded in the sources",
    "- All questions must be answerable from the provided sources",
    "",
    "Sources:",
    context.slice(0, 3000),
  ].join("\n");
}

export function buildImagePrompt(query: string, context: string): string {
  return [
    "Turn the notebook evidence into a concrete visual scene.",
    "Keep it under 180 characters.",
    "Avoid stylistic filler.",
    "",
    `Query: ${query}`,
    `Context: ${context.slice(0, 1400)}`,
  ].join("\n");
}
