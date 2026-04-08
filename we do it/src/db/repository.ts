import { HttpError } from "../lib/http.js";
import { addMinutes, assertValidIsoDateTime, rangesOverlap, toIsoNoMs } from "../lib/dateTime.js";
import type { BookingRow, CreateBookingInput, ServiceRow } from "../types/db.js";
import { getServiceSupabase } from "./supabaseClient.js";

export async function getServices(): Promise<ServiceRow[]> {
  const supabase = getServiceSupabase();
  const { data, error } = await supabase.from("services").select("id,name,price,duration").order("name");
  if (error) throw new HttpError(500, "Failed to load services", { supabase: error.message });
  return (data ?? []) as ServiceRow[];
}

export async function getBookingsByDate(date: string): Promise<BookingRow[]> {
  // Filter by UTC day boundaries. If you store datetimes in local TZ, adjust this to your policy.
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(`${date}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new HttpError(400, "Invalid date");
  }

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("bookings")
    .select("id,service_id,customer_name,email,datetime,status")
    .gte("datetime", start.toISOString())
    .lte("datetime", end.toISOString())
    .order("datetime");

  if (error) throw new HttpError(500, "Failed to load bookings", { supabase: error.message });
  return (data ?? []) as BookingRow[];
}

export async function getAgentSettings(): Promise<{ systemPrompt: string; mode: string }> {
  const supabase = getServiceSupabase();
  const { data, error } = await supabase.from("agent_settings").select("system_prompt,mode").order("id").limit(1).maybeSingle();
  if (error) throw new HttpError(500, "Failed to load agent settings", { supabase: error.message });
  return {
    systemPrompt: data?.system_prompt ?? "You are BookingAgent Pro, an appointment booking assistant.",
    mode: data?.mode ?? "default"
  };
}

export async function saveChatHistory(sessionId: string, messages: unknown): Promise<void> {
  const supabase = getServiceSupabase();
  const { error } = await supabase.from("chat_history").insert({ session_id: sessionId, messages });
  if (error) throw new HttpError(500, "Failed to save chat history", { supabase: error.message });
}

async function getServiceDurationMinutes(serviceId: string): Promise<number> {
  const supabase = getServiceSupabase();
  const { data, error } = await supabase.from("services").select("duration").eq("id", serviceId).maybeSingle();
  if (error) throw new HttpError(500, "Failed to load service duration", { supabase: error.message });
  const duration = (data as { duration?: number } | null)?.duration;
  if (!duration || duration <= 0) throw new HttpError(400, "Unknown service_id");
  return duration;
}

export async function isBookingSlotAvailable(params: { serviceId: string; datetimeIso: string }): Promise<{
  ok: boolean;
  start: string;
  end: string;
  overlapsWithBookingId?: string;
}> {
  const start = assertValidIsoDateTime(params.datetimeIso);
  const services = await getServices();
  const durationByServiceId = new Map(services.map((s) => [s.id, s.duration]));
  const durationMin = durationByServiceId.get(params.serviceId) ?? (await getServiceDurationMinutes(params.serviceId));
  const end = addMinutes(start, durationMin);

  // Fetch potentially overlapping bookings by bounding window.
  const windowStart = addMinutes(start, -durationMin);
  const windowEnd = addMinutes(end, durationMin);

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("bookings")
    .select("id,service_id,customer_name,email,datetime,status")
    .neq("status", "cancelled")
    .gte("datetime", windowStart.toISOString())
    .lte("datetime", windowEnd.toISOString());

  if (error) throw new HttpError(500, "Failed to check availability", { supabase: error.message });

  const existing = (data ?? []) as BookingRow[];
  for (const b of existing) {
    const bStart = assertValidIsoDateTime(b.datetime);
    const bDuration = durationByServiceId.get(b.service_id) ?? (await getServiceDurationMinutes(b.service_id));
    const bEnd = addMinutes(bStart, bDuration);
    if (rangesOverlap(start, end, bStart, bEnd)) {
      return { ok: false, start: toIsoNoMs(start), end: toIsoNoMs(end), overlapsWithBookingId: b.id };
    }
  }

  return { ok: true, start: toIsoNoMs(start), end: toIsoNoMs(end) };
}

export async function createBooking(input: CreateBookingInput): Promise<BookingRow> {
  const start = assertValidIsoDateTime(input.datetime);
  const availability = await isBookingSlotAvailable({ serviceId: input.serviceId, datetimeIso: input.datetime });
  if (!availability.ok) {
    throw new HttpError(409, "Time slot is not available", {
      overlapsWithBookingId: availability.overlapsWithBookingId ?? null
    });
  }

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("bookings")
    .insert({
      service_id: input.serviceId,
      customer_name: input.customerName,
      email: input.email,
      datetime: start.toISOString(),
      status: "confirmed"
    })
    .select("id,service_id,customer_name,email,datetime,status")
    .single();

  if (error) throw new HttpError(500, "Failed to create booking", { supabase: error.message });
  return data as BookingRow;
}

