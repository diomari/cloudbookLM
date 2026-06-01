-- Add 'quiz' to the jobs.kind CHECK constraint.
-- SQLite does not support ALTER TABLE ... DROP CONSTRAINT, so we recreate the table.

CREATE TABLE jobs_new (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'image', 'quiz')),
  query TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')) DEFAULT 'queued',
  artifact_key TEXT,
  artifact_content_type TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);

INSERT INTO jobs_new SELECT * FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX IF NOT EXISTS idx_jobs_notebook_id ON jobs(notebook_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
