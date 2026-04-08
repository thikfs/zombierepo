export type LogLevel = "debug" | "info" | "warn" | "error";

export type Logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => void;
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
};

function write(level: LogLevel, msg: string, meta?: Record<string, unknown>) {
  const payload = {
    level,
    msg,
    time: new Date().toISOString(),
    ...(meta ? { meta } : {})
  };

  const line = JSON.stringify(payload);
  // Serverless-friendly structured logging
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function createLogger(baseMeta?: Record<string, unknown>): Logger {
  const withBase = (meta?: Record<string, unknown>) => ({ ...(baseMeta ?? {}), ...(meta ?? {}) });
  return {
    debug: (msg, meta) => write("debug", msg, withBase(meta)),
    info: (msg, meta) => write("info", msg, withBase(meta)),
    warn: (msg, meta) => write("warn", msg, withBase(meta)),
    error: (msg, meta) => write("error", msg, withBase(meta))
  };
}

