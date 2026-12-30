import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { createAskHandler } from "../../../ask/handler.ts";

const runtime = globalThis as unknown as {
  Deno: {
    env: { get: (name: string) => string | undefined };
    serve: (handler: (request: Request) => Promise<Response>) => void;
  };
  EdgeRuntime: { waitUntil: (job: Promise<void>) => void };
};
const env = runtime.Deno.env;
function required(name: string) {
  const value = env.get(name);
  if (!value) throw new Error("Ask jus. configuration is incomplete");
  return value;
}
const url = required("SUPABASE_URL"),
  key = required("SUPABASE_ANON_KEY"),
  siteUrl = required("JUS_SITE_URL");
if (
  new URL(url).protocol !== "https:" ||
  new URL(siteUrl).protocol !== "https:"
)
  throw new Error("HTTPS required");
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
// The accounting formula is pinned to this model's $2/$10 per-million rates.
// Model changes require updating and reviewing pricing/reservation limits too.
const model = env.get("JUS_ASK_MODEL") ?? "gpt-6.2-sol";
if (model !== "gpt-6.2-sol")
  throw new Error("Review Ask jus. pricing before changing models");
runtime.Deno.serve(
  createAskHandler({
    enabled: env.get("JUS_ASK_ENABLED") === "true",
    // Enable paid generation separately, only after owner review. Both flags
    // default off; disabling generation leaves saved-view refresh available.
    generationReady: env.get("JUS_ASK_GENERATION_ENABLED") === "true",
    siteUrl,
    model,
    caller: (token) =>
      createClient(url, key, {
        ...options,
        global: { headers: { Authorization: `Bearer ${token}` } },
      }),
    admin: () =>
      createClient(url, required("SUPABASE_SERVICE_ROLE_KEY"), options),
    openai: () =>
      new OpenAI({ apiKey: required("OPENAI_API_KEY"), maxRetries: 0 }),
    waitUntil: (job) => runtime.EdgeRuntime.waitUntil(job),
  }),
);
