// Explicitly invoked development verification. Admin credentials never enter the
// frontend, child environment, files, output, Playwright traces or screenshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
const brand = JSON.parse(readFileSync("brand.config.json", "utf8"));
const expectedProject = process.argv[2];
const linkedProject = readFileSync("supabase/.temp/project-ref", "utf8").trim();
if (!expectedProject || expectedProject !== linkedProject) {
  console.error(
    "Supply the explicitly approved development project reference as the argument.",
  );
  process.exit(1);
}
const runId = randomUUID();
const clientEnv = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);
const url = clientEnv.VITE_SUPABASE_URL;
const key = clientEnv.VITE_SUPABASE_PUBLISHABLE_KEY;
assert.equal(
  new URL(url).hostname,
  `${linkedProject}.supabase.co`,
  "Client and linked project must match",
);
const options = { auth: { persistSession: false, autoRefreshToken: false } };
let admin, preview, browser;
let stage = "read CLI-managed credential";
const users = [];
const sessions = [];
let cleanupFailed = false;
const credentials = ["a", "b"].map((label) => ({
  email: `jus-verification-${runId}-${label}@example.com`,
  password: `Jus.!${randomBytes(24).toString("base64url")}`,
}));
try {
  const keysResult = spawnSync(
    "./node_modules/.bin/supabase",
    ["projects", "api-keys", "--remote", "--reveal", "--output", "json"],
    { encoding: "utf8", timeout: 30000 },
  );
  assert.equal(keysResult.status, 0);
  const keys = JSON.parse(keysResult.stdout);
  const adminKey = keys.find(
    (item) => item.name === "service_role" && item.type === "legacy",
  )?.api_key;
  assert.equal(typeof adminKey, "string");
  admin = createClient(url, adminKey, options);
  stage = "create disposable confirmed accounts";
  for (const credential of credentials) {
    const { data, error } = await admin.auth.admin.createUser({
      ...credential,
      email_confirm: true,
      app_metadata: { jus_verification_run: runId },
    });
    assert.equal(error, null);
    assert.ok(data.user?.id);
    users.push(data.user.id);
  }
  stage = "public-key direct API RLS tests";
  const result = spawnSync(process.execPath, ["scripts/test-rls.mjs"], {
    env: {
      ...process.env,
      SUPABASE_URL: url,
      SUPABASE_PUBLISHABLE_KEY: key,
      RLS_USER_A_EMAIL: credentials[0].email,
      RLS_USER_A_PASSWORD: credentials[0].password,
      RLS_USER_B_EMAIL: credentials[1].email,
      RLS_USER_B_PASSWORD: credentials[1].password,
    },
    encoding: "utf8",
    timeout: 90000,
  });
  // The child harness owns only fixed, redacted status messages; do not forward
  // stdout/stderr in case a dependency ever logs an auth response.
  assert.equal(result.status, 0);
  console.log(
    "PASS: live public-key RLS isolation, constraints, future-day rejection and revision conflicts.",
  );
  stage = "inspect public auth settings";
  const authSettingsResponse = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
  });
  assert.ok(authSettingsResponse.ok);
  const authSettings = await authSettingsResponse.json();
  console.log(
    JSON.stringify({
      authSettings: {
        emailEnabled: authSettings.external?.email,
        emailConfirmationRequired: authSettings.mailer_autoconfirm === false,
        signupDisabled: authSettings.disable_signup,
      },
    }),
  );
  stage = "start local production preview";
  const origin = "http://127.0.0.1:5173";
  // The admin key is deliberately absent from the child process environment.
  preview = spawn(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      "5173",
      "--strictPort",
    ],
    { stdio: "ignore", env: process.env },
  );
  let ready = false;
  for (let count = 0; count < 100; count++) {
    if (preview.exitCode !== null) break;
    try {
      if ((await fetch(origin)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* Preview still starting. */
    }
    await delay(100);
  }
  assert.ok(ready);
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: "Europe/London",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  stage = "first account sign-in and empty journal";
  async function signIn(credential) {
    await page.getByLabel("Email", { exact: true }).fill(credential.email);
    await page
      .getByLabel("Password", { exact: true })
      .fill(credential.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("heading", { name: brand.headline, exact: true })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, "/");
  }
  async function signOut() {
    await page
      .locator(".mobile-header")
      .getByRole("link", { name: "Sign out", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/sign-in");
    assert.equal(await page.locator(".day-grid").count(), 0);
  }
  await page.goto(origin);
  await signIn(credentials[0]);
  assert.equal(
    await page
      .locator(".day-tile.green, .day-tile.amber, .day-tile.red")
      .count(),
    0,
  );
  assert.equal(await page.locator(".demo-banner").count(), 0);
  stage = "save check-in against live Supabase";
  await page
    .getByRole("button", { name: "Check in today", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Amber An okay day", exact: true })
    .click();
  await page
    .getByLabel(/A little note/)
    .fill("Synthetic live verification reflection.");
  await page
    .getByRole("button", { name: "Save check-in", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Edit today’s entry", exact: true })
    .waitFor();
  stage = "session restore and note persistence on a deep route";
  await page
    .getByRole("navigation", { name: "Mobile journal", exact: true })
    .getByRole("link", { name: "Notes", exact: true })
    .click();
  assert.equal(new URL(page.url()).pathname, "/notes");
  await page.reload();
  await page
    .getByRole("heading", { name: "Your reflections.", exact: true })
    .waitFor();
  assert.equal(new URL(page.url()).pathname, "/notes");
  await page
    .getByRole("button", { name: /Synthetic live verification reflection/ })
    .click();
  assert.equal(
    await page.getByLabel(/A little note/).inputValue(),
    "Synthetic live verification reflection.",
  );
  await page.keyboard.press("Escape");
  stage = "second device reads saved entry";
  const secondContext = await browser.newContext({
    viewport: { width: 375, height: 812 },
    timezoneId: "America/Los_Angeles",
  });
  const secondPage = await secondContext.newPage();
  secondPage.setDefaultTimeout(15000);
  await secondPage.goto(origin);
  await secondPage
    .getByLabel("Email", { exact: true })
    .fill(credentials[0].email);
  await secondPage
    .getByLabel("Password", { exact: true })
    .fill(credentials[0].password);
  await secondPage
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await secondPage
    .getByRole("button", { name: "Edit today’s entry", exact: true })
    .click();
  assert.equal(
    await secondPage.getByLabel(/A little note/).inputValue(),
    "Synthetic live verification reflection.",
  );
  await secondPage.keyboard.press("Escape");
  const settings = await admin
    .from("journal_settings")
    .select("timezone")
    .eq("user_id", users[0])
    .single();
  assert.equal(settings.error, null);
  assert.equal(settings.data.timezone, "Europe/London");
  await secondContext.close();
  stage = "same-browser sign-out and second-account separation";
  await signOut();
  await page.goto(origin + "/notes");
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/sign-in");
  await signIn(credentials[1]);
  assert.equal(
    await page
      .locator(".day-tile.green, .day-tile.amber, .day-tile.red")
      .count(),
    0,
  );
  assert.ok(
    !(await page.locator("body").innerText()).includes(
      "Synthetic live verification reflection.",
    ),
  );
  await signOut();
  console.log(
    "PASS: mobile production UI sign-in, empty accounts, save, session restore, cross-device persistence, stable timezone, sign-out and account separation.",
  );
  stage = "live session refresh";
  const client = createClient(url, key, options);
  sessions.push(client);
  const login = await client.auth.signInWithPassword(credentials[0]);
  assert.equal(login.error, null);
  const refresh = await client.auth.refreshSession();
  assert.equal(refresh.error, null);
  assert.equal(refresh.data.user.id, users[0]);
  const rows = await client
    .from("mood_entries")
    .select("day")
    .eq("user_id", users[0]);
  assert.equal(rows.error, null);
  assert.equal(rows.data.length, 1);
  console.log("PASS: live access-token refresh preserves owner access.");
  stage = "inspect recovery callback redirect";
  const recovery = await admin.auth.admin.generateLink({
    type: "recovery",
    email: credentials[1].email,
    options: { redirectTo: origin + "/" },
  });
  assert.equal(recovery.error, null);
  const effectiveRedirect = recovery.data.properties.redirect_to;
  const callbackReady =
    effectiveRedirect === origin + "/" || effectiveRedirect === origin;
  console.log(
    JSON.stringify({
      recoveryRedirect: {
        requestedOrigin: origin,
        effectiveOrigin: new URL(effectiveRedirect).origin,
        matchesRequestedOrigin: callbackReady,
      },
    }),
  );
  if (callbackReady) {
    stage = "browser recovery link and password update";
    await page.goto(recovery.data.properties.action_link);
    await page
      .getByRole("heading", { name: "Choose a new password.", exact: true })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, "/reset-password");
    const newPassword = `Jus.!${randomBytes(24).toString("base64url")}`;
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page
      .getByRole("button", { name: "Save new password", exact: true })
      .click();
    await page
      .getByRole("heading", { name: brand.headline, exact: true })
      .waitFor();
    await signOut();
    const resetClient = createClient(url, key, options);
    sessions.push(resetClient);
    const rejectedOldPassword = await resetClient.auth.signInWithPassword(
      credentials[1],
    );
    assert.ok(rejectedOldPassword.error);
    const acceptedNewPassword = await resetClient.auth.signInWithPassword({
      email: credentials[1].email,
      password: newPassword,
    });
    assert.equal(acceptedNewPassword.error, null);
    console.log(
      "PASS: generated recovery link opens the password form; new password works and old password is rejected. Email delivery is not exercised.",
    );
  } else
    console.log(
      "PENDING: browser recovery requires approved local callback URL configuration; no remote auth settings changed.",
    );
  // A retained synthetic row lets account deletion verify the actual database cascade.
} catch {
  console.error(
    `FAIL: ${stage}. Credentials, journal contents and provider errors withheld.`,
  );
  console.error(`Disposable verification run: ${runId}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  preview?.kill("SIGTERM");
  for (const client of sessions) await client.auth.signOut({ scope: "local" });
  if (admin)
    for (const id of users) {
      const found = await admin.auth.admin.getUserById(id);
      if (
        found.error ||
        found.data.user?.app_metadata?.jus_verification_run !== runId
      ) {
        cleanupFailed = true;
        continue;
      }
      const removed = await admin.auth.admin.deleteUser(id);
      if (removed.error) cleanupFailed = true;
    }
  if (admin && users.length)
    for (const table of ["mood_entries", "journal_settings"]) {
      const result = await admin
        .from(table)
        .select("user_id", { count: "exact", head: true })
        .in("user_id", users);
      if (result.error || result.count !== 0) cleanupFailed = true;
    }
  if (cleanupFailed) {
    console.error(
      `FAIL: fixture cleanup for verification run ${runId}; inspect tagged disposable accounts.`,
    );
    process.exitCode = 1;
  } else if (users.length)
    console.log(
      "PASS: disposable accounts removed; entry and timezone cascades verified.",
    );
}
