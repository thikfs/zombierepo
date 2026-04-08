import { getServices } from "../../src/db/repository.js";
import { requireMethod, withHandler } from "./_shared.js";

export const handler = withHandler(async (event) => {
  requireMethod(event, ["GET", "OPTIONS"]);
  if (event.httpMethod === "OPTIONS") return new Response(null, { status: 204 });

  const services = await getServices();
  return new Response(JSON.stringify({ services }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}, { cors: true });

