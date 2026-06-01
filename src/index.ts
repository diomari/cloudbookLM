import { routeAgentRequest } from "agents";
import { NotebookChatAgent } from "./agent/notebook-chat-agent";
import {
  deleteSource,
  getJob,
  getNotebook,
  insertJob,
  insertNotebook,
  insertSource,
  listJobs,
  listSources,
  markSourceFailed,
  markSourceIndexed,
  requireJob,
  requireNotebook,
  requireSource,
} from "./lib/db";
import { HttpError, getRequiredSearchParam, json, readJson, withErrorBoundary } from "./lib/http";
import { createNotebookSearchScopeRef, ensureSharedSearchInstance, deleteSearchItem, searchNotebook, uploadFileToSearch } from "./lib/search";
import { CreateJobRequest, CreateNotebookRequest, CreateUrlSourceRequest } from "./lib/types";
import { ensurePublicHttpUrl, fetchUrlAsText } from "./lib/normalize";
import { NotebookWorkflow } from "./workflows/notebook-workflow";

function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

async function handleCreateNotebook(request: Request, env: Env): Promise<Response> {
  const body = await readJson<CreateNotebookRequest>(request);
  const name = body.name?.trim() || "Research Notebook";
  const id = crypto.randomUUID();
  const searchInstanceId = await ensureSharedSearchInstance(env);
  await insertNotebook(env.DB, {
    id,
    name,
    search_instance_id: createNotebookSearchScopeRef(id),
    created_at: Date.now(),
  });
  log("notebook.created", { notebookId: id, searchInstanceId });
  return json({ id, name, searchInstanceId }, { status: 201 });
}

async function handleGetNotebook(notebookId: string, env: Env): Promise<Response> {
  const notebook = await getNotebook(env.DB, notebookId);
  if (!notebook) {
    throw new HttpError(404, "Notebook not found");
  }
  return json({
    notebook,
    jobs: await listJobs(env.DB, notebookId),
    sources: await listSources(env.DB, notebookId),
  });
}

async function handleListSources(url: URL, env: Env): Promise<Response> {
  const notebookId = getRequiredSearchParam(url, "notebookId");
  await requireNotebook(env.DB, notebookId);
  return json({ sources: await listSources(env.DB, notebookId) });
}

