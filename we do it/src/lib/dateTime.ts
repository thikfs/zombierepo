import { HttpError } from "./http.js";

export function parseIsoDateOnly(date: string): { y: number; m: number; d: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new HttpError(400, "Invalid date format (expected YYYY-MM-DD)");
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return { y, m: mo, d };
}

export function toIsoNoMs(date: Date): string {
  const iso = date.toISOString();
  return iso.replace(/\.\d{3}Z$/, "Z");
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function rangesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function assertValidIsoDateTime(datetime: string): Date {
  const d = new Date(datetime);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, "Invalid datetime (expected ISO string)");
  return d;
}

