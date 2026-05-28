import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { generateText } from "ai";
import { createWorkersAI } from "workers-ai-provider";
import { buildImagePrompt, buildSummaryPrompt } from "../lib/prompts";
import { markJobDone, markJobFailed, markJobRunning, requireJob } from "../lib/db";
import { searchNotebook } from "../lib/search";
import type { NotebookWorkflowParams } from "../lib/types";

function createGatewayWorkersAI(env: Env) {
  return createWorkersAI({
    binding: env.AI,
    gateway: { id: env.AI_GATEWAY_ID },
  });
}

function decodeBase64Image(base64: string): Uint8Array {
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function runSummary(env: Env, jobId: string, notebookId: string, query: string) {
  const search = await searchNotebook(env, notebookId, query, 8);
  const workersai = createGatewayWorkersAI(env);
  const { text } = await generateText({
    model: workersai(env.SUMMARY_MODEL),
    system: "You produce grounded markdown summaries with concise sections and inline citations.",
    prompt: buildSummaryPrompt(query, search.promptContext),
  });

  const markdown = text.trim();
  if (!markdown) {
    throw new Error("Summary model returned empty content");
  }

  const artifactKey = `jobs/${jobId}/summary.md`;
  await env.R2_BUCKET.put(artifactKey, markdown, {
    httpMetadata: { contentType: "text/markdown; charset=utf-8" },
  });

  return {
    key: artifactKey,
    contentType: "text/markdown; charset=utf-8",
  };
}

async function runImage(env: Env, jobId: string, notebookId: string, query: string) {
  const search = await searchNotebook(env, notebookId, query, 6);
  const workersai = createGatewayWorkersAI(env);
  const { text: rewrittenPrompt } = await generateText({
    model: workersai(env.REWRITE_MODEL),
    system: "Write short, precise prompts for image generation. Stay literal and evidence-backed.",
    prompt: buildImagePrompt(query, search.promptContext),
  });

  const imagePrompt = rewrittenPrompt.trim();
  if (!imagePrompt) {
    throw new Error("Image prompt generation returned empty content");
  }

  const form = new FormData();
  form.append("prompt", imagePrompt);
  form.append("width", "1024");
  form.append("height", "1024");

  const formResponse = new Response(form);
  const formStream = formResponse.body;
  const formContentType = formResponse.headers.get("content-type");

  if (!formStream || !formContentType) {
    throw new Error("Could not encode image generation request");
  }

  const imageResponse = await env.AI.run(env.IMAGE_MODEL as string, {
    multipart: {
      body: formStream,
      contentType: formContentType,
    },
  });

  const imageBase64 = typeof imageResponse.image === "string" ? imageResponse.image : null;
  if (!imageBase64) {
    throw new Error("Image model returned empty image data");
  }

  const artifactKey = `jobs/${jobId}/image.png`;
  await env.R2_BUCKET.put(artifactKey, decodeBase64Image(imageBase64), {
    httpMetadata: { contentType: "image/png" },
  });

  return {
    key: artifactKey,
    contentType: "image/png",
  };
}

export class NotebookWorkflow extends WorkflowEntrypoint<Env, NotebookWorkflowParams> {
  async run(
    event: WorkflowEvent<NotebookWorkflowParams>,
    step: WorkflowStep,
  ): Promise<void> {
    const { jobId } = event.payload;
    const job = await requireJob(this.env.DB, jobId);

    await step.do("mark-running", async () => {
      await markJobRunning(this.env.DB, jobId);
    });

    try {
      const artifact = await step.do(
        `generate-${job.kind}`,
        {
          retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
        },
        async () => {
          if (job.kind === "summary") {
            return runSummary(this.env, jobId, job.notebook_id, job.query);
          }
          return runImage(this.env, jobId, job.notebook_id, job.query);
        },
      );

      await step.do("mark-done", async () => {
        await markJobDone(this.env.DB, jobId, artifact.key, artifact.contentType);
      });
    } catch (error) {
      await step.do("mark-failed", async () => {
        const message = error instanceof Error ? error.message : "Workflow failed";
        await markJobFailed(this.env.DB, jobId, message);
      });
      throw error;
    }
  }
}
