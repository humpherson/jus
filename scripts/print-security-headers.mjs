import { loadEnv } from "vite";
import { securityHeaders } from "../security-policy.ts";

const env = loadEnv("production", process.cwd(), "VITE_");
if (!env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL.includes("YOUR-PROJECT")) {
  throw new Error(
    "Set VITE_SUPABASE_URL for the intended deployment before generating headers.",
  );
}
// No keys, auth tokens or private data appear in this configuration.
process.stdout.write(
  `${JSON.stringify(securityHeaders(env.VITE_SUPABASE_URL), null, 2)}\n`,
);
