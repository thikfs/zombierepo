import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "../config/env.js";

export type SupabaseClientKind = "anon" | "service";

function create(kind: SupabaseClientKind, accessToken?: string): SupabaseClient {
  const env = getEnv();
  const key = kind === "service" ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_ANON_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for service client operations");
  }

  return createClient(env.SUPABASE_URL, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    },
    global: accessToken
      ? {
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      : undefined
  });
}

export function getAnonSupabase(accessToken?: string) {
  return create("anon", accessToken);
}

export function getServiceSupabase() {
  return create("service");
}

