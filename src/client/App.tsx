import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { startTransition, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  createJob,
  createNotebook,
  createQuizJob,
  createUrlSource,
  deleteSource,
  getJobOutput,
  getNotebook,
  type NotebookPayload,
  uploadFileSource,
} from "./api";
import { Button, EmptyState, StatusBadge, buttonClassName } from "./ui";
import type {
  ChatCitation,
  JobRecord,
  NotebookChatState,
  QuizArtifact,
  SourceRecord,
} from "../lib/types";

const NOTEBOOK_KEY = "cloudnotebook:notebookId";
const SESSION_KEY = "cloudnotebook:sessionId";

function getPersistentId(storageKey: string) {
  const existing = window.localStorage.getItem(storageKey);
  if (existing) {
    return existing;
  }
  const next = crypto.randomUUID();
  window.localStorage.setItem(storageKey, next);
  return next;
}

function renderText(parts: Array<{ type: string; text?: string }>) {
  return parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

function formatRole(role: string) {
  return role === "assistant" ? "Notebook" : "You";
}

function formatJobKind(kind: JobRecord["kind"]) {
  if (kind === "summary") return "Summary";
  if (kind === "image") return "Image";
  return "Quiz";
}

interface QuizState {
  questions: QuizArtifact["questions"];
  currentIndex: number;
  selectedIndex: number | null;
  showFeedback: boolean;
  score: number;
  phase: "question" | "results";
}

function getResultSummary(score: number, total: number): string {
  if (score >= total - 1) return "Excellent grasp of the material.";
  if (score >= Math.ceil(total * 0.6)) return "Good understanding. Review the missed questions.";
  return "Keep studying. Re-read your sources and try again.";
}

function QuizOverlay({
  state,
  onSelect,
  onNext,
  onClose,
}: {
  state: QuizState;
  onSelect: (index: number) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const question = state.questions[state.currentIndex];
  const isLast = state.currentIndex === state.questions.length - 1;

  if (state.phase === "results") {
    return (
      <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Quiz results">
        <header className="quiz-header">
          <span className="quiz-wordmark">CloudNotebook Quiz</span>
        </header>
        <div className="quiz-body">
          <div className="quiz-results">
            <strong className="quiz-score">{state.score} / {state.questions.length}</strong>
            <p className="quiz-summary">{getResultSummary(state.score, state.questions.length)}</p>
            <Button variant="primary" size="md" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Quiz">
      <header className="quiz-header">
        <span className="quiz-wordmark">CloudNotebook Quiz</span>
        <span className="quiz-progress">
          Question {state.currentIndex + 1} / {state.questions.length}
        </span>
      </header>
      <div className="quiz-body">
        <p className="quiz-question">{question.question}</p>
        <div className="quiz-options">
          {question.options.map((option, i) => {
            let modifier = "";
            if (state.showFeedback) {
              if (i === question.correctIndex) modifier = " quiz-option-correct";
              else if (i === state.selectedIndex) modifier = " quiz-option-wrong";
              else modifier = " quiz-option-neutral";
            } else if (i === state.selectedIndex) {
              modifier = " quiz-option-selected";
            }
            return (
              <button
                key={i}
                className={`quiz-option${modifier}`}
                onClick={() => !state.showFeedback && onSelect(i)}
                aria-pressed={state.selectedIndex === i}
              >
                {option}
              </button>
            );
          })}
        </div>
        {state.showFeedback ? (
          <div className="quiz-explanation">
            <strong>
              {state.selectedIndex === question.correctIndex ? "Correct." : "Incorrect."}
            </strong>{" "}
            {question.explanation}
          </div>
        ) : null}
        {state.showFeedback ? (
          <div className="quiz-footer">
            <Button variant="primary" size="md" onClick={onNext}>
              {isLast ? "See results" : "Next"}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function formatSourceKind(kind: SourceRecord["kind"]) {
  return kind === "file" ? "File" : "URL";
}

async function readJobPreview(job: JobRecord): Promise<string | null> {
  if (job.status !== "done") {
    return null;
  }
  if (job.artifact_content_type?.startsWith("image/")) {
    return null;
  }
  const response = await getJobOutput(job.id);
  return response.text();
}

type JobPreview = {
  id: string;
  content: string | null;
  imageUrl: string | null;
};

function LoadingShell() {
  return (
    <main className="app app-loading">
      <header className="app-header">
        <div className="skeleton-block skeleton-wordmark" />
        <div className="skeleton-block skeleton-header-actions" />
      </header>
      <div className="app-content">
        <section className="chat-column">
          <div className="skeleton-block skeleton-thread" />
          <div className="skeleton-block skeleton-composer" />
        </section>
        <aside className="side-panel">
          <div className="skeleton-block skeleton-section" />
          <div className="skeleton-block skeleton-section" />
        </aside>
      </div>
    </main>
  );
}

function ChatMessage({
  role,
  text,
  citations,
}: {
  role: string;
  text: string;
  citations: ChatCitation[];
}) {
  const isAssistant = role === "assistant";
  return (
    <article className={`chat-message chat-message-${role}`}>
      <span className="message-role">{formatRole(role)}</span>
      {isAssistant ? (
        <div className="chat-message-text markdown">
          {text ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
          ) : (
            "..."
          )}
        </div>
      ) : (
        <p className="chat-message-text">{text || "..."}</p>
      )}
      {citations.length ? (
        <div className="citation-list">
          {citations.map((citation) => (
            <div key={citation.id} className="citation-card">
              <strong>{citation.sourceName}</strong>
              <p>{citation.snippet}</p>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function SourceRow({
  source,
  onDelete,
}: {
  source: SourceRecord;
  onDelete: (sourceId: string) => void;
}) {
  return (
    <article className="row">
      <div className="row-copy">
        <div className="row-title">
          <strong>{source.display_name}</strong>
          <span className="inline-meta">{formatSourceKind(source.kind)}</span>
        </div>
        <p className="row-detail">{source.source_uri}</p>
      </div>
      <div className="row-actions">
        <StatusBadge status={source.status} />
        <Button variant="destructive" size="sm" onClick={() => onDelete(source.id)}>
          Remove
        </Button>
      </div>
    </article>
  );
}

function JobRow({
  job,
  preview,
  isExpanded,
  onToggle,
  onStart,
}: {
  job: JobRecord;
  preview: JobPreview | null;
  isExpanded: boolean;
  onToggle: (job: JobRecord) => void;
  onStart: (job: JobRecord) => void;
}) {
  return (
    <article className={`row ${isExpanded ? "row-expanded" : ""}`}>
      <div className="row-main">
        <div className="row-copy">
          <div className="row-title">
            <strong>{formatJobKind(job.kind)}</strong>
            <span className="inline-meta">{new Date(job.created_at).toLocaleString()}</span>
          </div>
          <p className="row-detail">{job.query}</p>
        </div>
        <div className="row-actions">
          <StatusBadge status={job.status} />
          {job.status === "done" && job.kind !== "quiz" ? (
            <Button variant="secondary" size="sm" onClick={() => onToggle(job)}>
              {isExpanded ? "Hide" : "Preview"}
            </Button>
          ) : null}
          {job.status === "done" && job.kind === "quiz" ? (
            <Button variant="primary" size="sm" onClick={() => onStart(job)}>
              Start
            </Button>
          ) : null}
        </div>
      </div>
      {isExpanded && preview ? (
        <div className="row-preview">
          {preview.content ? <pre>{preview.content}</pre> : null}
          {!preview.content && preview.imageUrl ? (
            <img src={preview.imageUrl} alt={`${formatJobKind(job.kind)} output`} />
          ) : null}
          {!preview.content && !preview.imageUrl ? (
            <p className="row-detail">Nothing to preview.</p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function App() {
  const [sessionId] = useState(() => getPersistentId(SESSION_KEY));
  const [notebookId, setNotebookId] = useState<string | null>(
    () => window.localStorage.getItem(NOTEBOOK_KEY),
  );
  const [workspace, setWorkspace] = useState<NotebookPayload | null>(null);
  const [agentState, setAgentState] = useState<NotebookChatState>({
    notebookId: null,
    citationsByMessageId: {},
    lastError: null,
  });
  const [loading, setLoading] = useState(true);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [outputPrompt, setOutputPrompt] = useState("");
  const [jobPreview, setJobPreview] = useState<JobPreview | null>(null);
  const [quizState, setQuizState] = useState<QuizState | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const agent = useAgent<any, NotebookChatState>({
    agent: "NotebookChatAgent",
    name: sessionId,
    onStateUpdate: (state) => setAgentState(state as NotebookChatState),
  });

  const { messages, sendMessage, status, clearHistory } = useAgentChat({
    agent,
  });

  async function reloadWorkspace(activeNotebookId: string) {
    const payload = await getNotebook(activeNotebookId);
    startTransition(() => {
      setWorkspace(payload);
    });
  }

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setLoading(true);
      setError(null);
      try {
        let activeNotebookId = notebookId;
        if (!activeNotebookId) {
          const created = await createNotebook("Primary Notebook");
          activeNotebookId = created.id;
          window.localStorage.setItem(NOTEBOOK_KEY, activeNotebookId);
          setNotebookId(activeNotebookId);
        }

        agent.setState({
          notebookId: activeNotebookId,
          citationsByMessageId: {},
          lastError: null,
        });
        if (!cancelled) {
          setAgentState((current) => ({
            ...current,
            notebookId: activeNotebookId,
          }));
        }
        await reloadWorkspace(activeNotebookId);
      } catch (nextError) {
        if (!cancelled) {
          setError(nextError instanceof Error ? nextError.message : "Could not bootstrap notebook");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!workspace) {
      return;
    }
    const hasActiveJob = workspace.jobs.some(
      (job) => job.status === "queued" || job.status === "running",
    );
    if (!hasActiveJob) {
      return;
    }

    const interval = window.setInterval(() => {
      if (notebookId) {
        void reloadWorkspace(notebookId).catch(() => undefined);
      }
    }, 3500);

    return () => window.clearInterval(interval);
  }, [workspace, notebookId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function runAction(label: string, work: () => Promise<void>) {
    setBusyLabel(label);
    setError(null);
    try {
      await work();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : `${label} failed`);
    } finally {
      setBusyLabel(null);
    }
  }

  async function handleFileUpload(files: FileList | null) {
    if (!files?.length || !notebookId) {
      return;
    }
    await runAction("Uploading source", async () => {
      await uploadFileSource(notebookId, files[0]);
      await reloadWorkspace(notebookId);
    });
  }

  async function handleUrlSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!notebookId || !urlInput.trim()) {
      return;
    }
    await runAction("Indexing URL", async () => {
      await createUrlSource({ notebookId, url: urlInput.trim() });
      setUrlInput("");
      await reloadWorkspace(notebookId);
    });
  }

  async function handleDeleteSource(sourceId: string) {
    if (!notebookId) {
      return;
    }
    await runAction("Deleting source", async () => {
      await deleteSource(sourceId);
      await reloadWorkspace(notebookId);
    });
  }

  async function handleSendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("chat-input") as HTMLInputElement | null;
    const text = input?.value.trim();
    if (!text || !notebookId) {
      return;
    }
    agent.setState({
      notebookId,
      citationsByMessageId: agentState.citationsByMessageId,
      lastError: null,
    });
    sendMessage({ text });
    form.reset();
  }

  async function handleCreateJob(kind: "summary" | "image") {
    if (!notebookId || !outputPrompt.trim()) {
      return;
    }
    await runAction(`Creating ${kind} job`, async () => {
      await createJob(kind, { notebookId, query: outputPrompt.trim() });
      setOutputPrompt("");
      await reloadWorkspace(notebookId);
    });
  }

  async function handleToggleJob(job: JobRecord) {
    if (jobPreview?.id === job.id) {
      setJobPreview(null);
      return;
    }
    await runAction("Loading artifact", async () => {
      const content = await readJobPreview(job);
      setJobPreview({
        id: job.id,
        content,
        imageUrl: job.artifact_content_type?.startsWith("image/")
          ? `/api/jobs/${job.id}/output`
          : null,
      });
    });
  }

  async function handleStartQuiz(job: JobRecord) {
    await runAction("Loading quiz", async () => {
      const response = await getJobOutput(job.id);
      const artifact = (await response.json()) as QuizArtifact;
      setQuizState({
        questions: artifact.questions,
        currentIndex: 0,
        selectedIndex: null,
        showFeedback: false,
        score: 0,
        phase: "question",
      });
    });
  }

  function handleQuizSelect(selectedIndex: number) {
    setQuizState((current) => {
      if (!current || current.showFeedback) return current;
      const question = current.questions[current.currentIndex];
      const isCorrect = selectedIndex === question.correctIndex;
      return {
        ...current,
        selectedIndex,
        showFeedback: true,
        score: isCorrect ? current.score + 1 : current.score,
      };
    });
  }

  function handleQuizNext() {
    setQuizState((current) => {
      if (!current) return current;
      const isLast = current.currentIndex === current.questions.length - 1;
      if (isLast) {
        return { ...current, phase: "results" };
      }
      return {
        ...current,
        currentIndex: current.currentIndex + 1,
        selectedIndex: null,
        showFeedback: false,
      };
    });
  }

  const indexedCount = workspace?.sources.filter((source) => source.status === "indexed").length ?? 0;
  const totalSources = workspace?.sources.length ?? 0;
  const totalJobs = workspace?.jobs.length ?? 0;
  const activeJobCount =
    workspace?.jobs.filter((job) => job.status === "queued" || job.status === "running").length ?? 0;

  const chatMessages = messages.map((message) => ({
    id: message.id,
    role: message.role,
    text: renderText(message.parts as Array<{ type: string; text?: string }>),
    citations: agentState.citationsByMessageId[message.id] ?? [],
  }));

  const chatDisabled = status === "submitted" || status === "streaming" || !indexedCount;

  if (loading) {
    return <LoadingShell />;
  }

  return (
    <main className="app">
      {quizState ? (
        <QuizOverlay
          state={quizState}
          onSelect={handleQuizSelect}
          onNext={handleQuizNext}
          onClose={() => setQuizState(null)}
        />
      ) : null}
      <header className="app-header">
        <h1 className="wordmark">CloudNotebook</h1>
        <div className="header-actions">
          {busyLabel ? (
            <span className="header-status" role="status">
              {busyLabel}...
            </span>
          ) : activeJobCount ? (
            <span className="header-status" role="status">
              Working...
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            disabled={!indexedCount}
            onClick={() =>
              void runAction("Creating quiz", async () => {
                if (!notebookId) return;
                await createQuizJob(notebookId);
                await reloadWorkspace(notebookId);
              })
            }
          >
            Take a quiz
          </Button>
          <label className={buttonClassName({ variant: "secondary", size: "sm" })}>
            Add file
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.html,.csv,.json,.xml"
              onChange={(event) => void handleFileUpload(event.target.files)}
            />
          </label>
          <Button variant="ghost" size="sm" onClick={() => clearHistory()}>
            Clear chat
          </Button>
        </div>
      </header>

      {error ? (
        <div className="notice-strip" role="alert">
          {error}
        </div>
      ) : null}

      <div className="app-content">
        <section className="chat-column">
          <div className="chat-thread">
            {chatMessages.length ? (
              chatMessages.map((message) => (
                <ChatMessage
                  key={message.id}
                  role={message.role}
                  text={message.text}
                  citations={message.citations}
                />
              ))
            ) : (
              <EmptyState
                title="No conversation yet"
                description={
                  indexedCount
                    ? "Ask a question to start a grounded notebook conversation."
                    : "Add a source in the panel, then ask a grounded question here."
                }
              />
            )}
            <div ref={chatEndRef} />
          </div>

          <form className="composer" onSubmit={(event) => void handleSendMessage(event)}>
            <input
              className="input"
              name="chat-input"
              placeholder={
                indexedCount ? "Ask about your notebook" : "Add an indexed source to start asking"
              }
            />
            <Button type="submit" variant="primary" size="md" disabled={chatDisabled}>
              {status === "streaming" ? "Thinking..." : "Send"}
            </Button>
          </form>
        </section>

        <aside className="side-panel">
          <section className="panel-section">
            <div className="section-head">
              <h2>Sources</h2>
              <span className="count">{totalSources}</span>
            </div>

            <form className="inline-form" onSubmit={(event) => void handleUrlSubmit(event)}>
              <input
                className="input"
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                placeholder="Add a public URL"
                aria-label="Add a public URL"
              />
              <Button type="submit" variant="primary" size="md" disabled={!urlInput.trim()}>
                Add
              </Button>
            </form>

            <div className="rows">
              {workspace?.sources.length ? (
                workspace.sources.map((source) => (
                  <SourceRow
                    key={source.id}
                    source={source}
                    onDelete={(sourceId) => void handleDeleteSource(sourceId)}
                  />
                ))
              ) : (
                <EmptyState
                  compact
                  title="No sources yet"
                  description="Add a file or a public URL to give the notebook context."
                />
              )}
            </div>
          </section>

          <section className="panel-section">
            <div className="section-head">
              <h2>Outputs</h2>
              <span className="count">{totalJobs}</span>
            </div>

            <textarea
              className="textarea"
              value={outputPrompt}
              onChange={(event) => setOutputPrompt(event.target.value)}
              placeholder="Summarize the main findings, or describe an image to generate."
              aria-label="Output prompt"
            />
            <div className="button-row">
              <Button
                variant="primary"
                size="md"
                onClick={() => void handleCreateJob("summary")}
                disabled={!outputPrompt.trim()}
              >
                Summary
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => void handleCreateJob("image")}
                disabled={!outputPrompt.trim()}
              >
                Image
              </Button>
            </div>

            <div className="rows">
              {workspace?.jobs.length ? (
                workspace.jobs.map((job) => (
                  <JobRow
                    key={job.id}
                    job={job}
                    preview={jobPreview}
                    isExpanded={jobPreview?.id === job.id}
                    onToggle={(currentJob) => void handleToggleJob(currentJob)}
                    onStart={(currentJob) => void handleStartQuiz(currentJob)}
                  />
                ))
              ) : (
                <EmptyState
                  compact
                  title="No outputs yet"
                  description="Write a prompt to create a summary or an image."
                />
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
