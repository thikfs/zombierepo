/// <reference lib="deno.ns" />

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

type Env = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  OPENAI_API_KEY: string;
  OPENAI_BASE_URL?: string;
  OPENAI_MODEL?: string;
  RESEND_API_KEY: string;
  TEAM_SLUG: string;
  OWNER_EMAIL: string;
  FROM_EMAIL: string;
  BUSINESS_HOURS_START?: string;
  BUSINESS_HOURS_END?: string;
  AVAILABILITY_STEP_MINUTES?: string;
};

type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string; name?: string; tool_call_id?: string };

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type,authorization",
      "access-control-allow-methods": "POST,OPTIONS"
    }
  });
}

function getEnv(): Env {
  const e = Deno.env.toObject() as Record<string, string | undefined>;
  const required = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "OPENAI_API_KEY",
    "RESEND_API_KEY",
    "TEAM_SLUG",
    "OWNER_EMAIL",
    "FROM_EMAIL"
  ] as const;
  for (const k of required) {
    if (!e[k]) throw new Error(`Missing env var: ${k}`);
  }
  return e as unknown as Env;
}

function detectLanguageName(text: string): string {
  if (/[\\u0400-\\u04FF]/.test(text)) return "Russian";
  if (/[\\u0600-\\u06FF]/.test(text)) return "Arabic";
  if (/[\\u4E00-\\u9FFF]/.test(text)) return "Chinese";
  if (/[\\u3040-\\u30FF]/.test(text)) return "Japanese";
  if (/[\\uAC00-\\uD7AF]/.test(text)) return "Korean";
  return "English";
}

function parseTimeHHMM(s: string): { hh: number; mm: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) throw new Error("Invalid business hours configuration");
  return { hh: Number(m[1]), mm: Number(m[2]) };
}

function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

function toIsoNoMs(d: Date): string {
  return d.toISOString().replace(/\\.\\d{3}Z$/, "Z");
}

async function openaiChat(env: Env, messages: ChatMessage[], tools: unknown[]) {
  const base = env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
  const model = env.OPENAI_MODEL ?? "gpt-4o-mini";
  const resp = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.2
    })
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`LLM error: ${resp.status} ${text}`);
  }
  return (await resp.json()) as any;
}

