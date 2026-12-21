import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./config";
export const isDemo = import.meta.env.MODE === "demo";
export function configuredClient() {
  if (isDemo) return null;
  const config = publicConfig(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  );
  return config ? createClient(config.url, config.key) : null;
}
