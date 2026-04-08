import { ZodError } from "zod";

// Serverless APIs frequently pass through provider-specific payloads (e.g. Zod flattens),
// so we keep response typing permissive while still enforcing runtime validation elsewhere.
export type JsonValue = unknown;

export class HttpError extends Error {
  status: number;
  details?: JsonValue;

  constructor(status: number, message: string, details?: JsonValue) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function jsonResponse(status: number, body: JsonValue, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(headers ?? {})
    }
  });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return jsonResponse(err.status, { error: err.message, details: err.details ?? null });
  }
  if (err instanceof ZodError) {
    return jsonResponse(400, { error: "Invalid request", details: err.flatten() });
  }
  const message = err instanceof Error ? err.message : "Unknown error";
  return jsonResponse(500, { error: "Internal server error", details: { message } });
}

export async function parseJson<T>(req: Request): Promise<T> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

