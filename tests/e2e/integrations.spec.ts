import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { e2eEnvironment } from "../../e2e-config";

const origin = "http://127.0.0.1:5174";
const clientId = "10000000-0000-4000-8000-000000000001";
const userId = "00000000-0000-4000-8000-000000000001";
const callback = "https://chatgpt.com/jus-test-callback";

async function mockAccount(page: Page, alreadyApproved = false) {
  const calls: {
    path: string;
    body: unknown;
    method: string;
    clientId: string | null;
  }[] = [];
  const user = {
    id: userId,
    aud: "authenticated",
    role: "authenticated",
    email: "fixture@example.invalid",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  };
  // Synthetic session for an intercepted API, never a usable account token.
  const encode = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`;
  await page.route(`${e2eEnvironment.VITE_SUPABASE_URL}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const raw = route.request().postData();
    calls.push({
      path,
      body: raw ? JSON.parse(raw) : null,
      method: route.request().method(),
      clientId: new URL(route.request().url()).searchParams.get("client_id"),
    });
    let data: unknown;
    if (path === "/auth/v1/token")
      data = {
        access_token: token,
        refresh_token: "fixture-only",
        token_type: "bearer",
        expires_in: 3600,
        user,
      };
    else if (path === "/auth/v1/user") data = user;
    else if (path.endsWith("/consent"))
      data = { redirect_url: `${callback}?error=access_denied&state=fixture` };
    else if (path.includes("/oauth/authorizations/"))
      data = alreadyApproved
        ? { redirect_url: `${callback}?code=fixture&state=fixture` }
        : {
            authorization_id: "browser-fixture",
            client: { id: clientId, name: "jus. ChatGPT" },
            redirect_uri: callback,
          };
    else if (path.endsWith("/mcp_clients")) {
      const client = {
        client_id: clientId,
        name: "jus. ChatGPT",
        enabled: true,
        redirect_uris: [callback],
      };
      data = alreadyApproved ? [client] : client;
    } else if (path.endsWith("/mcp_connections"))
      data = [
        {
          client_id: clientId,
          active: true,
          connected_at: "2026-12-20T12:00:00Z",
        },
      ];
    else if (path.endsWith("/get_or_create_journal_timezone"))
      data = "Europe/London";
    else data = null;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  await page.route(`${callback}**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Fixture callback</title><h1>Returned to ChatGPT</h1>",
    }),
  );
  return calls;
}

async function signIn(page: Page) {
  await page
    .getByLabel("Email", { exact: true })
    .fill("fixture@example.invalid");
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

for (const width of [320, 390, 1440]) {
  test(`OAuth handoff and explicit denial at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await mockAccount(page);
    await page.goto(
      `${origin}/oauth/consent/?authorization_id=browser-fixture&next=https://evil.invalid`,
    );
    await expect(page).toHaveURL(
      /\/sign-in\?authorization_id=browser-fixture$/,
    );
    await signIn(page);
    await expect(
      page.getByRole("heading", { name: "Connect jus. to ChatGPT" }),
    ).toBeVisible();
    const allow = page.getByRole("button", { name: "Allow connection" });
    await expect(allow).toBeDisabled();
    const back = page.getByRole("button", { name: "Back", exact: true });
    await expect(back).toBeVisible();
    expect(await back.evaluate((node) => node.closest(".card") === null)).toBe(
      true,
    );
    const permissions = page.getByRole("list");
    await expect(permissions.getByRole("listitem")).toHaveCount(3);
    expect(
      await permissions.evaluate(
        (node) => getComputedStyle(node).listStyleType,
      ),
    ).toBe("disc");
    await page.getByRole("checkbox").check();
    await expect(allow).toBeEnabled();
    const deny = page.getByRole("button", { name: "Deny connection" });
    const allowBox = (await allow.boundingBox())!,
      denyBox = (await deny.boundingBox())!;
    expect(allowBox.height).toBeGreaterThanOrEqual(48);
    expect(Math.abs(allowBox.height - denyBox.height)).toBeLessThan(1);
    expect(Math.abs(allowBox.width - denyBox.width)).toBeLessThan(1);
    expect(
      calls.some(
        (c) => c.path.endsWith("/mcp_connect") || c.path.endsWith("/consent"),
      ),
    ).toBe(false);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/consent-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Deny connection" }).click();
    await expect(page).toHaveURL(
      /chatgpt\.com\/jus-test-callback\?error=access_denied/,
    );
    expect(calls.find((c) => c.path.endsWith("/consent"))?.body).toEqual({
      action: "deny",
    });
    expect(calls.some((c) => c.path.endsWith("/mcp_connect"))).toBe(false);
  });
}

