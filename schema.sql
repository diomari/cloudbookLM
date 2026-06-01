CREATE TABLE IF NOT EXISTS notebooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  search_instance_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('file', 'url')),
  display_name TEXT NOT NULL,
  source_uri TEXT NOT NULL,
  ai_search_item_id TEXT,
  archive_r2_key TEXT,
  mime_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'indexed', 'failed')) DEFAULT 'pending',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  indexed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_sources_notebook_id ON sources(notebook_id);

CREATE TABLE IF NOT EXISTS jobs (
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

CREATE INDEX IF NOT EXISTS idx_jobs_notebook_id ON jobs(notebook_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
