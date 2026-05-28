import type { JobKind, JobRecord, Notebook, SourceKind, SourceRecord } from "./types";

function must<T>(value: T | null, message: string): T {
  if (value === null) {
    throw new Error(message);
  }
  return value;
}

export async function getNotebook(db: D1Database, notebookId: string): Promise<Notebook | null> {
  return db
    .prepare(
      "SELECT id, name, search_instance_id, created_at FROM notebooks WHERE id = ?",
    )
    .bind(notebookId)
    .first<Notebook>();
}

export async function insertNotebook(
  db: D1Database,
  notebook: Notebook,
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO notebooks (id, name, search_instance_id, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(notebook.id, notebook.name, notebook.search_instance_id, notebook.created_at)
    .run();
}

export async function listSources(
  db: D1Database,
  notebookId: string,
): Promise<SourceRecord[]> {
  const result = await db
    .prepare(
      `SELECT id, notebook_id, kind, display_name, source_uri, ai_search_item_id, archive_r2_key,
              mime_type, status, error_message, created_at, indexed_at
       FROM sources
       WHERE notebook_id = ?
       ORDER BY created_at DESC`,
    )
    .bind(notebookId)
    .all<SourceRecord>();
  return result.results;
}

export async function getSource(
  db: D1Database,
  sourceId: string,
): Promise<SourceRecord | null> {
  return db
    .prepare(
      `SELECT id, notebook_id, kind, display_name, source_uri, ai_search_item_id, archive_r2_key,
              mime_type, status, error_message, created_at, indexed_at
       FROM sources WHERE id = ?`,
    )
    .bind(sourceId)
    .first<SourceRecord>();
}

export async function insertSource(
  db: D1Database,
  source: {
    id: string;
    notebookId: string;
    kind: SourceKind;
    displayName: string;
    sourceUri: string;
    archiveR2Key: string | null;
    mimeType: string;
    createdAt: number;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sources
       (id, notebook_id, kind, display_name, source_uri, archive_r2_key, mime_type, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .bind(
      source.id,
      source.notebookId,
      source.kind,
      source.displayName,
      source.sourceUri,
      source.archiveR2Key,
      source.mimeType,
      source.createdAt,
    )
    .run();
}

export async function markSourceIndexed(
  db: D1Database,
  sourceId: string,
  aiSearchItemId: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE sources SET ai_search_item_id = ?, status = 'indexed', indexed_at = ?, error_message = NULL WHERE id = ?",
    )
    .bind(aiSearchItemId, Date.now(), sourceId)
    .run();
}

export async function markSourceFailed(
  db: D1Database,
  sourceId: string,
  errorMessage: string,
): Promise<void> {
  await db
    .prepare("UPDATE sources SET status = 'failed', error_message = ? WHERE id = ?")
    .bind(errorMessage, sourceId)
    .run();
}

export async function deleteSource(db: D1Database, sourceId: string): Promise<void> {
  await db.prepare("DELETE FROM sources WHERE id = ?").bind(sourceId).run();
}

export async function insertJob(
  db: D1Database,
  job: {
    id: string;
    notebookId: string;
    kind: JobKind;
    query: string;
    createdAt: number;
  },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO jobs (id, notebook_id, kind, query, status, created_at) VALUES (?, ?, ?, ?, 'queued', ?)",
    )
    .bind(job.id, job.notebookId, job.kind, job.query, job.createdAt)
    .run();
}

export async function getJob(db: D1Database, jobId: string): Promise<JobRecord | null> {
  return db
    .prepare(
      `SELECT id, notebook_id, kind, query, status, artifact_key, artifact_content_type,
              error_message, created_at, finished_at
       FROM jobs
       WHERE id = ?`,
    )
    .bind(jobId)
    .first<JobRecord>();
}

export async function listJobs(
  db: D1Database,
  notebookId: string,
): Promise<JobRecord[]> {
  const result = await db
    .prepare(
      `SELECT id, notebook_id, kind, query, status, artifact_key, artifact_content_type,
              error_message, created_at, finished_at
       FROM jobs
       WHERE notebook_id = ?
       ORDER BY created_at DESC`,
    )
    .bind(notebookId)
    .all<JobRecord>();
  return result.results;
}

export async function markJobRunning(db: D1Database, jobId: string): Promise<void> {
  await db.prepare("UPDATE jobs SET status = 'running' WHERE id = ?").bind(jobId).run();
}

export async function markJobDone(
  db: D1Database,
  jobId: string,
  artifactKey: string,
  artifactContentType: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE jobs SET status = 'done', artifact_key = ?, artifact_content_type = ?, finished_at = ?, error_message = NULL WHERE id = ?",
    )
    .bind(artifactKey, artifactContentType, Date.now(), jobId)
    .run();
}

export async function markJobFailed(
  db: D1Database,
  jobId: string,
  errorMessage: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE jobs SET status = 'failed', error_message = ?, finished_at = ? WHERE id = ?",
    )
    .bind(errorMessage, Date.now(), jobId)
    .run();
}

export async function requireNotebook(db: D1Database, notebookId: string): Promise<Notebook> {
  return must(await getNotebook(db, notebookId), `Notebook ${notebookId} not found`);
}

export async function requireJob(db: D1Database, jobId: string): Promise<JobRecord> {
  return must(await getJob(db, jobId), `Job ${jobId} not found`);
}

export async function requireSource(db: D1Database, sourceId: string): Promise<SourceRecord> {
  return must(await getSource(db, sourceId), `Source ${sourceId} not found`);
}
