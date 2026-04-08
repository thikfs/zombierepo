import { Resend } from "resend";
import { getEnv } from "../../config/env.js";
import type { BookingRow, ServiceRow } from "../../types/db.js";
import { HttpError } from "../../lib/http.js";

export type BookingEmailContext = {
  booking: BookingRow;
  service?: ServiceRow | null;
};

function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function bookingHtml(ctx: BookingEmailContext): string {
  const { booking, service } = ctx;
  const when = new Date(booking.datetime).toISOString();
  const serviceName = service?.name ?? booking.service_id;
  const duration = service?.duration ? `${service.duration} min` : "";
  const price = service?.price != null ? `$${service.price}` : "";

  return `
  <div style="font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial;">
    <h2 style="margin:0 0 12px 0;">Booking confirmed</h2>
    <p style="margin:0 0 16px 0;">Hi ${escapeHtml(booking.customer_name)}, your appointment is confirmed.</p>
    <table style="border-collapse:collapse; width:100%; max-width:640px;">
      <tr><td style="padding:8px 0; color:#555;">Service</td><td style="padding:8px 0;"><strong>${escapeHtml(
        serviceName
      )}</strong></td></tr>
      <tr><td style="padding:8px 0; color:#555;">When (UTC)</td><td style="padding:8px 0;"><strong>${escapeHtml(
        when
      )}</strong></td></tr>
      <tr><td style="padding:8px 0; color:#555;">Duration</td><td style="padding:8px 0;">${escapeHtml(duration)}</td></tr>
      <tr><td style="padding:8px 0; color:#555;">Price</td><td style="padding:8px 0;">${escapeHtml(price)}</td></tr>
      <tr><td style="padding:8px 0; color:#555;">Booking ID</td><td style="padding:8px 0;">${escapeHtml(booking.id)}</td></tr>
    </table>
    <p style="margin:16px 0 0 0; color:#666; font-size:12px;">
      If you did not request this booking, please reply to this email.
    </p>
  </div>
  `.trim();
}

export async function sendBookingEmail(ctx: BookingEmailContext): Promise<void> {
  const env = getEnv();
  const resend = new Resend(env.RESEND_API_KEY);

  const subject = `[BOOKING-2026] ${env.TEAM_SLUG}`;
  const html = bookingHtml(ctx);

  const toCustomer = ctx.booking.email;
  const toOwner = env.OWNER_EMAIL;
  const from = env.FROM_EMAIL;

  const send = async (to: string) => {
    const { error } = await resend.emails.send({
      from: `${env.TEAM_SLUG} <${from}>`,
      to,
      subject,
      html
    });
    if (error) throw new HttpError(502, "Failed to send email", { provider: "resend", message: error.message });
  };

  // Send to customer and owner (separately for deliverability and privacy).
  await send(toCustomer);
  await send(toOwner);
}

