import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { e2eEnvironment } from "../../e2e-config";
const origin = "http://127.0.0.1:5174";
async function account(page: Page, connection = { active: true }) {
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: "a-long-account-name.for.layout-checks@example.invalid",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  };
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`;
  const calls: {
    path: string;
    method: string;
    body: Record<string, unknown> | null;
  }[] = [];
  await page.route(`${e2eEnvironment.VITE_SUPABASE_URL}/**`, async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    const body = request.postData() ? JSON.parse(request.postData()!) : null;
    calls.push({ path, method: request.method(), body });
    let data: unknown = null;
    if (path === "/auth/v1/token")
      data = {
        access_token: token,
        refresh_token: "fixture-only",
        expires_in: 3600,
        token_type: "bearer",
        user,
      };
    if (path === "/auth/v1/user") data = user;
    if (path.endsWith("/get_or_create_journal_timezone"))
      data = "Europe/London";
    if (path.endsWith("/mcp_connections"))
      data = connection.active ? [{ client_id: "chatgpt" }] : [];
    if (path.endsWith("/mood_entries"))
      data =
        new URL(request.url()).searchParams.get("limit") === "500"
          ? [
              {
                day: "2026-12-26",
                mood: "amber",
                note: '=HYPERLINK("fixture")\n🌿',
              },
            ]
          : [];
    if (path.endsWith("/delete-account"))
      data = { message: "Account deleted." };
    if (path.endsWith("/ask-jus"))
      data = { consent: null, threads: [], views: [], remainingTurns: 5 };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  await page.goto(`${origin}/sign-in`);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("fixture-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your days, in colour." }),
  ).toBeVisible();
  return calls;
}
for (const width of [320, 390, 768, 1100, 1440]) {
  test(`Settings navigation, private export and accessibility at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await account(page);
    if (width < 681) {
      await expect(page.locator(".bottom-nav .nav-item")).toHaveCount(4);
      await expect(
        page.locator(".mobile-header").getByRole("link", { name: "Sign out" }),
      ).toHaveCount(0);
    }
    await page
      .getByRole("link", { name: "Settings", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(
      page.getByText("a-long-account-name.for.layout-checks@example.invalid"),
    ).toBeVisible();
    await expect(page.getByText("Europe/London")).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Account actions" })
        .getByRole("link", { name: "Sign out", exact: true }),
    ).toBeVisible();
    await expect(page.locator('.sidebar a[href="/settings"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.locator('.bottom-nav [aria-current="page"]')).toHaveCount(
      0,
    );
    if (width < 681)
      await expect(
        page.locator(".mobile-header").getByRole("link", { name: "Settings" }),
      ).toHaveAttribute("aria-current", "page");
    const panels = page.locator(".settings-grid > .card");
    await expect(panels).toHaveCount(6);
    await expect(
      page.getByRole("link", { name: "Connections", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Connect to ChatGPT" }),
    ).toHaveCount(0);
    const connections = await panels.nth(1).boundingBox(),
      downloadCard = await panels.nth(2).boundingBox();
    expect(connections).not.toBeNull();
    expect(downloadCard).not.toBeNull();
    if (width >= 1100) {
      expect(Math.abs(connections!.y - downloadCard!.y)).toBeLessThan(2);
      expect(Math.abs(connections!.height - downloadCard!.height)).toBeLessThan(
        2,
      );
      const information = await panels.nth(3).boundingBox(),
        actions = await panels.nth(4).boundingBox();
      expect(Math.abs(information!.height - actions!.height)).toBeLessThan(2);
    } else expect(downloadCard!.y).toBeGreaterThan(connections!.y);
    const format = page.getByLabel("File format");
    const selectBox = (await format.boundingBox())!;
    const caret = (await page
      .locator(".settings-select-chevron")
      .boundingBox())!;
    const connectionRow = page.getByRole("link", {
      name: "Connections",
      exact: true,
    });
    const rowBox = (await connectionRow.boundingBox())!;
    const rowCaret = (await connectionRow
      .locator(".settings-row-arrow")
      .boundingBox())!;
    expect(
      Math.abs(
        selectBox.x +
          selectBox.width -
          caret.x -
          caret.width -
          (rowBox.x + rowBox.width - rowCaret.x - rowCaret.width),
      ),
    ).toBeLessThan(1);
    expect(
      Math.abs(caret.y + caret.height / 2 - selectBox.y - selectBox.height / 2),
    ).toBeLessThan(1);
    await format.selectOption("csv");
    await expect(format).toHaveValue("csv");
    await format.selectOption("json");
    const firstRow = page.getByRole("link", {
      name: "Change password",
      exact: true,
    });
    expect((await firstRow.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await firstRow.focus();
    // Enter keyboard modality: programmatic focus after a pointer click does
    // not itself require the browser to apply :focus-visible.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(firstRow).toBeFocused();
    expect(
      await firstRow.evaluate((node) => getComputedStyle(node).outlineStyle),
    ).not.toBe("none");
    await page.getByRole("heading", { name: "Settings", exact: true }).click();
    await page.screenshot({
      path: `test-results/settings-${width}.png`,
      fullPage: true,
    });
    calls.length = 0;
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    expect(calls.some((c) => c.path.endsWith("/mood_entries"))).toBe(false);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    const downloadEvent = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download journal", exact: true })
      .click();
    const download = await downloadEvent;
    const json = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(json.entries).toEqual([
      { day: "2026-12-26", mood: "amber", note: '=HYPERLINK("fixture")\n🌿' },
    ]);
    await page
      .getByRole("link", { name: "Delete account", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Permanently delete my account" }),
    ).toBeDisabled();
    await expect(page.locator(".sidebar")).toHaveCount(1);
    await expect(page.locator(".bottom-nav .nav-item")).toHaveCount(4);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await page
      .getByRole("link", { name: "Cancel and return to Settings" })
      .click();
    await page.getByRole("link", { name: "Terms", exact: true }).click();
    await expect(
      page.getByText(/jus. is a personal mood journal/),
    ).toBeVisible();
    // The retired policy drafts must not appear in the ordinary production build.
    await expect(page.getByText(/contracting legal entity/)).toHaveCount(0);
  });
}
test("password reauthentication, update and session clearing use the account flow", async ({
  page,
}) => {
  const calls = await account(page);
  await page.goto(`${origin}/settings/password/`);
  await page.getByLabel("Current password").fill("fixture-password-123");
  await page
    .getByLabel("New password", { exact: true })
    .fill("fixture-new-password-456");
  await page
    .getByLabel("Confirm new password")
    .fill("fixture-new-password-456");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toContainText(
    "Your password has changed",
  );
  expect(
    calls.some(
      (c) =>
        c.path === "/auth/v1/user" &&
        c.method === "PUT" &&
        c.body?.password === "fixture-new-password-456",
    ),
  ).toBe(true);
  expect(calls.filter((c) => c.path === "/auth/v1/token")).toHaveLength(2);
});
test("account deletion requires explicit confirmation and clears the journal session", async ({
  page,
}) => {
  const calls = await account(page);
  await page.goto(`${origin}/settings/delete-account/`);
  const button = page.getByRole("button", {
    name: "Permanently delete my account",
  });
  await page.getByLabel("Current password").fill("fixture-password-123");
  await expect(button).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await button.click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("status")).toContainText(
    "Your account and active journal data have been deleted",
  );
  expect(calls.filter((c) => c.path.endsWith("/delete-account"))).toEqual([
    {
      path: "/functions/v1/delete-account",
      method: "POST",
      body: { password: "fixture-password-123", confirmation: "DELETE" },
    },
  ]);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
});

test("Privacy, Terms and Support use concise content without review notices", async ({
  page,
}) => {
  for (const path of ["privacy", "terms", "support"]) {
    await page.goto(`http://127.0.0.1:5173/${path}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: path[0].toUpperCase() + path.slice(1),
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(
        /Draft for owner review|needs review|Published by|Public plugin submission|being prepared/,
      ),
    ).toHaveCount(0);
    await expect(page.locator(".info-copy")).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
  }
});

test("Settings switches between connect and manage after returning from ChatGPT", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const connection = { active: false };
  await account(page, connection);
  await page
    .locator(".mobile-header")
    .getByRole("link", { name: "Settings" })
    .click();
  const connect = page.getByRole("link", { name: "Connect to ChatGPT" });
  const manage = page.getByRole("link", { name: "Connections", exact: true });
  await expect(connect).toBeVisible();
  await expect(manage).toHaveCount(0);
  await expect(connect).toHaveAttribute(
    "href",
    "https://chatgpt.com/plugins/plugin_asdk_app_6b2ccb9251648191b3274ff312c42e96",
  );
  await expect(connect).toHaveAttribute("target", "_blank");
  await expect(connect).toHaveAttribute("rel", "noopener noreferrer");
  connection.active = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(manage).toBeVisible();
  await expect(connect).toHaveCount(0);
  connection.active = false;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(connect).toBeVisible();
  await expect(manage).toHaveCount(0);
});

for (const width of [320, 1440]) {
  test(`information-page back buttons and signed-in brand links at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await account(page);
    for (const path of ["privacy", "terms", "support"]) {
      await page.goto(`${origin}/${path}`);
      const back = page.getByRole("link", { name: "Back to Settings" });
      await expect(back).toBeVisible();
      await expect(
        page.getByRole("link", { name: "support@poshgravy.com" }),
      ).toHaveAttribute("href", "mailto:support@poshgravy.com");
      expect(
        await back.evaluate((node) => node.closest(".card") === null),
      ).toBe(true);
      await expect(
        page.locator(".auth-card").getByRole("link", {
          name: /^(Settings|Back to jus\.|Privacy|Manage connected apps)$/,
        }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);
      if (path === "support")
        await page.screenshot({
          path: `test-results/support-${width}.png`,
          fullPage: true,
        });
      await back.click();
      await expect(page).toHaveURL(/\/settings$/);
      await page.goto(`${origin}/${path}`);
      await page.locator(".brand").click();
      await expect(page).toHaveURL(`${origin}/`);
    }
    for (const path of [
      "settings",
      "settings/password",
      "settings/delete-account",
      "trends",
      "notes",
      "connections",
      "oauth/consent",
    ]) {
      await page.goto(`${origin}/${path}`);
      const brand = page.locator("a.brand").filter({ visible: true }).first();
      await expect(brand).toHaveAttribute("href", "/");
      await brand.click();
      await expect(page).toHaveURL(`${origin}/`);
    }
  });
}
