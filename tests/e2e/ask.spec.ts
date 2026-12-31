import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account, origin, viewId, openSaved } from "./helpers/ask-fixture";
for (const width of [320, 390, 768, 1024, 1440])
  test(`Ask jus. generated form, named view and refresh at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { calls } = await account(page);
    await expect(page).toHaveTitle("Ask jus. — jus.");
    await expect(
      page.getByRole("button", { name: "Allow journal sharing with OpenAI" }),
    ).toBeVisible();
    expect(
      calls.some((c) => c.action === "generate" || c.action === "query"),
    ).toBe(false);
    await expect(
      page.getByRole("button", { name: "Ask jus.", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Allow journal sharing with OpenAI" })
      .click();
    await page
      .getByLabel("A question, a check-in, a different perspective…")
      .fill("Build my view");
    await expect(
      page.getByRole("button", { name: "Ask jus.", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
    await expect(
      page.getByText("Here is your personalised view."),
    ).toBeVisible();
    const conversation = page.locator('section[aria-label="Conversation"]');
    await expect(
      conversation.getByRole("heading", { name: "Your journal summary" }),
    ).toBeVisible();
    await expect(
      conversation.getByRole("columnheader", { name: "Scope" }),
    ).toBeVisible();
    await expect(
      conversation.getByRole("cell", { name: "Synthetic period" }),
    ).toBeVisible();
    if (width < 1024)
      await page.getByRole("tab", { name: "View", exact: true }).click();
    const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
    await expect(
      canvas.getByRole("heading", { name: "My own journal view" }),
    ).toBeVisible();
    await expect(canvas.getByText("1 recorded days")).toBeVisible();
    await canvas.getByLabel("A generated note").fill("My chosen note");
    // Polling must not reset a completed generated form.
    await page.waitForTimeout(1200);
    await expect(canvas.getByLabel("A generated note")).toHaveValue(
      "My chosen note",
    );
    await canvas.getByRole("button", { name: "Propose check-in" }).click();
    await expect(
      page.getByRole("dialog", { name: "Confirm journal change" }),
    ).toBeVisible();
    const confirmation = page.getByRole("dialog", {
      name: "Confirm journal change",
      exact: true,
    });
    await expect(confirmation).toContainText("My chosen note");
    const save = (await confirmation
      .getByRole("button", { name: "Save check-in", exact: true })
      .boundingBox())!;
    const cancel = (await confirmation
      .getByRole("button", { name: "Cancel", exact: true })
      .boundingBox())!;
    const description = (await confirmation
      .locator(".ask-confirm-description")
      .boundingBox())!;
    const heading = (await confirmation
      .getByRole("heading", { name: "Confirm check-in" })
      .boundingBox())!;
    const close = (await confirmation
      .getByRole("button", { name: "Close", exact: true })
      .boundingBox())!;
    const bounds = (await confirmation.boundingBox())!;
    expect(save.x - cancel.x - cancel.width).toBeGreaterThanOrEqual(11);
    expect(Math.abs(save.y - cancel.y)).toBeLessThan(2);
    expect(save.height).toBeGreaterThanOrEqual(44);
    expect(cancel.height).toBeGreaterThanOrEqual(44);
    expect(save.y - description.y - description.height).toBeGreaterThanOrEqual(
      20,
    );
    expect(heading.x + heading.width).toBeLessThanOrEqual(
      close.x + close.width,
    );
    expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThan(2);
    expect(
      await confirmation.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).include(".ask-journal-confirm").analyze())
        .violations,
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/ask-confirm-check-in-${width}.png`,
    });
    expect(calls.filter((c) => c.action === "confirm")).toHaveLength(0);
    await page
      .getByRole("button", { name: "Save check-in", exact: true })
      .click();
    await expect(canvas.getByText("2 recorded days")).toBeVisible();
    expect(calls.filter((c) => c.action === "confirm")).toHaveLength(1);
    await page.getByRole("button", { name: "Save view", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByLabel("Name", { exact: true })
      .fill("My saved view");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect(page.locator("#ask-canvas-title")).toHaveText("My saved view");
    await page.getByRole("button", { name: "Refresh data" }).click();
    await expect(canvas.getByText("2 recorded days")).toBeVisible();
    expect(calls.filter((c) => c.action === "generate")).toHaveLength(1);
    await page.reload();
    await openSaved(page);
    await expect(canvas.getByText("2 recorded days")).toBeVisible();
    expect(calls.filter((c) => c.action === "generate")).toHaveLength(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/ask-${width}.png`,
      fullPage: true,
    });
    if (width < 1024)
      await page.getByRole("tab", { name: "Chat", exact: true }).click();
    await page
      .getByLabel("A question, a check-in, a different perspective…")
      .fill("Redesign this saved view");
    await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
    await expect(page.locator("#ask-canvas-title")).toHaveText("Your canvas");
    expect(calls.filter((c) => c.action === "generate").at(-1)?.viewId).toBe(
      viewId,
    );
    await page
      .getByRole("button", { name: "Open library", exact: true })
      .click();
    await page.getByRole("tab", { name: /^Saved views/ }).click();
    await expect(
      page.getByRole("button", { name: "Open My saved view", exact: true }),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "Close", exact: true }).click();
  });

test("withdrawing sharing permission in Settings tears down journal access", async ({
  page,
}) => {
  const { calls } = await account(page);
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page.goto(`${origin}/settings`);
  await page
    .getByRole("button", { name: "Withdraw Ask jus. permission" })
    .click();
  await expect(
    page.getByText(
      "Sharing disabled. New AI requests and generated-view journal access are blocked.",
    ),
  ).toBeVisible();
  await page.goto(`${origin}/ask`);
  await expect(
    page.getByRole("button", { name: "Allow journal sharing with OpenAI" }),
  ).toBeVisible();
  await expect(page.locator('iframe[title="Ask jus. canvas"]')).toHaveCount(0);
  expect(calls.filter((c) => c.action === "consent").at(-1)?.enabled).toBe(
    false,
  );
});
