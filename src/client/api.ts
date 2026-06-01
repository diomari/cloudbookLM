import type {
  ChatCitation,
  CreateJobRequest,
  CreateUrlSourceRequest,
  JobRecord,
  Notebook,
  SourceRecord,
} from "../lib/types";

async function request<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || `Request failed with status ${response.status}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

export interface NotebookPayload {
  notebook: Notebook;
  jobs: JobRecord[];
  sources: SourceRecord[];
}

export interface JobPayload {
  job: JobRecord;
  preview: {
    query: string;
    citations: ChatCitation[];
    promptContext: string;
  } | null;
}

export async function createNotebook(name: string): Promise<{ id: string; name: string }> {
  return request("/api/notebooks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export async function getNotebook(notebookId: string): Promise<NotebookPayload> {
  return request(`/api/notebooks/${notebookId}`);
}

export async function uploadFileSource(notebookId: string, file: File) {
  const form = new FormData();
  form.set("notebookId", notebookId);
  form.set("file", file);
  return request("/api/sources/file", {
    method: "POST",
    body: form,
  });
}

export async function createUrlSource(input: CreateUrlSourceRequest) {
  return request("/api/sources/url", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function deleteSource(sourceId: string) {
  return request(`/api/sources/${sourceId}`, { method: "DELETE" });
}

export async function createQuizJob(notebookId: string) {
  return request<{ id: string; status: string }>("/api/jobs/quiz", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notebookId }),
  });
}

export async function createJob(kind: "summary" | "image", input: CreateJobRequest) {
  return request<{ id: string; status: string }>(`/api/jobs/${kind}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function getJob(jobId: string): Promise<JobPayload> {
  return request(`/api/jobs/${jobId}`);
}

export async function getJobOutput(jobId: string): Promise<Response> {
  const response = await fetch(`/api/jobs/${jobId}/output`);
  if (!response.ok) {
    throw new Error(`Could not fetch job output (${response.status})`);
  }
  return response;
}
