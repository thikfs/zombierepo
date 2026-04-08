import { z } from "zod";
import { getEnv } from "../config/env.js";
import { addMinutes, assertValidIsoDateTime, parseIsoDateOnly, toIsoNoMs } from "../lib/dateTime.js";
import { HttpError } from "../lib/http.js";
import { createBooking, getAgentSettings, getBookingsByDate, getServices, isBookingSlotAvailable } from "../db/repository.js";
import { sendBookingEmail } from "../services/email/resend.js";
import type { BookingRow, CreateBookingInput } from "../types/db.js";

export type ToolResult = unknown;

export type ToolContext = {
  // reserved for future: auth, request metadata, etc.
};

const checkAvailabilityArgs = z.object({
  date: z.string().min(1),
  service_id: z.string().min(1)
});

const createBookingArgs = z.object({
  service_id: z.string().min(1),
  customer_name: z.string().min(1),
  email: z.string().email(),
  datetime: z.string().min(1)
});

const getBusinessInfoArgs = z.object({});

export function getToolDefinitions() {
  return [
    {
      name: "check_availability",
      description:
        "Check free time slots for a given date and service_id. Returns available start times (ISO) that do not overlap existing bookings.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "Date in YYYY-MM-DD format" },
          service_id: { type: "string", description: "Service ID (UUID)" }
        },
        required: ["date", "service_id"],
        additionalProperties: false
      }
    },
    {
      name: "create_booking",
      description:
        "Create a booking if the slot is available. Validates overlap strictly. Sends confirmation email to customer and owner.",
      parameters: {
        type: "object",
        properties: {
          service_id: { type: "string" },
          customer_name: { type: "string" },
          email: { type: "string" },
          datetime: { type: "string", description: "Start datetime as ISO string" }
        },
        required: ["service_id", "customer_name", "email", "datetime"],
        additionalProperties: false
      }
    },
    {
      name: "get_business_info",
      description: "Return services list and system prompt context.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      }
    }
  ] as const;
}

function parseTimeHHMM(s: string): { hh: number; mm: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) throw new HttpError(500, "Invalid business hours configuration");
  return { hh: Number(m[1]), mm: Number(m[2]) };
}

function buildUtcDateTime(date: { y: number; m: number; d: number }, hh: number, mm: number): Date {
  return new Date(Date.UTC(date.y, date.m - 1, date.d, hh, mm, 0, 0));
}

export async function runTool(name: string, args: unknown, _ctx: ToolContext): Promise<ToolResult> {
  if (name === "check_availability") {
    const env = getEnv();
    const parsed = checkAvailabilityArgs.parse(args);
    const day = parseIsoDateOnly(parsed.date);

    const services = await getServices();
    const service = services.find((s) => s.id === parsed.service_id);
    if (!service) throw new HttpError(400, "Unknown service_id");
    const durationByServiceId = new Map(services.map((s) => [s.id, s.duration]));

    const { hh: startH, mm: startM } = parseTimeHHMM(env.BUSINESS_HOURS_START);
    const { hh: endH, mm: endM } = parseTimeHHMM(env.BUSINESS_HOURS_END);

    const dayStart = buildUtcDateTime(day, startH, startM);
    const dayEnd = buildUtcDateTime(day, endH, endM);

    const step = env.AVAILABILITY_STEP_MINUTES;
    const duration = service.duration;

    // Pull all bookings for the date to reduce DB round-trips.
    const bookings = await getBookingsByDate(parsed.date);
    const nonCancelled = bookings.filter((b) => b.status !== "cancelled");

    const slots: { start: string; end: string }[] = [];
    for (let cursor = new Date(dayStart); addMinutes(cursor, duration) <= dayEnd; cursor = addMinutes(cursor, step)) {
      const slotStart = cursor;
      const slotEnd = addMinutes(cursor, duration);

      let overlaps = false;
      for (const b of nonCancelled) {
        const bStart = assertValidIsoDateTime(b.datetime);
        const bDuration = durationByServiceId.get(b.service_id) ?? duration;
        const bEnd = addMinutes(bStart, bDuration);
        if (slotStart < bEnd && bStart < slotEnd) {
          overlaps = true;
          break;
        }
      }

      if (!overlaps) slots.push({ start: toIsoNoMs(slotStart), end: toIsoNoMs(slotEnd) });
    }

    return {
      date: parsed.date,
      service: { id: service.id, name: service.name, duration: service.duration, price: service.price },
      timezone: env.BUSINESS_TIMEZONE,
      slots
    };
  }

  if (name === "create_booking") {
    const parsed = createBookingArgs.parse(args);

    const availability = await isBookingSlotAvailable({ serviceId: parsed.service_id, datetimeIso: parsed.datetime });
    if (!availability.ok) {
      return {
        reason: "overlap",
        ...availability
      };
    }

    const bookingInput: CreateBookingInput = {
      serviceId: parsed.service_id,
      customerName: parsed.customer_name,
      email: parsed.email,
      datetime: new Date(parsed.datetime).toISOString()
    };

    const booking = await createBooking(bookingInput);
    const services = await getServices();
    const service = services.find((s) => s.id === booking.service_id) ?? null;

    await sendBookingEmail({ booking, service });

    return { ok: true, booking };
  }

  if (name === "get_business_info") {
    getBusinessInfoArgs.parse(args);
    const [services, settings] = await Promise.all([getServices(), getAgentSettings()]);
    return {
      services,
      agent: settings
    };
  }

  throw new HttpError(400, `Unknown tool: ${name}`);
}