async function handleFileSource(request: Request, env: Env): Promise<Response> {
  const form = await request.formData();
  const notebookId = String(form.get("notebookId") ?? "");
  const file = form.get("file");

  if (!(file instanceof File) || !notebookId) {
    throw new HttpError(400, "notebookId and file are required");
  }
  await requireNotebook(env.DB, notebookId);

  const sourceId = crypto.randomUUID();
  const archiveKey = `sources/${notebookId}/${sourceId}/${file.name}`;

  await insertSource(env.DB, {
    id: sourceId,
    notebookId,
    kind: "file",
    displayName: file.name,
    sourceUri: file.name,
    archiveR2Key: archiveKey,
    mimeType: file.type || "application/octet-stream",
    createdAt: Date.now(),
  });

  try {
    const fileBuffer = await file.arrayBuffer();
    if (fileBuffer.byteLength > Number.parseInt(env.MAX_SOURCE_BYTES, 10)) {
      throw new HttpError(400, "Source exceeds 4 MB AI Search item limit");
    }

    await env.R2_BUCKET.put(archiveKey, fileBuffer, {
      httpMetadata: { contentType: file.type || "application/octet-stream" },
    });

    const item = await uploadFileToSearch(env, notebookId, file.name, fileBuffer, {
      sourceId,
      notebookId,
      sourceKind: "file",
      filename: file.name,
      mimeType: file.type || "application/octet-stream",
    });
    await markSourceIndexed(env.DB, sourceId, item.id);
    log("source.indexed", { notebookId, sourceId, aiSearchItemId: item.id });
    return json({ sourceId, itemId: item.id, status: "indexed" }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    await markSourceFailed(env.DB, sourceId, message);
    throw error;
  }
}

async function handleUrlSource(request: Request, env: Env): Promise<Response> {
  const body = await readJson<CreateUrlSourceRequest>(request);
  const notebookId = body.notebookId;
  const url = ensurePublicHttpUrl(body.url);
  await requireNotebook(env.DB, notebookId);
  const sourceId = crypto.randomUUID();

  await insertSource(env.DB, {
    id: sourceId,
    notebookId,
    kind: "url",
    displayName: url.hostname,
    sourceUri: url.toString(),
    archiveR2Key: null,
    mimeType: "text/markdown",
    createdAt: Date.now(),
  });

  try {
    const fetched = await fetchUrlAsText(url);
    const synthesized = `# ${url.toString()}\n\n${fetched.text}`;
    if (new TextEncoder().encode(synthesized).byteLength > Number.parseInt(env.MAX_SOURCE_BYTES, 10)) {
      throw new HttpError(400, "Normalized URL content exceeds 4 MB AI Search item limit");
    }

    const item = await uploadFileToSearch(
      env,
      notebookId,
      `${url.hostname}-${sourceId}.md`,
      synthesized,
      {
        sourceId,
        notebookId,
        sourceKind: "url",
        filename: `${url.hostname}-${sourceId}.md`,
        originUrl: url.toString(),
        mimeType: fetched.mimeType,
      },
    );
    await markSourceIndexed(env.DB, sourceId, item.id);
    log("source.url_indexed", { notebookId, sourceId, aiSearchItemId: item.id, url: url.toString() });
    return json({ sourceId, itemId: item.id, status: "indexed" }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "URL ingest failed";
    await markSourceFailed(env.DB, sourceId, message);
    throw error;
  }
}

async function handleDeleteSource(sourceId: string, env: Env): Promise<Response> {
  const source = await requireSource(env.DB, sourceId);
  if (source.ai_search_item_id) {
    await deleteSearchItem(env, source.notebook_id, source.ai_search_item_id);
  }
  if (source.archive_r2_key) {
    await env.R2_BUCKET.delete(source.archive_r2_key);
  }
  await deleteSource(env.DB, sourceId);
  log("source.deleted", { sourceId, notebookId: source.notebook_id });
  return new Response(null, { status: 204 });
}

async function handleCreateQuizJob(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ notebookId: string }>(request);
  if (!body.notebookId) {
    throw new HttpError(400, "notebookId is required");
  }
  await requireNotebook(env.DB, body.notebookId);

  const jobId = crypto.randomUUID();
  const query = "Quiz: 8 questions from indexed sources";
  await insertJob(env.DB, {
    id: jobId,
    notebookId: body.notebookId,
    kind: "quiz",
    query,
    createdAt: Date.now(),
  });
  await env.NOTEBOOK_WORKFLOW.create({ id: jobId, params: { jobId } });
  log("job.queued", { jobId, notebookId: body.notebookId, kind: "quiz" });
  return json({ id: jobId, status: "queued" }, { status: 202 });
}

async function handleCreateJob(
  request: Request,
  env: Env,
  kind: "summary" | "image",
): Promise<Response> {
  const body = await readJson<CreateJobRequest>(request);
  if (!body.notebookId || !body.query?.trim()) {
    throw new HttpError(400, "notebookId and query are required");
  }
  await requireNotebook(env.DB, body.notebookId);

  const jobId = crypto.randomUUID();
  await insertJob(env.DB, {
    id: jobId,
    notebookId: body.notebookId,
    kind,
    query: body.query.trim(),
    createdAt: Date.now(),
  });
  await env.NOTEBOOK_WORKFLOW.create({
    id: jobId,
    params: { jobId },
  });
  log("job.queued", { jobId, notebookId: body.notebookId, kind });
  return json({ id: jobId, status: "queued" }, { status: 202 });
}

async function handleGetJob(jobId: string, env: Env): Promise<Response> {
  const job = await getJob(env.DB, jobId);
  if (!job) {
    throw new HttpError(404, "Job not found");
  }
  const citationsPreview = job.kind === "summary" ? await searchNotebook(env, job.notebook_id, job.query, 3) : null;
  return json({ job, preview: citationsPreview });
}

async function handleGetJobOutput(jobId: string, env: Env): Promise<Response> {
  const job = await requireJob(env.DB, jobId);
  if (!job.artifact_key || !job.artifact_content_type) {
    throw new HttpError(404, "Job output is not ready");
  }

  const object = await env.R2_BUCKET.get(job.artifact_key);
  if (!object || !object.body) {
    throw new HttpError(404, "Artifact not found in R2");
  }

  return new Response(object.body, {
    headers: {
      "content-type": job.artifact_content_type,
      "cache-control": "no-store",
    },
  });
}

async function handleHealth(): Promise<Response> {
  return json({ ok: true, now: Date.now() });
}

async function routeApi(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (pathname === "/api/health" && request.method === "GET") {
    return handleHealth();
  }

  if (pathname === "/api/notebooks" && request.method === "POST") {
    return handleCreateNotebook(request, env);
  }

  if (pathname.startsWith("/api/notebooks/") && request.method === "GET") {
    return handleGetNotebook(pathname.replace("/api/notebooks/", ""), env);
  }

  if (pathname === "/api/sources" && request.method === "GET") {
    return handleListSources(url, env);
  }

  if (pathname === "/api/sources/file" && request.method === "POST") {
    return handleFileSource(request, env);
  }

  if (pathname === "/api/sources/url" && request.method === "POST") {
    return handleUrlSource(request, env);
  }

  if (pathname.startsWith("/api/sources/") && request.method === "DELETE") {
    return handleDeleteSource(pathname.replace("/api/sources/", ""), env);
  }

  if (pathname === "/api/jobs/quiz" && request.method === "POST") {
    return handleCreateQuizJob(request, env);
  }

  if (pathname === "/api/jobs/summary" && request.method === "POST") {
    return handleCreateJob(request, env, "summary");
  }

  if (pathname === "/api/jobs/image" && request.method === "POST") {
    return handleCreateJob(request, env, "image");
  }

  if (pathname.startsWith("/api/jobs/") && pathname.endsWith("/output") && request.method === "GET") {
    const jobId = pathname.replace("/api/jobs/", "").replace("/output", "").replace(/\/$/, "");
    return handleGetJobOutput(jobId, env);
  }

  if (pathname.startsWith("/api/jobs/") && request.method === "GET") {
    return handleGetJob(pathname.replace("/api/jobs/", ""), env);
  }

  return null;
}

export { NotebookChatAgent, NotebookWorkflow };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withErrorBoundary(async () => {
      const agentResponse = await routeAgentRequest(request, env);
      if (agentResponse) {
        return agentResponse;
      }

      const apiResponse = await routeApi(request, env);
      if (apiResponse) {
        return apiResponse;
      }

      return env.ASSETS.fetch(request);
    });
  },
} satisfies ExportedHandler<Env>;
