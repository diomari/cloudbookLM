export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.details = details;
  }
}

export function json(data: unknown, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch (error) {
    throw new HttpError(400, "Invalid JSON body", error);
  }
}

export function getRequiredSearchParam(url: URL, key: string): string {
  const value = url.searchParams.get(key);
  if (!value) {
    throw new HttpError(400, `Missing query parameter: ${key}`);
  }
  return value;
}

export function withErrorBoundary(handler: () => Promise<Response>): Promise<Response> {
  return handler().catch((error) => {
    if (error instanceof HttpError) {
      return json(
        {
          error: error.message,
          details: error.details ?? null,
        },
        { status: error.status },
      );
    }

    const message = error instanceof Error ? error.message : "Unexpected error";
    return json({ error: message }, { status: 500 });
  });
}
