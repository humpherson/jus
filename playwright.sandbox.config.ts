import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig(base, {
  testMatch: [
    "ask.spec.ts",
    "ask-batch.spec.ts",
    "ask-sandbox.spec.ts",
    "ask-preview.spec.ts",
    "ask-studio.spec.ts",
  ],
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
});
