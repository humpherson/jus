import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

type Fixture = {
  approvalId: string;
  expiresAt: string;
  expired: boolean;
  noReplay: boolean;
  action: "create" | "update" | "delete";
  persistence: "native" | "legacy" | "none";
  native: unknown;
  legacy: unknown;
  lostResponse: boolean;
  oldMetadata: boolean;
  receipts: Record<string, "saved" | "cancelled">;
  calls: { name: string; arguments: Record<string, unknown> }[];
};
async function host(
  page: Page,
  options: Partial<
    Pick<Fixture, "action" | "persistence" | "lostResponse" | "oldMetadata">
  > = {},
) {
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
  await page.route("**/__card-fixture", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await page.route("**/__host-fixture", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><title>Local host</title><body></body></html>',
    }),
  );
  await page.addInitScript(() => {
    if (window === window.parent) return;
    const fixture = (window.parent as unknown as { fixture?: Fixture }).fixture;
    if (fixture?.persistence === "legacy")
      Reflect.set(window, "openai", {
        get widgetState() {
          return fixture.legacy;
        },
        setWidgetState(value: unknown) {
          fixture.legacy = value;
        },
      });
  });
  await page.goto("http://127.0.0.1:5173/__host-fixture");
  await page.evaluate((options) => {
    const state: Fixture = {
      approvalId: "30000000-0000-4000-8000-000000000001",
      expiresAt: new Date(
        Math.floor(Date.now() / 1000) * 1000 + 600000,
      ).toISOString(),
      expired: false,
      noReplay: false,
      action: "create",
      persistence: "native",
      native: null,
      legacy: null,
      lostResponse: false,
      oldMetadata: false,
      receipts: {},
      calls: [],
      ...options,
    };
    Reflect.set(window, "fixture", state);
    window.addEventListener("message", (e) => {
      const frame = document.querySelector("iframe");
      if (e.source !== frame?.contentWindow) return;
      const message = e.data;
      const send = (value: unknown) =>
        frame.contentWindow!.postMessage(value, "*");
      const answer = (result: unknown) =>
        send({ jsonrpc: "2.0", id: message.id, result });
      if (message.method === "ui/initialize")
        answer({
          protocolVersion: message.params.protocolVersion,
          hostInfo: { name: "local-fixture", version: "1" },
          hostCapabilities: {
            serverTools: {},
            ...(state.persistence === "native"
              ? { viewState: { maxBytes: 2048 } }
              : {}),
          },
          hostContext: {
            theme: "light",
            displayMode: "inline",
            viewState: state.native,
          },
        });
      if (
        message.method === "ui/notifications/initialized" &&
        !state.noReplay
      ) {
        const expiresAt = state.expired
          ? new Date(Date.now() - 60000).toISOString()
          : state.expiresAt;
        const token = state.oldMetadata
          ? `e30.${btoa(JSON.stringify({ jti: state.approvalId, exp: Math.floor(Date.parse(expiresAt) / 1000) }))}.fixture`
          : "fixture-ticket";
        send({
          jsonrpc: "2.0",
          method: "ui/notifications/tool-result",
          params: {
            content: [],
            structuredContent: {
              result: {
                action: state.action,
                day: "2026-12-22",
                mood: "amber",
                note: '<img src=x onerror="alert(1)">',
                timezone: "Europe/London",
              },
            },
            _meta: {
              approval_ticket: token,
              ...(state.oldMetadata
                ? {}
                : {
                    approval_id: state.approvalId,
                    approval_expires_at: expiresAt,
                  }),
            },
          },
        });
      }
      if (message.method === "ui/set-view-state") {
        state.native = message.params.state;
        answer({});
      }
      if (message.method === "tools/call") {
        state.calls.push(message.params);
        if (message.params.name === "get_change_status") {
          answer({
            content: [],
            structuredContent: {
              result: {
                status:
                  state.receipts[
                    message.params.arguments.approval_id as string
                  ] ?? "not_found",
                can_confirm: !state.expired,
              },
            },
          });
        } else {
          const status =
            message.params.name === "cancel_change" ? "cancelled" : "saved";
          state.receipts[state.approvalId] = status;
          if (state.lostResponse)
            answer({
              isError: true,
              content: [{ type: "text", text: '{"code":"request_failed"}' }],
            });
          else
            answer({
              content: [],
              structuredContent: {
                result: { status, action: state.action, day: "2026-12-22" },
              },
            });
        }
      }
    });
    const frame = document.createElement("iframe");
    frame.src = "/__card-fixture";
    frame.title = "Review journal change";
    frame.style.cssText = "width:100%;height:1050px;border:0";
    document.body.style.margin = "0";
    document.body.append(frame);
  }, options);
  return page.frameLocator("iframe");
}
async function reload(page: Page) {
  await page
    .locator("iframe")
    .evaluate((node) =>
      (node as HTMLIFrameElement).contentWindow!.location.reload(),
    );
}
async function mutations(page: Page) {
  return page.evaluate(() =>
    (Reflect.get(window, "fixture") as Fixture).calls.filter(
      (c) => c.name !== "get_change_status",
    ),
  );
}
for (const width of [320, 390, 1440]) {
  test(`card persists Saved on reopening, recovers a receipt and locks an expired card at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    const card = await host(page);
    const confirm = card.getByRole("button", { name: "Save check-in" });
    await expect(confirm).toBeEnabled();
    await expect(card.locator(".eyebrow")).toHaveCSS("margin-top", "0px");
    await expect(
      card.getByRole("link", { name: "Open in web app" }),
    ).toHaveCount(0);
    expect(await mutations(page)).toEqual([]);
    await expect(card.locator("img")).toHaveCount(0);
    await expect(card.getByText("Tuesday 22nd December, 2026")).toBeVisible();
    await expect(card.getByText("Amber - An okay day")).toBeVisible();
    await expect(card.getByText("Journal timezone")).toHaveCount(0);
    await card
      .locator("section")
      .screenshot({ path: `test-results/mcp-preview-${width}.png` });
    await confirm.click();
    await expect(
      card.getByRole("heading", { name: "Saved", exact: true }),
    ).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(
      card.getByRole("link", { name: "Open in web app" }),
    ).toHaveAttribute("href", "https://poshgravy.com/");
    await expect(card.getByText(/Amber - An okay day/)).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => (Reflect.get(window, "fixture") as Fixture).native !== null,
        ),
      )
      .toBe(true);
    const saved = await page.evaluate(
      () => (Reflect.get(window, "fixture") as Fixture).native,
    );
    expect(JSON.stringify(saved)).not.toMatch(
      /fixture-ticket|approval_ticket|token|timezone/,
    );
    expect(await mutations(page)).toMatchObject([
      { name: "confirm_change", arguments: { ticket: "fixture-ticket" } },
    ]);
    expect(
      (
        await new AxeBuilder({ page })
          .withRules(["color-contrast", "button-name", "label"])
          .analyze()
      ).violations.map((v) => v.id),
    ).toEqual([]);
    await card
      .locator("section")
      .screenshot({ path: `test-results/mcp-receipt-${width}.png` });
    await page.evaluate(() => {
      (Reflect.get(window, "fixture") as Fixture).noReplay = true;
    });
    await reload(page);
    await expect(
      card.getByRole("heading", { name: "Saved", exact: true }),
    ).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByText(/Amber - An okay day/)).toBeVisible();
    expect(await mutations(page)).toHaveLength(1);
    await page.evaluate(() => {
      const f = Reflect.get(window, "fixture") as Fixture;
      f.native = null;
      f.noReplay = false;
    });
    await reload(page);
    await expect(
      card.getByRole("heading", { name: "Saved", exact: true }),
    ).toBeVisible();
    expect(await mutations(page)).toHaveLength(1);
    await page.evaluate(() => {
      const f = Reflect.get(window, "fixture") as Fixture;
      f.native = null;
      f.receipts = {};
      f.expired = true;
    });
    await reload(page);
    await expect(
      card.getByRole("heading", { name: "Preview expired" }),
    ).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    expect(await mutations(page)).toHaveLength(1);
  });
}
for (const [action, outcome, cancel] of [
  ["update", "Updated", false],
  ["delete", "Deleted", false],
  ["create", "Cancelled", true],
] as const) {
  test(`ChatGPT compatibility state restores ${outcome} without a preview event`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 950 });
    const card = await host(page, { action, persistence: "legacy" });
    const button = card.getByRole("button", {
      name: cancel
        ? "Cancel"
        : action === "delete"
          ? "Confirm deletion"
          : "Save check-in",
      exact: true,
    });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(
      card.getByRole("heading", { name: outcome, exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => (Reflect.get(window, "fixture") as Fixture).legacy !== null,
        ),
      )
      .toBe(true);
    await page.evaluate(() => {
      (Reflect.get(window, "fixture") as Fixture).noReplay = true;
    });
    await reload(page);
    await expect(
      card.getByRole("heading", { name: outcome, exact: true }),
    ).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    expect(await mutations(page)).toHaveLength(1);
  });
}
test("a lost response recovers server success without host persistence or duplicate submission", async ({
  page,
}) => {
  const card = await host(page, { persistence: "none", lostResponse: true });
  await expect(
    card.getByRole("button", { name: "Save check-in" }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Save check-in" }).click();
  await expect(
    card.getByRole("heading", { name: "Saved", exact: true }),
  ).toBeVisible();
  await reload(page);
  await expect(
    card.getByRole("heading", { name: "Saved", exact: true }),
  ).toBeVisible();
  expect(await mutations(page)).toHaveLength(1);
});
test("a receipt for another approval never enables or completes the new card", async ({
  page,
}) => {
  const card = await host(page);
  await expect(
    card.getByRole("button", { name: "Save check-in" }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Save check-in" }).click();
  await expect(
    card.getByRole("heading", { name: "Saved", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => (Reflect.get(window, "fixture") as Fixture).native !== null,
      ),
    )
    .toBe(true);
  await page.evaluate(() => {
    (Reflect.get(window, "fixture") as Fixture).approvalId =
      "30000000-0000-4000-8000-000000000002";
  });
  await reload(page);
  await expect(
    card.getByRole("button", { name: "Save check-in" }),
  ).toBeEnabled();
  await expect(
    card.getByRole("heading", { name: "Saved", exact: true }),
  ).toHaveCount(0);
  expect(await mutations(page)).toHaveLength(1);
});
test("an expired legacy card recovers its retained cancellation without resubmitting", async ({
  page,
}) => {
  const card = await host(page, { oldMetadata: true });
  await expect(
    card.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeEnabled();
  await card.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    card.getByRole("heading", { name: "Cancelled", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    const f = Reflect.get(window, "fixture") as Fixture;
    f.native = null;
    f.expired = true;
  });
  await reload(page);
  await expect(
    card.getByRole("heading", { name: "Cancelled", exact: true }),
  ).toBeVisible();
  expect(await mutations(page)).toHaveLength(1);
});
