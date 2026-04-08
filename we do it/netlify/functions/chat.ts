import { z } from "zod";
import { handleChat } from "../../src/ai/orchestrator.js";
import { getEnv } from "../../src/config/env.js";
import { parseJson } from "../../src/lib/http.js";
import { enforceRateLimit } from "../../src/lib/rateLimit.js";
import { getClientIp, requireMethod, withHandler } from "./_shared.js";

const bodySchema = z.object({
  sessionId: z.string().min(1),
  message: z.string().min(1)
});

export const handler = withHandler(async (event) => {
  requireMethod(event, ["POST", "OPTIONS"]);
  if (event.httpMethod === "OPTIONS") return new Response(null, { status: 204 });

  const env = getEnv();
  const ip = getClientIp(event);
  enforceRateLimit({ key: `chat:${ip}`, max: env.CHAT_RATE_LIMIT_MAX, windowMs: env.CHAT_RATE_LIMIT_WINDOW_MS });

  const req = new Request("http://local/chat", {
    method: "POST",
    headers: { "content-type": event.headers["content-type"] || "application/json" },
    body: event.body ?? ""
  });
  const json = await parseJson<unknown>(req);
  const body = bodySchema.parse(json);

  const result = await handleChat({ sessionId: body.sessionId, userMessage: body.message });
  return new Response(JSON.stringify({ sessionId: body.sessionId, ...result }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}, { cors: true });