async function sendResendEmail(env: Env, to: string, subject: string, html: string) {
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      from: `${env.TEAM_SLUG} <${env.FROM_EMAIL}>`,
      to,
      subject,
      html
    })
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Resend error: ${resp.status} ${text}`);
  }
}

function bookingHtml(booking: any, service: any | null): string {
  const when = new Date(booking.datetime).toISOString();
  const serviceName = service?.name ?? booking.service_id;
  const duration = service?.duration ? `${service.duration} min` : "";
  const price = service?.price != null ? `$${service.price}` : "";
  return `
  <div style="font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial;">
    <h2 style="margin:0 0 12px 0;">Booking confirmed</h2>
    <p style="margin:0 0 16px 0;">Hi ${booking.customer_name}, your appointment is confirmed.</p>
    <table style="border-collapse:collapse; width:100%; max-width:640px;">
      <tr><td style="padding:8px 0; color:#555;">Service</td><td style="padding:8px 0;"><strong>${serviceName}</strong></td></tr>
      <tr><td style="padding:8px 0; color:#555;">When (UTC)</td><td style="padding:8px 0;"><strong>${when}</strong></td></tr>
      <tr><td style="padding:8px 0; color:#555;">Duration</td><td style="padding:8px 0;">${duration}</td></tr>
      <tr><td style="padding:8px 0; color:#555;">Price</td><td style="padding:8px 0;">${price}</td></tr>
      <tr><td style="padding:8px 0; color:#555;">Booking ID</td><td style="padding:8px 0;">${booking.id}</td></tr>
    </table>
  </div>
  `.trim();
}

serve(async (req) => {
  if (req.method === "OPTIONS") return json(204, {});
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  try {
    const env = getEnv();
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });

    const body = await req.json().catch(() => null);
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : null;
    const message = typeof body?.message === "string" ? body.message : null;
    if (!sessionId || !message) return json(400, { error: "Invalid body (expected { sessionId, message })" });

    const { data: settings } = await supabase
      .from("agent_settings")
      .select("system_prompt,mode")
      .order("id")
      .limit(1)
      .maybeSingle();

    const systemPrompt = settings?.system_prompt ?? "You are BookingAgent Pro, an appointment booking assistant.";
    const language = detectLanguageName(message);

    const tools = [
      {
        type: "function",
        function: {
          name: "check_availability",
          description: "Check free time slots for a given date and service_id.",
          parameters: {
            type: "object",
            properties: { date: { type: "string" }, service_id: { type: "string" } },
            required: ["date", "service_id"],
            additionalProperties: false
          }
        }
      },
      {
        type: "function",
        function: {
          name: "create_booking",
          description: "Create a booking if available and send email confirmation.",
          parameters: {
            type: "object",
            properties: {
              service_id: { type: "string" },
              customer_name: { type: "string" },
              email: { type: "string" },
              datetime: { type: "string" }
            },
            required: ["service_id", "customer_name", "email", "datetime"],
            additionalProperties: false
          }
        }
      },
      {
        type: "function",
        function: {
          name: "get_business_info",
          description: "Return services and agent settings.",
          parameters: { type: "object", properties: {}, required: [], additionalProperties: false }
        }
      }
    ];

    const messages: ChatMessage[] = [
      {
        role: "system",
        content: `${systemPrompt}\n\nYou MUST respond in ${language}.\nUse tools when needed. Use UTC ISO datetimes for tool calls.`
      },
      { role: "user", content: message }
    ];

    const maxRounds = 6;
    for (let round = 0; round < maxRounds; round++) {
      const resp = await openaiChat(env, messages, tools);
      const choice = resp.choices?.[0];
      const msg = choice?.message;
      const toolCalls = msg?.tool_calls ?? [];

      if (!toolCalls.length) {
        const content = (msg?.content ?? "").trim();
        if (!content) throw new Error("Empty LLM response");
        messages.push({ role: "assistant", content });
        await supabase.from("chat_history").insert({ session_id: sessionId, messages });
        return json(200, { sessionId, reply: content, language });
      }

      messages.push({ role: "assistant", content: msg?.content ?? "" });

      for (const tc of toolCalls) {
        const toolName = tc.function?.name as string;
        const toolArgs = (() => {
          try {
            return JSON.parse(tc.function?.arguments ?? "{}");
          } catch {
            return {};
          }
        })();

        if (toolName === "get_business_info") {
          const { data: services } = await supabase.from("services").select("id,name,price,duration").order("name");
          const { data: a } = await supabase.from("agent_settings").select("system_prompt,mode").order("id").limit(1).maybeSingle();
          messages.push({
            role: "tool",
            name: toolName,
            tool_call_id: tc.id,
            content: JSON.stringify({ services: services ?? [], agent: { system_prompt: a?.system_prompt ?? systemPrompt, mode: a?.mode ?? "default" } })
          });
          continue;
        }

        if (toolName === "check_availability") {
          const date = String(toolArgs?.date ?? "");
          const serviceId = String(toolArgs?.service_id ?? "");
          const { data: services } = await supabase.from("services").select("id,name,price,duration");
          const svc = (services ?? []).find((s: any) => s.id === serviceId);
          if (!svc) throw new Error("Unknown service_id");

          const step = Number(env.AVAILABILITY_STEP_MINUTES ?? "15");
          const startCfg = env.BUSINESS_HOURS_START ?? "09:00";
          const endCfg = env.BUSINESS_HOURS_END ?? "17:00";
          const { hh: sh, mm: sm } = parseTimeHHMM(startCfg);
          const { hh: eh, mm: em } = parseTimeHHMM(endCfg);

          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
          if (!m) throw new Error("Invalid date (YYYY-MM-DD)");
          const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
          const dayStart = new Date(Date.UTC(y, mo - 1, d, sh, sm, 0, 0));
          const dayEnd = new Date(Date.UTC(y, mo - 1, d, eh, em, 0, 0));

          const { data: bookings } = await supabase
            .from("bookings")
            .select("id,service_id,datetime,status")
            .neq("status", "cancelled")
            .gte("datetime", new Date(`${date}T00:00:00.000Z`).toISOString())
            .lte("datetime", new Date(`${date}T23:59:59.999Z`).toISOString());

          const durationByService = new Map((services ?? []).map((s: any) => [s.id, s.duration]));
          const slots: { start: string; end: string }[] = [];
          const duration = Number(svc.duration);
          for (let cursor = new Date(dayStart); addMinutes(cursor, duration) <= dayEnd; cursor = addMinutes(cursor, step)) {
            const slotStart = cursor;
            const slotEnd = addMinutes(cursor, duration);
            let overlaps = false;
            for (const b of bookings ?? []) {
              const bStart = new Date((b as any).datetime);
              const bDuration = durationByService.get((b as any).service_id) ?? duration;
              const bEnd = addMinutes(bStart, bDuration);
              if (slotStart < bEnd && bStart < slotEnd) {
                overlaps = true;
                break;
              }
            }
            if (!overlaps) slots.push({ start: toIsoNoMs(slotStart), end: toIsoNoMs(slotEnd) });
          }

          messages.push({
            role: "tool",
            name: toolName,
            tool_call_id: tc.id,
            content: JSON.stringify({ date, service: svc, slots })
          });
          continue;
        }

        if (toolName === "create_booking") {
          const serviceId = String(toolArgs?.service_id ?? "");
          const customerName = String(toolArgs?.customer_name ?? "");
          const email = String(toolArgs?.email ?? "");
          const datetime = String(toolArgs?.datetime ?? "");
          const start = new Date(datetime);
          if (Number.isNaN(start.getTime())) throw new Error("Invalid datetime");

          // Strict overlap prevention: fetch nearby bookings and check time ranges.
          const { data: services } = await supabase.from("services").select("id,name,price,duration");
          const svc = (services ?? []).find((s: any) => s.id === serviceId);
          if (!svc) throw new Error("Unknown service_id");
          const duration = Number(svc.duration);
          const end = addMinutes(start, duration);
          const windowStart = addMinutes(start, -duration);
          const windowEnd = addMinutes(end, duration);

          const { data: existing } = await supabase
            .from("bookings")
            .select("id,service_id,datetime,status")
            .neq("status", "cancelled")
            .gte("datetime", windowStart.toISOString())
            .lte("datetime", windowEnd.toISOString());

          const durationByService = new Map((services ?? []).map((s: any) => [s.id, s.duration]));
          for (const b of existing ?? []) {
            const bStart = new Date((b as any).datetime);
            const bDuration = durationByService.get((b as any).service_id) ?? duration;
            const bEnd = addMinutes(bStart, bDuration);
            if (start < bEnd && bStart < end) {
              messages.push({
                role: "tool",
                name: toolName,
                tool_call_id: tc.id,
                content: JSON.stringify({ ok: false, reason: "overlap", overlapsWithBookingId: (b as any).id })
              });
              continue;
            }
          }

          const { data: booking, error } = await supabase
            .from("bookings")
            .insert({
              service_id: serviceId,
              customer_name: customerName,
              email,
              datetime: start.toISOString(),
              status: "confirmed"
            })
            .select("id,service_id,customer_name,email,datetime,status")
            .single();
          if (error) throw new Error(`Failed to create booking: ${error.message}`);

          const subject = `[BOOKING-2026] ${env.TEAM_SLUG}`;
          const html = bookingHtml(booking, svc);
          await sendResendEmail(env, email, subject, html);
          await sendResendEmail(env, env.OWNER_EMAIL, subject, html);

          messages.push({
            role: "tool",
            name: toolName,
            tool_call_id: tc.id,
            content: JSON.stringify({ ok: true, booking })
          });
          continue;
        }

        messages.push({
          role: "tool",
          name: toolName,
          tool_call_id: tc.id,
          content: JSON.stringify({ error: `Unknown tool: ${toolName}` })
        });
      }
    }

    throw new Error("LLM tool loop did not converge");
  } catch (err) {
    return json(500, { error: "Internal server error", details: { message: err instanceof Error ? err.message : String(err) } });
  }
});

