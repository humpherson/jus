import { copyFile, mkdir, writeFile } from "node:fs/promises";

// GitHub Pages serves files rather than providing an SPA rewrite. Each known
// route gets the same public shell; private data is still fetched after auth.
const routes = [
  "trends",
  "notes",
  "ask",
  "sign-out",
  "sign-in",
  "sign-up",
  "forgot-password",
  "reset-password",
  "oauth/consent",
  "connections",
  "privacy",
  "support",
  "terms",
  "settings",
  "settings/password",
  "settings/delete-account",
];
for (const route of routes) {
  await mkdir(`dist/${route}`, { recursive: true });
  await copyFile("dist/index.html", `dist/${route}/index.html`);
}
// Unknown routes can still boot the router, with an HTTP 404 response.
await copyFile("dist/index.html", "dist/404.html");
await writeFile("dist/.nojekyll", "");
await writeFile("dist/CNAME", "poshgravy.com\n");
