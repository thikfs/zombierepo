# BookingAgent Pro (Backend)

Production-ready, frontend-agnostic backend for an AI-powered appointment system.

## Quick start

1. Install deps

```bash
npm install
```

2. Create `.env` (Netlify uses environment variables; for local `netlify dev` you can use a `.env` file)

Required:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (recommended for server-side booking/email tool actions)
- `OPENAI_API_KEY`
- `RESEND_API_KEY`
- `TEAM_SLUG`
- `OWNER_EMAIL`
- `FROM_EMAIL` (must be a Resend-verified sender)

Optional:
- `OPENAI_BASE_URL` (for OpenAI-compatible providers)
- `OPENAI_MODEL` (default: `gpt-4o-mini`)
- `BUSINESS_TIMEZONE` (default: `UTC`)
- `BUSINESS_HOURS_START` (default: `09:00`)
- `BUSINESS_HOURS_END` (default: `17:00`)
- `AVAILABILITY_STEP_MINUTES` (default: `15`)
- `CHAT_RATE_LIMIT_MAX` (default: `20`)
- `CHAT_RATE_LIMIT_WINDOW_MS` (default: `60000`)

3. Run locally

```bash
npm run dev
```

## API

- `POST /api/chat` body: `{ "sessionId": "string", "message": "string" }`
- `GET /api/services`
- `GET /api/bookings?date=YYYY-MM-DD`
- `POST /api/bookings` body: `{ "serviceId": "uuid", "customerName": "string", "email": "string", "datetime": "ISO string" }`

## Supabase Edge Function

Alternative chat handler is in `supabase/functions/chat-handler/index.ts`.

