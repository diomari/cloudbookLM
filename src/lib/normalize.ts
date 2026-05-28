import { HttpError } from "./http";

const MAX_URL_TEXT_LENGTH = 120_000;

export function sanitizeInstanceId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
}

export function ensurePublicHttpUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch (error) {
    throw new HttpError(400, "Invalid URL", error);
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new HttpError(400, "Only http and https URLs are supported");
  }

  return url;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|section|article|li|h[1-6]|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export async function fetchUrlAsText(url: URL): Promise<{ text: string; mimeType: string }> {
  const response = await fetch(url.toString(), {
    headers: {
      "user-agent": "CloudNotebook/0.1 (+https://workers.dev)",
    },
  });

  if (!response.ok) {
    throw new HttpError(response.status, `Failed to fetch URL: ${url.toString()}`);
  }

  const contentType = response.headers.get("content-type") ?? "text/html";
  const raw = await response.text();
  const text = contentType.includes("text/html") ? htmlToText(raw) : raw.trim();

  if (!text) {
    throw new HttpError(400, "URL did not return readable text");
  }

  return {
    text: text.slice(0, MAX_URL_TEXT_LENGTH),
    mimeType: contentType.split(";")[0] ?? "text/plain",
  };
}
