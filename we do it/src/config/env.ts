import { z } from "zod";

const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_BASE_URL: z.string().url().optional(),
  OPENAI_MODEL: z.string().min(1).default("gpt-4o-mini"),
  RESEND_API_KEY: z.string().min(1),
  TEAM_SLUG: z.string().min(1),
  OWNER_EMAIL: z.string().email(),
  FROM_EMAIL: z.string().email(),

  BUSINESS_TIMEZONE: z.string().min(1).default("UTC"),
  BUSINESS_HOURS_START: z.string().regex(/^\d{2}:\d{2}$/).default("09:00"),
  BUSINESS_HOURS_END: z.string().regex(/^\d{2}:\d{2}$/).default("17:00"),
  AVAILABILITY_STEP_MINUTES: z.coerce.number().int().min(5).max(120).default(15),

  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(20),
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(60 * 60 * 1000).default(60_000)
});

let cached: Env | null = null;

export type Env = z.infer<typeof envSchema>;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const pretty = JSON.stringify(parsed.error.flatten().fieldErrors, null, 2);
    throw new Error(`Invalid environment variables:\n${pretty}`);
  }
  cached = parsed.data;
  return cached;
}

