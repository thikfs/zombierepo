import { HttpError } from "./http.js";

type Entry = { count: number; resetAt: number };

// Best-effort in-memory rate limiting (per function instance).
const store = new Map<string, Entry>();

export function enforceRateLimit(opts: {
  key: string;
  max: number;
  windowMs: number;
  now?: number;
}) {
  const now = opts.now ?? Date.now();
  const entry = store.get(opts.key);
  if (!entry || entry.resetAt <= now) {
    store.set(opts.key, { count: 1, resetAt: now + opts.windowMs });
    return;
  }

  entry.count += 1;
  if (entry.count > opts.max) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    throw new HttpError(429, "Rate limit exceeded", { retryAfterSec });
  }
}