test("an existing OAuth grant still requires fresh journal consent before reconnecting", async ({
  page,
}) => {
  const calls = await mockAccount(page, true);
  await page.goto(`${origin}/oauth/consent?authorization_id=browser-fixture`);
  await signIn(page);
  await expect(
    page.getByRole("button", { name: "Allow connection" }),
  ).toBeDisabled();
  expect(calls.some((c) => c.path.endsWith("/mcp_connect"))).toBe(false);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Allow connection" }).click();
  await expect(page).toHaveURL(/chatgpt\.com\/jus-test-callback\?code=fixture/);
  expect(calls.filter((c) => c.path.endsWith("/mcp_connect"))).toHaveLength(1);
});

for (const width of [320, 390, 1440]) {
  test(`Connections uses the content-page layout and can disconnect at ${width}px`, async ({
    page,
  }) => {
    const calls = await mockAccount(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/connections/`);
    await expect(page).toHaveURL(/\/sign-in\?return_to=connections$/);
    await signIn(page);
    await expect(
      page.getByRole("heading", { name: "Connections", level: 1 }),
    ).toBeVisible();
    const back = page.getByRole("link", { name: "Back to Settings" });
    await expect(back).toHaveAttribute("href", "/settings");
    expect(await back.evaluate((node) => node.closest(".card") === null)).toBe(
      true,
    );
    await expect(page.locator(".info-card .brand")).toHaveAttribute(
      "href",
      "/",
    );
    await expect(
      page
        .locator(".info-card")
        .getByRole("link", { name: "Privacy", exact: true }),
    ).toHaveCount(0);
    const connection = page.getByRole("region", { name: "jus. for ChatGPT" });
    await expect(connection.getByText("Connected 20/12/2026")).toBeVisible();
    const disconnect = page.getByRole("button", { name: "Disconnect ChatGPT" });
    expect((await disconnect.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/connections-${width}.png`,
      fullPage: true,
    });
    await disconnect.click();
    await expect(
      page.getByText("No apps have access to your journal."),
    ).toBeVisible();
    expect(calls.find((c) => c.path.endsWith("/mcp_disconnect"))?.body).toEqual(
      { p_client_id: clientId },
    );
    await expect(
      page.getByText(/If this account still appears in ChatGPT/),
    ).toBeVisible();
    const openChatGPT = page.getByRole("link", {
      name: "Open jus. in ChatGPT",
    });
    await expect(openChatGPT).toHaveAttribute("target", "_blank");
    await expect(openChatGPT).toHaveAttribute("rel", "noopener noreferrer");
    await expect(openChatGPT).toHaveAttribute(
      "href",
      "https://chatgpt.com/plugins/plugin_asdk_app_6b2ccb9251648191b3274ff312c42e96",
    );
    await expect
      .poll(
        () => calls.find((c) => c.path.endsWith("/user/oauth/grants"))?.method,
      )
      .toBe("DELETE");
    expect(
      calls.find((c) => c.path.endsWith("/user/oauth/grants"))?.clientId,
    ).toBe(clientId);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/disconnected-${width}.png`,
      fullPage: true,
    });
    await expect(disconnect).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(/\/settings$/);
  });
}

test("public privacy and support pages load without a session", async ({
  page,
}) => {
  for (const path of ["privacy", "support"]) {
    await page.goto(`${origin}/${path}/`);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.getByRole("note")).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
  }
});

for (const width of [320, 390, 1440]) {
  test(`built MCP card bridge confirms only after a click at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const generated = await readFile(
      "supabase/functions/jus-mcp/widget.generated.ts",
      "utf8",
    );
    const html = JSON.parse(
      generated
        .slice(generated.indexOf("export default ") + 15)
        .trim()
        .replace(/;$/, ""),
    );
    // A local protocol host exercises the production card and actual Apps SDK.
    await page.route("**/__card-fixture", (r) =>
      r.fulfill({ contentType: "text/html", body: html }),
    );
    await page.route("**/__host-fixture", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html lang=en><title>Local MCP host</title><body></body></html>",
      }),
    );
    await page.goto("http://127.0.0.1:5173/__host-fixture");
    await page.evaluate(() => {
      const calls: unknown[] = [];
      Reflect.set(window, "fixtureCalls", calls);
      window.addEventListener("message", (e) => {
        const frame = document.querySelector("iframe");
        if (e.source !== frame?.contentWindow) return;
        const message = e.data;
        const send = (value: unknown) =>
          frame.contentWindow!.postMessage(value, "*");
        if (message.method === "ui/initialize")
          send({
            jsonrpc: "2.0",
            id: message.id,
            result: {
              protocolVersion: message.params.protocolVersion,
              hostInfo: { name: "local-fixture", version: "1" },
              hostCapabilities: { serverTools: {} },
              hostContext: { theme: "light", displayMode: "inline" },
            },
          });
        if (message.method === "ui/notifications/initialized")
          send({
            jsonrpc: "2.0",
            method: "ui/notifications/tool-result",
            params: {
              content: [],
              structuredContent: {
                result: {
                  action: "create",
                  day: "2026-12-22",
                  mood: "amber",
                  note: '<img src=x onerror="alert(1)">',
                  timezone: "Europe/London",
                },
              },
              _meta: { approval_ticket: "fixture-ticket" },
            },
          });
        if (message.method === "tools/call") {
          calls.push(message.params);
          send({
            jsonrpc: "2.0",
            id: message.id,
            result: {
              content: [],
              structuredContent: {
                result: {
                  status: "saved",
                  action: "create",
                  day: "2026-12-22",
                  revision: 1,
                },
              },
            },
          });
        }
      });
      const frame = document.createElement("iframe");
      frame.src = "/__card-fixture";
      frame.title = "Review journal change";
      frame.style.cssText = "width:100%;height:850px;border:0";
      document.body.style.margin = "0";
      document.body.append(frame);
    });
    const card = page.frameLocator("iframe");
    await expect(
      card.getByRole("button", { name: "Confirm save" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => Reflect.get(window, "fixtureCalls")),
    ).toEqual([]);
    await expect(card.locator("img")).toHaveCount(0);
    expect(
      (
        await new AxeBuilder({ page })
          .withRules(["color-contrast", "button-name", "label"])
          .analyze()
      ).violations.map((v) => v.id),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/mcp-card-${width}.png`,
      fullPage: true,
    });
    await card.getByRole("button", { name: "Confirm save" }).click();
    await expect(card.getByRole("status")).toHaveText("Your change is saved.");
    expect(
      await page.evaluate(() => Reflect.get(window, "fixtureCalls")),
    ).toMatchObject([
      { name: "confirm_change", arguments: { ticket: "fixture-ticket" } },
    ]);
  });
}

for (const previous of [`${origin}/settings`, `${callback}?from=back`]) {
  test(`consent Back returns to ${new URL(previous).pathname} without approving or denying`, async ({
    page,
  }) => {
    const calls = await mockAccount(page);
    await page.goto(`${origin}/sign-in?return_to=connections`);
    await signIn(page);
    await expect(
      page.getByRole("heading", { name: "Connections", exact: true }),
    ).toBeVisible();
    await page.goto(previous);
    await page.goto(`${origin}/oauth/consent?authorization_id=browser-fixture`);
    await expect(
      page.getByRole("button", { name: "Allow connection" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(previous);
    expect(
      calls.some(
        (c) => c.path.endsWith("/mcp_connect") || c.path.endsWith("/consent"),
      ),
    ).toBe(false);
  });
}
