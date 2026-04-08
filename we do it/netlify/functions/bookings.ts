import { z } from "zod";
import { createBooking, getBookingsByDate, getServices } from "../../src/db/repository.js";
import { parseJson } from "../../src/lib/http.js";
import { sendBookingEmail } from "../../src/services/email/resend.js";
import { requireMethod, withHandler } from "./_shared.js";

const createSchema = z.object({
  serviceId: z.string().min(1),
  customerName: z.string().min(1),
  email: z.string().email(),
  datetime: z.string().min(1)
});

export const handler = withHandler(async (event) => {
  requireMethod(event, ["GET", "POST", "OPTIONS"]);
  if (event.httpMethod === "OPTIONS") return new Response(null, { status: 204 });

  if (event.httpMethod === "GET") {
    const date = event.queryStringParameters?.date;
    if (!date) {
      return new Response(JSON.stringify({ error: "Missing required query param: date (YYYY-MM-DD)" }), {
        status: 400,
        headers: { "content-type": "application/json; charset=utf-8" }
      });
    }
    const bookings = await getBookingsByDate(date);
    return new Response(JSON.stringify({ date, bookings }), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" }
    });
  }

  const req = new Request("http://local/bookings", {
    method: "POST",
    headers: { "content-type": event.headers["content-type"] || "application/json" },
    body: event.body ?? ""
  });
  const json = await parseJson<unknown>(req);
  const body = createSchema.parse(json);

  const booking = await createBooking({
    serviceId: body.serviceId,
    customerName: body.customerName,
    email: body.email,
    datetime: new Date(body.datetime).toISOString()
  });

  const services = await getServices();
  const service = services.find((s) => s.id === booking.service_id) ?? null;
  await sendBookingEmail({ booking, service });

  return new Response(JSON.stringify({ booking }), {
    status: 201,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}, { cors: true });

