export type SourceKind = "file" | "url";
export type SourceStatus = "pending" | "indexed" | "failed";
export type JobKind = "summary" | "image" | "quiz";

export interface QuizQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
}

export interface QuizArtifact {
  questions: QuizQuestion[];
}
export type JobStatus = "queued" | "running" | "done" | "failed";

export interface Notebook {
  id: string;
  name: string;
  search_instance_id: string;
  created_at: number;
}

export interface SourceRecord {
  id: string;
  notebook_id: string;
  kind: SourceKind;
  display_name: string;
  source_uri: string;
  ai_search_item_id: string | null;
  archive_r2_key: string | null;
  mime_type: string;
  status: SourceStatus;
  error_message: string | null;
  created_at: number;
  indexed_at: number | null;
}

export interface JobRecord {
  id: string;
  notebook_id: string;
  kind: JobKind;
  query: string;
  status: JobStatus;
  artifact_key: string | null;
  artifact_content_type: string | null;
  error_message: string | null;
  created_at: number;
  finished_at: number | null;
}

export interface ArtifactRef {
  key: string;
  contentType: string;
}

export interface ChatCitation {
  id: string;
  sourceId: string | null;
  sourceName: string;
  snippet: string;
  score: number;
}

export interface CreateNotebookRequest {
  name: string;
}

export interface CreateUrlSourceRequest {
  notebookId: string;
  url: string;
}

export interface CreateJobRequest {
  notebookId: string;
  query: string;
}

export interface NotebookWorkflowParams {
  jobId: string;
}

export interface SearchContextResult {
  query: string;
  citations: ChatCitation[];
  promptContext: string;
}

export interface NotebookChatState {
  notebookId: string | null;
  citationsByMessageId: Record<string, ChatCitation[]>;
  lastError: string | null;
}

export interface StoredMemorySnapshot {
  notebookId: string | null;
  userFacts: string[];
}
