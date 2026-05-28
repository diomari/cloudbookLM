import { listSources, requireNotebook } from "./db";
import { HttpError } from "./http";
import type { ChatCitation, SearchContextResult, SourceRecord } from "./types";

const AI_SEARCH_POLL_INTERVAL_MS = 1_000;
const AI_SEARCH_TIMEOUT_MS = 120_000;
const MAX_CHAT_CITATIONS = 8;
const MAX_CHUNK_SNIPPET_LENGTH = 600;
const OVERVIEW_CHUNK_LIMIT = 6;

function getMaxSourceBytes(env: Env): number {
  const value = Number.parseInt(env.MAX_SOURCE_BYTES, 10);
  return Number.isFinite(value) ? value : 4_194_304;
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function isOverviewQuery(query: string): boolean {
  return /(what is .* about|what.*document.*about|summari[sz]e|summary|overview|main points|key points|key ideas|tell me about|what does .* cover)/i.test(
    query,
  );
}

function snippetText(value: unknown): string {
  return String(value ?? "").slice(0, MAX_CHUNK_SNIPPET_LENGTH);
}

function toCitation(
  chunk: { id?: string; text?: unknown; score?: unknown; item?: { key?: string; metadata?: Record<string, unknown> } },
  fallbackId: string,
  fallbackSourceName: string,
  fallbackSourceId: string | null,
): ChatCitation {
  return {
    id: chunk.id ?? fallbackId,
    sourceId: typeof chunk.item?.metadata?.sourceId === "string" ? chunk.item.metadata.sourceId : fallbackSourceId,
    sourceName:
      typeof chunk.item?.key === "string"
        ? chunk.item.key
        : typeof chunk.item?.metadata?.filename === "string"
          ? chunk.item.metadata.filename
          : fallbackSourceName,
    snippet: snippetText(chunk.text),
    score: typeof chunk.score === "number" ? chunk.score : 0,
  };
}

function dedupeCitations(citations: ChatCitation[], limit: number): ChatCitation[] {
  const seen = new Set<string>();
  const next: ChatCitation[] = [];

  for (const citation of citations) {
    const key = citation.id || `${citation.sourceId}:${citation.snippet.slice(0, 80)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    next.push(citation);
    if (next.length >= limit) {
      break;
    }
  }

  return next;
}

function findMatchedSources(query: string, sources: SourceRecord[]): SourceRecord[] {
  const normalizedQuery = normalizeForMatch(query);
  if (!normalizedQuery) {
    return [];
  }

  return sources.filter((source) => {
    const normalizedName = normalizeForMatch(source.display_name);
    return normalizedName.length > 0 && (normalizedQuery.includes(normalizedName) || normalizedName.includes(normalizedQuery));
  });
}

async function collectOverviewCitations(
  instance: AiSearchInstance,
  sources: SourceRecord[],
  fallbackCitations: ChatCitation[],
): Promise<ChatCitation[]> {
  const candidates = sources.filter((source) => source.ai_search_item_id);
  const picked = candidates.length > 0 ? candidates : [];
  const citations: ChatCitation[] = [];

  for (const [index, source] of picked.entries()) {
    if (!source.ai_search_item_id) {
      continue;
    }

    const response = await instance.items.get(source.ai_search_item_id).chunks({ limit: OVERVIEW_CHUNK_LIMIT, offset: 0 });
    for (const [chunkIndex, chunk] of response.result.entries()) {
      citations.push(
        toCitation(
          {
            ...chunk,
            item: {
              key: source.display_name,
              metadata: { sourceId: source.id, filename: source.display_name },
            },
          },
          `${source.id}-overview-${chunkIndex + 1}`,
          source.display_name,
          source.id,
        ),
      );
    }

    if (index >= 1 && citations.length >= OVERVIEW_CHUNK_LIMIT) {
      break;
    }
  }

  return dedupeCitations([...fallbackCitations, ...citations], MAX_CHAT_CITATIONS);
}

export function assertSourceSize(env: Env, size: number): void {
  if (size > getMaxSourceBytes(env)) {
    throw new HttpError(400, `Source exceeds ${getMaxSourceBytes(env)} byte limit`);
  }
}

async function ensureSearchInstance(env: Env, instanceId: string): Promise<AiSearchInstance> {
  const listed = await env.AI_SEARCH.list({ search: instanceId, per_page: 10 });
  const exists = listed.result.some((instance) => instance.id === instanceId);

  if (!exists) {
    await env.AI_SEARCH.create({
      id: instanceId,
      index_method: {
        vector: true,
        keyword: true,
      },
      fusion_method: "rrf",
      indexing_options: {
        keyword_tokenizer: "porter",
      },
      retrieval_options: {
        keyword_match_mode: "and",
      },
    });
  }

  return env.AI_SEARCH.get(instanceId);
}

function isSharedSearchScope(env: Env, instanceId: string): boolean {
  return instanceId === env.SEARCH_SCOPE_ID || instanceId.startsWith("shared:");
}

export async function ensureSharedSearchInstance(env: Env): Promise<string> {
  await ensureSearchInstance(env, env.SEARCH_SCOPE_ID);
  return env.SEARCH_SCOPE_ID;
}

export function createNotebookSearchScopeRef(notebookId: string): string {
  return `shared:${notebookId}`;
}

async function getSearchInstanceForNotebook(env: Env, notebookId: string): Promise<AiSearchInstance> {
  const notebook = await requireNotebook(env.DB, notebookId);
  if (isSharedSearchScope(env, notebook.search_instance_id)) {
    return ensureSearchInstance(env, env.SEARCH_SCOPE_ID);
  }
  return env.AI_SEARCH.get(notebook.search_instance_id);
}

export async function deleteSearchItem(
  env: Env,
  notebookId: string,
  itemId: string,
): Promise<void> {
  const instance = await getSearchInstanceForNotebook(env, notebookId);
  await instance.items.delete(itemId);
}

export async function uploadFileToSearch(
  env: Env,
  notebookId: string,
  fileName: string,
  content: ArrayBuffer | string,
  metadata?: Record<string, string>,
): Promise<{ id: string; key: string }> {
  const instance = await getSearchInstanceForNotebook(env, notebookId);
  const uploadContent =
    content instanceof ArrayBuffer
      ? new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(content));
            controller.close();
          },
        })
      : content;

  const item = await instance.items.upload(fileName, uploadContent, metadata ? { metadata } : undefined);
  const startedAt = Date.now();

  while (Date.now() - startedAt < AI_SEARCH_TIMEOUT_MS) {
    const next = await instance.items.get(item.id).info();
    if (next.status === "completed") {
      return next;
    }
    if (next.status === "error") {
      throw new Error(next.error || `AI Search indexing failed for ${fileName}`);
    }
    await new Promise((resolve) => setTimeout(resolve, AI_SEARCH_POLL_INTERVAL_MS));
  }

  throw new Error(`AI Search indexing timed out for ${fileName}`);
}

export async function searchNotebook(
  env: Env,
  notebookId: string,
  query: string,
  maxResults = 6,
): Promise<SearchContextResult> {
  const notebook = await requireNotebook(env.DB, notebookId);
  const instance = await getSearchInstanceForNotebook(env, notebookId);
  const indexedSources = (await listSources(env.DB, notebookId)).filter(
    (source) => source.status === "indexed" && source.ai_search_item_id,
  );
  const indexedSourceIds = new Set(indexedSources.map((source) => source.id));
  const result = await instance.search({ query });

  const chunks = Array.isArray(result.chunks) ? result.chunks : [];
  const notebookScopedChunks = chunks.filter((chunk: any) => {
    const sourceId = chunk?.item?.metadata?.sourceId;
    return typeof sourceId === "string" && indexedSourceIds.has(sourceId);
  });
  const primaryCitations = notebookScopedChunks.map((chunk: any, index: number) =>
    toCitation(chunk, `chunk-${index + 1}`, `Source ${index + 1}`, null),
  );

  const matchedSources = findMatchedSources(query, indexedSources);
  const shouldExpandOverview =
    isOverviewQuery(query) || matchedSources.length > 0 || (indexedSources.length === 1 && primaryCitations.length <= 2);

  const citations = shouldExpandOverview
    ? await collectOverviewCitations(
        instance,
        matchedSources.length > 0 ? matchedSources : indexedSources.slice(0, 1),
        dedupeCitations(primaryCitations, maxResults),
      )
    : dedupeCitations(primaryCitations, maxResults);

  const promptContext = citations
    .map(
      (citation, index) =>
        `[${index + 1}] ${citation.sourceName}\n${citation.snippet}`,
    )
    .join("\n\n");

  return {
    query: result.search_query ?? query,
    citations,
    promptContext,
  };
}
