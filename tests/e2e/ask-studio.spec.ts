import { animatedCheckInArtifact } from "./helpers/ask-animated-fixture";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import {
  account,
  defaultArtifact,
  openConversation,
  openSaved,
} from "./helpers/ask-fixture";

async function allow(page: import("@playwright/test").Page) {
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
}

test("the full-window studio removes app navigation and suggestions only prepare a draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { calls } = await account(page);
  await expect(
    page.getByRole("button", { name: "Allow journal sharing with OpenAI" }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await allow(page);
  await expect(
    page.getByRole("link", { name: "Back to journal" }),
  ).toBeVisible();
  await expect(page.locator(".sidebar,.bottom-nav")).toHaveCount(0);
  const size = await page.locator(".ask-studio").boundingBox();
  expect(size?.width).toBe(1440);
  expect(size?.height).toBe(900);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "test-results/studio-empty-desktop.png" });
  await page.getByRole("button", { name: "See my week", exact: true }).click();
  await expect(
    page.getByLabel("A question, a check-in, a different perspective…"),
  ).toHaveValue(/last seven days/);
  expect(calls.filter((call) => call.action === "generate")).toHaveLength(0);
  await page
    .getByRole("button", { name: "New conversation", exact: true })
    .click();
  await expect(
    page.getByLabel("A question, a check-in, a different perspective…"),
  ).toHaveValue("");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "View", exact: true }).click();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "test-results/studio-empty-mobile.png" });
  await page.getByRole("tab", { name: "View", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    page.getByRole("tab", { name: "Chat", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "View", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page.getByRole("link", { name: "Skip to canvas" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#ask-canvas-title")).toBeFocused();
  await page
    .getByRole("button", { name: "Make a check-in", exact: true })
    .click();
  await expect(
    page.getByRole("tab", { name: "Chat", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("A question, a check-in, a different perspective…"),
  ).toHaveValue("Build a simple check-in form for today");
  expect(calls.filter((call) => call.action === "generate")).toHaveLength(0);
});

test("collapsing conversation and crossing the mobile breakpoint preserve the iframe and form input", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { calls } = await account(page, defaultArtifact, { seeded: true });
  await allow(page);
  await openSaved(page);
  const iframe = page.locator('iframe[title="Ask jus. canvas"]');
  const frame = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    frame.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  const source = await iframe.getAttribute("src");
  await frame.getByLabel("A generated note").fill("Keep this draft");
  const reads = calls.filter((call) => call.action === "query").length;
  const before = (await iframe.boundingBox())!.width;
  await page.getByRole("button", { name: "Hide conversation" }).click();
  expect((await iframe.boundingBox())!.width).toBeGreaterThan(before + 300);
  await page.getByRole("button", { name: "Show conversation" }).click();
  await expect(frame.getByLabel("A generated note")).toHaveValue(
    "Keep this draft",
  );
  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(
    page.getByRole("tab", { name: "View", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page.getByRole("tab", { name: "View", exact: true }).click();
  await expect(frame.getByLabel("A generated note")).toHaveValue(
    "Keep this draft",
  );
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(
    page.getByRole("button", { name: "Hide conversation" }),
  ).toBeVisible();
  await expect(iframe).toHaveAttribute("src", source!);
  expect(calls.filter((call) => call.action === "query")).toHaveLength(reads);
  expect(calls.filter((call) => call.action === "generate")).toHaveLength(0);
});

test("reading earlier messages survives polling, streaming, collapse and conversation switching", async ({
  page,
}) => {
  const text = Array.from(
    { length: 32 },
    (_, index) =>
      `Paragraph ${index}. A synthetic reflection with enough text to read.\n\n`,
  ).join("");
  const fixture = await account(page, defaultArtifact, {
    seeded: true,
    answer: text,
    status: "running",
  });
  await allow(page);
  await openConversation(page);
  const log = page.getByLabel("Conversation messages", { exact: true });
  await expect(log.getByText(/Paragraph 31/)).toBeAttached();
  await log.evaluate((element) => {
    element.scrollTop = 120;
  });
  await page.waitForTimeout(1300);
  expect(await log.evaluate((element) => element.scrollTop)).toBeCloseTo(
    120,
    0,
  );
  await expect(
    page.getByRole("button", { name: "Jump to latest" }),
  ).toHaveCount(0);
  fixture.setAnswer(text + "\n\nA new streamed paragraph.");
  await expect(
    page.getByRole("button", { name: "Jump to latest" }),
  ).toBeVisible();
  expect(await log.evaluate((element) => element.scrollTop)).toBeCloseTo(
    120,
    0,
  );
  await page.getByRole("button", { name: "Jump to latest" }).click();
  expect(
    await log.evaluate(
      (element) =>
        element.scrollHeight - element.clientHeight - element.scrollTop,
    ),
  ).toBeLessThan(5);
  await log.evaluate((element) => {
    element.scrollTop = 180;
  });
  await page.getByRole("button", { name: "Hide conversation" }).click();
  fixture.setAnswer(text + "\n\nAnother new paragraph.");
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Show conversation" }).click();
  expect(await log.evaluate((element) => element.scrollTop)).toBeCloseTo(
    180,
    0,
  );
  fixture.finish();
  await expect(
    page.getByRole("button", { name: "Stop", exact: true }),
  ).toHaveCount(0);
  const finishedReads = fixture.calls.filter(
    (call) => call.action === "thread",
  ).length;
  await page.waitForTimeout(2100);
  expect(fixture.calls.filter((call) => call.action === "thread")).toHaveLength(
    finishedReads,
  );
  await page
    .getByRole("button", { name: "New conversation", exact: true })
    .click();
  await openConversation(page);
  await expect(log.getByText(/Paragraph 31/)).toBeAttached();
  expect(await log.evaluate((element) => element.scrollTop)).toBeCloseTo(
    180,
    0,
  );
});

test("library search, rename, open and confirmed deletion use existing private records", async ({
  page,
}) => {
  const { calls } = await account(page, defaultArtifact, { seeded: true });
  // Hold the state refresh after a mutation so dialog cleanup/animation frames
  // finish while the Library trigger is still disabled. This reproduces CI's
  // slower reload deterministically rather than relying on machine timing.
  let mutation = false;
  let reload:
    | {
        started: boolean;
        wait: Promise<void>;
        release: () => void;
      }
    | undefined;
  function holdReload() {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const next = { started: false, wait, release };
    reload = next;
    return next;
  }
  await page.route("**/functions/v1/ask-jus", async (route) => {
    const action = route.request().postDataJSON()?.action;
    if (action === "rename" || action === "delete") mutation = true;
    if (action === "state" && mutation && reload) {
      const pending = reload;
      reload = undefined;
      mutation = false;
      pending.started = true;
      await pending.wait;
    }
    await route.fallback();
  });
  async function finishReload(
    pending: ReturnType<typeof holdReload>,
    inLibrary = false,
  ) {
    try {
      await expect.poll(() => pending.started).toBe(true);
      await expect(page.getByRole("dialog")).toHaveCount(inLibrary ? 1 : 0);
      await expect(
        page.getByRole("button", { name: "Open library", includeHidden: true }),
      ).toBeDisabled();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
    } finally {
      pending.release();
    }
    await expect(
      inLibrary
        ? page.getByLabel("Search library")
        : page.getByRole("button", { name: "Open library" }),
    ).toBeFocused();
  }
  await allow(page);
  await page.getByRole("button", { name: "Open library" }).click();
  await page.getByRole("tab", { name: /^Conversations/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^Saved views/ })).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel("Search library").fill("unmatched");
  await expect(page.getByText("Nothing matches that name.")).toBeVisible();
  await page.getByLabel("Search library").clear();
  await page
    .getByRole("button", { name: "Rename My saved view", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Rename", exact: true })
    .getByLabel("Name", { exact: true })
    .fill("Weekly lens");
  const renameReload = holdReload();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await finishReload(renameReload);
  await openSaved(page, "Weekly lens");
  await expect(page.locator("#ask-canvas-title")).toHaveText("Weekly lens");
  await page.getByRole("button", { name: "Open library" }).click();
  await page
    .getByRole("button", { name: "Delete Weekly lens", exact: true })
    .click();
  await page.getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Your library" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Delete Weekly lens", exact: true }),
  ).toBeFocused();
  expect(calls.filter((call) => call.action === "delete")).toHaveLength(0);
  await page
    .getByRole("button", { name: "Delete Weekly lens", exact: true })
    .click();
  const deleteReload = holdReload();
  await page
    .getByRole("dialog", { name: "Delete saved view", exact: true })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await finishReload(deleteReload, true);
  await expect(
    page.getByRole("dialog", { name: "Your library" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Weekly lens", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("#ask-canvas-title")).toHaveText("Your canvas");
  expect(calls.filter((call) => call.action === "delete")).toHaveLength(1);
});

test("exhausted AI turns leave saved views, refresh and drafting available", async ({
  page,
}) => {
  const { calls } = await account(page, defaultArtifact, {
    seeded: true,
    remainingTurns: 0,
  });
  await allow(page);
  await openSaved(page);
  await expect(
    page.getByText("0 AI turns left today", { exact: true }),
  ).toBeVisible();
  const prompt = page.getByLabel(
    "A question, a check-in, a different perspective…",
  );
  await prompt.fill("An idea for tomorrow");
  await expect(
    page.getByRole("button", { name: "Ask jus.", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(
    page
      .frameLocator('iframe[title="Ask jus. canvas"]')
      .getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  expect(calls.filter((call) => call.action === "generate")).toHaveLength(0);
});

test("a reopened completed animated check-in stays interactive without repeatedly downloading history", async ({
  page,
}) => {
  const { calls } = await account(page, animatedCheckInArtifact, {
    seeded: true,
    deadline: "2000-01-01T00:00:00Z",
  });
  await allow(page);
  await openConversation(page);
  const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    canvas.getByRole("button", { name: "Review check-in" }),
  ).toBeEnabled();
  const source = await page
    .locator('iframe[title="Ask jus. canvas"]')
    .getAttribute("src");
  await canvas.getByLabel("Good day", { exact: true }).check();
  await canvas
    .getByLabel("What stood out? (optional)")
    .fill("Synthetic draft stays here");
  const reads = calls.filter((call) => call.action === "thread").length;
  const queries = calls.filter((call) => call.action === "query").length;
  await page.waitForTimeout(9000);
  expect(calls.filter((call) => call.action === "thread")).toHaveLength(reads);
  expect(calls.filter((call) => call.action === "query")).toHaveLength(queries);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(canvas.getByLabel("Good day", { exact: true })).toBeChecked();
  await expect(canvas.getByLabel("What stood out? (optional)")).toHaveValue(
    "Synthetic draft stays here",
  );
  await expect(page.locator('iframe[title="Ask jus. canvas"]')).toHaveAttribute(
    "src",
    source!,
  );
  await canvas.getByRole("button", { name: "Review check-in" }).click();
  await expect(
    page.getByRole("dialog", { name: "Confirm journal change" }),
  ).toBeVisible();
  expect(calls.filter((call) => call.action === "propose")).toHaveLength(1);
  expect(
    calls.filter(
      (call) => call.action === "generate" || call.action === "confirm",
    ),
  ).toHaveLength(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await openConversation(page);
  await expect(
    canvas.getByRole("button", { name: "Review check-in" }),
  ).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(calls.filter((call) => call.action === "thread")).toHaveLength(
    reads + 1,
  );
});

test("a run past its generation deadline stops polling", async ({ page }) => {
  const { calls } = await account(page, defaultArtifact, {
    seeded: true,
    status: "running",
    deadline: "2000-01-01T00:00:00Z",
  });
  await allow(page);
  await openConversation(page);
  await expect(
    page.getByText(/Generation stopped before completion/),
  ).toBeVisible();
  const reads = calls.filter((call) => call.action === "thread").length;
  await page.waitForTimeout(2100);
  expect(calls.filter((call) => call.action === "thread")).toHaveLength(reads);
});

for (const width of [320, 390, 1440]) {
  for (const kind of ["thread", "view"] as const) {
    test(`Library stays open after ${kind} deletion with clear confirmation spacing at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const name =
        "A long synthetic title about reading, reflecting and a quiet afternoon together";
      const { calls } = await account(page, defaultArtifact, {
        seeded: true,
        threadName: name,
        viewName: name,
      });
      await allow(page);
      await page.getByRole("button", { name: "Open library" }).click();
      const library = page.locator('dialog[aria-label="Your library"]');
      const tabName = kind === "view" ? /^Saved views/ : /^Conversations/;
      await library.getByRole("tab", { name: tabName }).click();
      await library.getByLabel("Search library").fill("synthetic");
      const remove = library.getByRole("button", {
        name: `Delete ${name}`,
        exact: true,
      });
      await remove.click();
      const confirmation = page.getByRole("dialog", {
        name: kind === "view" ? "Delete saved view" : "Delete conversation",
        exact: true,
      });
      await expect(library).toBeVisible();
      await expect(confirmation).toHaveAttribute(
        "aria-describedby",
        "ask-delete-details",
      );
      await expect(confirmation.locator(".ask-delete-name")).toHaveText(
        `“${name}”`,
      );
      const cancel = await confirmation
        .getByRole("button", { name: "Keep it", exact: true })
        .boundingBox();
      const confirm = await confirmation
        .getByRole("button", { name: "Delete", exact: true })
        .boundingBox();
      expect(confirm!.height).toBeGreaterThanOrEqual(44);
      expect(cancel!.height).toBeGreaterThanOrEqual(44);
      expect(Math.abs(confirm!.y - cancel!.y)).toBeLessThan(1);
      expect(confirm!.x - (cancel!.x + cancel!.width)).toBeGreaterThanOrEqual(
        11,
      );
      expect(
        await confirmation.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: `test-results/library-delete-${kind}-${width}.png`,
      });
      // Escape dismisses only the upper confirmation and returns to its row.
      await page.keyboard.press("Escape");
      await expect(confirmation).toHaveCount(0);
      await expect(library).toBeVisible();
      await expect(remove).toBeFocused();
      await expect(library.getByLabel("Search library")).toHaveValue(
        "synthetic",
      );
      expect(calls.filter((call) => call.action === "delete")).toHaveLength(0);
      await remove.click();
      await confirmation
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await expect(confirmation).toHaveCount(0);
      await expect(library).toBeVisible();
      await expect(library.getByLabel("Search library")).toBeFocused();
      await expect(library.getByLabel("Search library")).toHaveValue(
        "synthetic",
      );
      await expect(library.getByRole("tab", { name: tabName })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        library.getByRole("button", { name: `Open ${name}`, exact: true }),
      ).toHaveCount(0);
      expect(calls.filter((call) => call.action === "delete")).toHaveLength(1);
      expect(calls.find((call) => call.action === "delete")?.kind).toBe(kind);
      await page.keyboard.press("Escape");
      await expect(library).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Open library" }),
      ).toBeFocused();
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    });
  }
}

test("failed Library deletion stays in the confirmation and can be retried", async ({
  page,
}) => {
  const { calls } = await account(page, defaultArtifact, { seeded: true });
  await allow(page);
  await page.route("**/functions/v1/ask-jus", async (route) => {
    if (route.request().postDataJSON()?.action === "delete") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Synthetic deletion failure" }),
      });
    } else await route.fallback();
  });
  await page.getByRole("button", { name: "Open library" }).click();
  const library = page.locator('dialog[aria-label="Your library"]');
  await library
    .getByRole("button", { name: "Delete My reflection", exact: true })
    .click();
  const confirmation = page.getByRole("dialog", {
    name: "Delete conversation",
    exact: true,
  });
  await confirmation
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(confirmation.getByRole("alert")).toHaveText(
    "Synthetic deletion failure",
  );
  await expect(
    confirmation.getByRole("button", { name: "Delete", exact: true }),
  ).toBeEnabled();
  await expect(library).toBeVisible();
  await page.unroute("**/functions/v1/ask-jus");
  await confirmation
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(confirmation).toHaveCount(0);
  await expect(library).toBeVisible();
  await expect(library.getByLabel("Search library")).toBeFocused();
  await expect(
    library.getByRole("button", { name: "Open My reflection", exact: true }),
  ).toHaveCount(0);
  expect(calls.filter((call) => call.action === "delete")).toHaveLength(1);
});

for (const width of [390, 1440]) {
  test(`canvas loading stays centred until the first rendered frame at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await account(page, defaultArtifact, { seeded: true });
    await allow(page);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/ask-sandbox.html?**", async (route) => {
      await held;
      await route.continue();
    });
    await openSaved(page);
    const loading = page
      .getByRole("status")
      .filter({ hasText: "Loading your view…" });
    await expect(loading).toBeVisible();
    const surface = (await page
      .locator(".studio-canvas-surface")
      .boundingBox())!;
    const spinner = (await page.locator(".ask-canvas-spinner").boundingBox())!;
    expect(
      Math.abs(spinner.x + spinner.width / 2 - surface.x - surface.width / 2),
    ).toBeLessThan(2);
    expect(
      Math.abs(spinner.y + spinner.height / 2 - surface.y - surface.height / 2),
    ).toBeLessThan(2);
    release();
    await expect(loading).toHaveCount(0);
    await expect(
      page
        .frameLocator('iframe[title="Ask jus. canvas"]')
        .getByRole("heading", { name: "My own journal view" }),
    ).toBeVisible();
    await expect(
      page.locator('iframe[title="Ask jus. canvas"]'),
    ).toHaveAttribute("aria-busy", "false");
  });
}
test("canvas shows loading while a new conversation is generating without markup", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await account(page, defaultArtifact, { status: "running" });
  await allow(page);
  await page
    .getByLabel("A question, a check-in, a different perspective…")
    .fill("Show my week");
  await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Loading your view…" }),
  ).toBeVisible();
});

test("canvas shows loading while reopening conversation history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await account(page, defaultArtifact, { seeded: true });
  await allow(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/functions/v1/ask-jus", async (route) => {
    if (route.request().postDataJSON()?.action === "thread") await held;
    await route.fallback();
  });
  await openConversation(page);
  const loading = page
    .getByRole("status")
    .filter({ hasText: "Loading your view…" });
  await expect(loading).toBeVisible();
  release();
  await expect(loading).toHaveCount(0);
  await expect(
    page
      .frameLocator('iframe[title="Ask jus. canvas"]')
      .getByRole("heading", { name: "My own journal view" }),
  ).toBeVisible();
});
