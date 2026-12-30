import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { publicConfig } from "./src/data/config";
import {
  contentSecurityPolicy,
  securityHeaders,
  interpreterPolicy,
} from "./security-policy";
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
        name: "jus-preview-headers",
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const sandbox = req.url?.split("?")[0] === "/ask-sandbox.html";
            for (const [name, value] of Object.entries(
              securityHeaders(env.VITE_SUPABASE_URL, sandbox),
            ))
              res.setHeader(name, value);
            if (req.url?.match(/^\/assets\/ask-worker-[\w-]+\.js(?:\?|$)/))
              res.setHeader("Content-Security-Policy", interpreterPolicy);
            next();
          });
        },
      },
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
    preview: {},
    worker: { format: "es" },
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
