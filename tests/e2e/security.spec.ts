import { expect, test } from "@playwright/test";
import { e2eEnvironment } from "../../e2e-config";

const origin = "http://127.0.0.1:5174";

test("direct trailing-slash auth pages survive reload and call the right APIs under CSP", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(`${e2eEnvironment.VITE_SUPABASE_URL}/**`, async (route) => {
    calls.push(new URL(route.request().url()).pathname);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "{}",
    });
  });
  for (const [path, heading, button, endpoint] of [
    ["/sign-up/", "Make a little space.", "Create account", "/auth/v1/signup"],
    [
      "/forgot-password/",
      "Reset your password.",
      "Send recovery email",
      "/auth/v1/recover",
    ],
  ]) {
    await page.goto(origin + path);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await page
      .getByLabel("Email", { exact: true })
      .fill("security-test@example.invalid");
    if (path === "/sign-up/")
      await page
        .getByLabel("Password", { exact: true })
        .fill("synthetic-test-password-123");
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("status")).toBeVisible();
    expect(calls).toContain(endpoint);
  }
});

for (const headersPresent of [true, false]) {
  test(`production CSP blocks scripts and unexpected connections (${headersPresent ? "HTTP headers" : "Pages meta fallback"})`, async ({
    page,
  }) => {
    if (!headersPresent) {
      await page.route(`${origin}/**`, async (route) => {
        const response = await route.fetch();
        const headers = response.headers();
        delete headers["content-security-policy"];
        delete headers["x-frame-options"];
        await route.fulfill({ response, headers });
      });
    }
    const response = await page.goto(origin + "/sign-in/");
    await expect(
      page.getByRole("heading", { name: "A little time for you." }),
    ).toBeVisible();
    const headers = response!.headers();
    if (headersPresent) {
      expect(headers["content-security-policy"]).toContain(
        "frame-ancestors 'none'",
      );
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["referrer-policy"]).toBe("no-referrer");
      expect(headers["permissions-policy"]).toContain("camera=()");
    }
    await expect(
      page.locator('meta[http-equiv="Content-Security-Policy"]'),
    ).toHaveAttribute("content", /script-src 'self'/);
    const result = await page.evaluate(async () => {
      const script = document.createElement("script");
      script.textContent = "window.__unsafeScriptExecuted = true";
      document.head.append(script);
      let blockedConnection = false;
      try {
        await fetch("https://unexpected.invalid/security-test");
      } catch {
        blockedConnection = true;
      }
      const input = document.querySelector<HTMLInputElement>("input")!;
      input.style.width = "123px";
      return {
        executed: Reflect.get(window, "__unsafeScriptExecuted") === true,
        blockedConnection,
        inlineStylesWork: getComputedStyle(input).width === "123px",
        referrerPolicy: document.querySelector<HTMLMetaElement>(
          'meta[name="referrer"]',
        )?.content,
      };
    });
    expect(result).toEqual({
      executed: false,
      blockedConnection: true,
      inlineStylesWork: true,
      referrerPolicy: "no-referrer",
    });
  });
}

test("HTTP framing headers prevent embedding by a different origin", async ({
  page,
}) => {
  // The demo parent has no dev CSP; blocking must come from the framed response.
  await page.goto("http://127.0.0.1:5173/");
  const blocked = page.waitForEvent("console", {
    predicate: (message) =>
      /frame-ancestors|X-Frame-Options/i.test(message.text()),
  });
  await page.evaluate((url) => {
    const frame = document.createElement("iframe");
    frame.id = "security-frame";
    frame.src = url;
    document.body.append(frame);
  }, origin + "/sign-in/");
  await blocked;
  await expect(
    page.frameLocator("#security-frame").locator("main"),
  ).toHaveCount(0);
});
