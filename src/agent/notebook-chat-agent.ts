import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { convertToModelMessages, streamText, type StreamTextOnFinishCallback, type ToolSet, type UIMessage } from "ai";
import { Session } from "agents/experimental/memory/session";
import { createWorkersAI } from "workers-ai-provider";
import { listSources } from "../lib/db";
import { buildNotebookSystemPrompt } from "../lib/prompts";
import { searchNotebook } from "../lib/search";
import type { ChatCitation, NotebookChatState } from "../lib/types";

interface CitationRow {
  message_id: string;
  citations_json: string;
}

function readMessageText(message: { parts?: Array<{ type: string; text?: string }> }): string {
  return (message.parts ?? [])
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function compactCitations(citations: ChatCitation[]): string {
  return citations
    .map((citation, index) => `- [${index + 1}] ${citation.sourceName}: ${citation.snippet.slice(0, 180)}`)
    .join("\n");
}

function createTextMessage(role: "user" | "assistant", text: string): UIMessage {
  return {
    id: `${role}-${crypto.randomUUID()}`,
    role,
    parts: [{ type: "text", text }],
  };
}

export class NotebookChatAgent extends AIChatAgent<Env, NotebookChatState> {
  initialState: NotebookChatState = {
    notebookId: null,
    citationsByMessageId: {},
    lastError: null,
  };

  private pendingCitations: ChatCitation[] = [];
  private pendingUserText = "";

  private session = Session.create(this)
    .withContext("soul", {
      provider: {
        get: async () =>
          [
            "You are CloudNotebook.",
            "Answer from the notebook only.",
            "Prefer short, direct language with inline source markers.",
          ].join(" "),
      },
    })
    .withContext("notebook", {
      provider: {
        get: async () => this.buildNotebookSnapshot(),
      },
    })
    .withContext("memory", {
      description: "Durable notes about user preferences and recent research follow-ups.",
      maxTokens: 1200,
    });

  async onStart(): Promise<void> {
    this.sql`
      CREATE TABLE IF NOT EXISTS citations (
        message_id TEXT PRIMARY KEY,
        citations_json TEXT NOT NULL
      )
    `;

    const rows = this.sql<CitationRow>`
      SELECT message_id, citations_json
      FROM citations
      ORDER BY rowid DESC
      LIMIT 20
    `;

    const citationsByMessageId: Record<string, ChatCitation[]> = {};
    for (const row of rows) {
      citationsByMessageId[row.message_id] = JSON.parse(row.citations_json) as ChatCitation[];
    }

    this.setState({
      ...this.state,
      citationsByMessageId,
    });
  }

  async onChatMessage(
    onFinish: StreamTextOnFinishCallback<ToolSet>,
    options?: OnChatMessageOptions,
  ) {
    if (!this.state.notebookId) {
      const workersai = createWorkersAI({
        binding: this.env.AI,
        gateway: { id: this.env.AI_GATEWAY_ID },
      });
      const result = streamText({
        model: workersai(this.env.CHAT_MODEL),
        messages: [
          {
            role: "system",
            content: "Tell the user they need to create or select a notebook before asking questions.",
          },
          {
            role: "user",
            content: "No notebook is selected.",
          },
        ],
        abortSignal: options?.abortSignal,
        onFinish,
      });
      return result.toUIMessageStreamResponse();
    }

    const userMessage = [...this.messages].reverse().find((message) => message.role === "user");
    const userText = userMessage ? readMessageText(userMessage) : "";
    const notebookId = this.state.notebookId;
    const search = await searchNotebook(this.env, notebookId, userText || "Summarize the notebook");

    await this.session.refreshSystemPrompt();
    const notebookBlock = this.session.getContextBlock("notebook");
    const memoryBlock = this.session.getContextBlock("memory");
    const memoryMatches = this.session.search(userText || "notebook", { limit: 4 });
    const memorySearchText = memoryMatches
      .map((entry) => `- ${entry.content ?? ""}`)
      .filter(Boolean)
      .join("\n");

    this.pendingCitations = search.citations;
    this.pendingUserText = userText;

    const workersai = createWorkersAI({
      binding: this.env.AI,
      gateway: { id: this.env.AI_GATEWAY_ID },
    });

    const result = streamText({
      model: workersai(this.env.CHAT_MODEL),
      system: [
        buildNotebookSystemPrompt(search.promptContext),
        "",
        "NOTEBOOK SNAPSHOT:",
        notebookBlock?.content || "No notebook snapshot available.",
        "",
        "DURABLE MEMORY:",
        memoryBlock?.content || "No durable memory stored yet.",
        "",
        "RELATED PRIOR TURNS:",
        memorySearchText || "No matching prior turns.",
      ].join("\n"),
      messages: await convertToModelMessages(this.messages),
      abortSignal: options?.abortSignal,
      onFinish: async (event) => {
        await onFinish(event);
        await this.persistCompletedTurn();
      },
    });

    return result.toUIMessageStreamResponse();
  }

  private async persistCompletedTurn(): Promise<void> {
    const latestAssistant = [...this.messages].reverse().find((message) => message.role === "assistant");
    if (!latestAssistant?.id) {
      return;
    }

    this.sql`
      INSERT OR REPLACE INTO citations (message_id, citations_json)
      VALUES (${latestAssistant.id}, ${JSON.stringify(this.pendingCitations)})
    `;

    const nextCitations = {
      ...this.state.citationsByMessageId,
      [latestAssistant.id]: this.pendingCitations,
    };

    this.setState({
      ...this.state,
      citationsByMessageId: nextCitations,
      lastError: null,
    });

    const assistantText = readMessageText(latestAssistant);
    await this.session.appendMessage(
      createTextMessage("user", this.pendingUserText || "User asked a notebook question."),
    );
    await this.session.appendMessage(
      createTextMessage("assistant", assistantText || "Assistant responded."),
    );
    await this.session.appendContextBlock(
      "memory",
      `\n- Query: ${this.pendingUserText || "Notebook question"}\n- Citations:\n${compactCitations(this.pendingCitations)}`,
    );

    this.pendingCitations = [];
    this.pendingUserText = "";
  }

  private async buildNotebookSnapshot(): Promise<string> {
    if (!this.state.notebookId) {
      return "No notebook selected.";
    }

    const sources = await listSources(this.env.DB, this.state.notebookId);
    if (!sources.length) {
      return "Notebook has no indexed sources yet.";
    }

    const indexed = sources.filter((source) => source.status === "indexed");
    const failed = sources.filter((source) => source.status === "failed");

    return [
      `Notebook ID: ${this.state.notebookId}`,
      `Indexed sources: ${indexed.length}`,
      `Failed sources: ${failed.length}`,
      "Latest source titles:",
      ...sources.slice(0, 8).map((source) => `- ${source.display_name} (${source.status})`),
    ].join("\n");
  }
}
