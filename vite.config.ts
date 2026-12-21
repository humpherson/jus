import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { publicConfig } from "./src/data/config";
import { contentSecurityPolicy, securityHeaders } from "./security-policy";
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  // Reject invalid/privileged configuration before Vite can embed it into an artifact.
  if (
    command === "build" &&
    env.VITE_SUPABASE_PUBLISHABLE_KEY &&
    !env.VITE_SUPABASE_PUBLISHABLE_KEY.includes("YOUR-") &&
    !publicConfig(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)
  ) {
    throw new Error(
      "Invalid Supabase public configuration. Supply an HTTPS URL and a publishable or anon key.",
    );
  }
  return {
    plugins: [
      {
        name: "jus-security-policy",
        apply: "build",
        transformIndexHtml: {
          order: "post",
          handler: () => [
            {
              tag: "meta",
              attrs: {
                "http-equiv": "Content-Security-Policy",
                content: contentSecurityPolicy(env.VITE_SUPABASE_URL),
              },
              injectTo: "head-prepend",
            },
            {
              tag: "meta",
              attrs: { name: "referrer", content: "no-referrer" },
              injectTo: "head-prepend",
            },
          ],
        },
      },
    ],
    preview: { headers: securityHeaders(env.VITE_SUPABASE_URL) },
    optimizeDeps: { entries: ["index.html"] },
    build: {
      rollupOptions: {
        output: { manualChunks: { supabase: ["@supabase/supabase-js"] } },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./tests/setup.ts"],
      include: ["tests/**/*.test.{ts,tsx}"],
      restoreMocks: true,
    },
  };
});
