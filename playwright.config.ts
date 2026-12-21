import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:5173", trace: "retain-on-failure" },
  webServer: [
    {
      command: "npm run preview -- --host 127.0.0.1 --port 5174 --strictPort",
      url: "http://127.0.0.1:5174",
      reuseExistingServer: false,
    },
    {
      command: "npm run dev:demo -- --host 127.0.0.1 --strictPort",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: false,
    },
    ...(existsSync("prototype-preview/index.html")
      ? [
          {
            command:
              "python3 -m http.server 8080 --bind 127.0.0.1 --directory prototype-preview",
            url: "http://127.0.0.1:8080",
            reuseExistingServer: false,
          },
        ]
      : []),
  ],
});
