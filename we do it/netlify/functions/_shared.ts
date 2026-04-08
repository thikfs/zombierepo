import type { Handler, HandlerEvent, HandlerContext } from "@netlify/functions";
import { createLogger } from "../../src/lib/logger.js";
import { errorResponse, HttpError, jsonResponse } from "../../src/lib/http.js";

export function getRequestId(event: HandlerEvent): string {
  return (
    event.headers["x-request-id"] ||
    event.headers["x-nf-request-id"] ||
    event.headers["cf-ray"] ||
    `${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

export function getClientIp(event: HandlerEvent): string {
  const xff = event.headers["x-forwarded-for"];
  if (xff) return xff.split(",")[0].trim();
  return event.headers["client-ip"] || "unknown";
}

export function withHandler(
  fn: (event: HandlerEvent, context: HandlerContext) => Promise<Response>,
  opts?: { cors?: boolean }
): Handler {
  return async (event, context) => {
    const requestId = getRequestId(event);
    const log = createLogger({ requestId, path: event.path, method: event.httpMethod });

    try {
      if (opts?.cors && event.httpMethod === "OPTIONS") {
        return {
          statusCode: 204,
          headers: corsHeaders(),
          body: ""
        };
      }

      const resp = await fn(event, context);
      return await toNetlifyResponse(resp, opts?.cors ?? false);
    } catch (err) {
      if (err instanceof HttpError) log.warn("http_error", { status: err.status, message: err.message });
      else log.error("unhandled_error", { message: err instanceof Error ? err.message : String(err) });
      const resp = errorResponse(err);
      return await toNetlifyResponse(resp, opts?.cors ?? false);
    }
  };
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization"
  };
}

async function toNetlifyResponse(resp: Response, cors: boolean) {
  const headers: Record<string, string> = {};
  resp.headers.forEach((v, k) => {
    headers[k] = v;
  });
  if (cors) Object.assign(headers, corsHeaders());

  return {
    statusCode: resp.status,
    headers,
    body: await resp.text()
  };
}

export function requireMethod(event: HandlerEvent, allowed: string[]) {
  if (!allowed.includes(event.httpMethod)) {
    throw new HttpError(405, "Method not allowed", { allowed });
  }
}

export function ok(body: unknown, cors = true) {
  return jsonResponse(200, body as any, cors ? corsHeaders() : undefined);
}

