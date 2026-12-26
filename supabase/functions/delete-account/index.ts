import { createClient } from "@supabase/supabase-js";
import { createDeleteAccountHandler } from "../../../account/delete.ts";

const runtime = (
  globalThis as unknown as {
    Deno: {
      env: { get: (key: string) => string | undefined };
      serve: (handler: (request: Request) => Promise<Response>) => void;
    };
  }
).Deno;
function required(name: string) {
  const value = runtime.env.get(name);
  if (!value) throw new Error("Account function configuration is incomplete.");
  return value;
}
const url = required("SUPABASE_URL"),
  key = required("SUPABASE_ANON_KEY"),
  siteUrl = required("JUS_SITE_URL");
if (
  new URL(url).protocol !== "https:" ||
  new URL(siteUrl).protocol !== "https:"
)
  throw new Error("HTTPS required.");
const options = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};
runtime.serve(
  createDeleteAccountHandler({
    siteUrl,
    caller: () => createClient(url, key, options),
    reauthenticate: () => createClient(url, key, options),
    admin: () =>
      createClient(url, required("SUPABASE_SERVICE_ROLE_KEY"), options),
  }),
);
