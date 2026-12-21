import brand from "../../brand.config.json" with { type: "json" };
import { existsSync } from "node:fs";
import sharp from "sharp";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("hostile note strings remain inert through save, display and edit", async ({
  page,
}) => {
  // Local, memory-only demo. Never submits test content to production accounts.
  await page.goto("/");
  const notes = [
    '<img src=x onerror="window.__noteExecuted=true">',
    '<svg onload="window.__noteExecuted=true"></svg>',
    "</textarea><script>window.__noteExecuted=true</script>",
    '<a href="javascript:window.__noteExecuted=true">open</a>',
    "'; DROP TABLE mood_entries; --",
  ];
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.dismiss();
  });
  for (const note of notes) {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Check in today", exact: true })
      .click();
    await page.getByRole("button", { name: /Red A hard day/ }).click();
    await page.getByLabel(/A little note/).fill(note);
    await page
      .getByRole("button", { name: "Save check-in", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Edit today’s entry", exact: true }),
    ).toBeVisible();
    await page
      .locator(".sidebar nav")
      .getByRole("link", { name: "Notes", exact: true })
      .click();
    const row = page.locator(".note-row").filter({ hasText: note });
    await expect(row).toHaveCount(1);
    await expect(row.locator("script, img, svg, iframe, a")).toHaveCount(0);
    await row.click();
    await expect(page.getByLabel(/A little note/)).toHaveValue(note);
    expect(
      await page.evaluate(() => Reflect.get(window, "__noteExecuted")),
    ).toBeUndefined();
    await page.keyboard.press("Escape");
  }
  expect(dialogs).toBe(0);
});

test("desktop focus refresh keeps journal content, scroll and keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  for (const path of ["/", "/trends", "/notes"]) {
    await page.goto(path);
    await expect(page.locator(".page h1")).toBeVisible();
    const result = await page.evaluate(async () => {
      const heading = document.querySelector(".page h1")!;
      const link = document.querySelector<HTMLAnchorElement>(
        'nav[aria-label="Journal"] a',
      )!;
      link.focus();
      window.scrollTo(0, 150);
      const scroll = window.scrollY;
      let showedLoading = false;
      const observer = new MutationObserver((changes) => {
        for (const change of changes) {
          for (const node of change.addedNodes) {
            if (node.textContent?.includes("Loading your journal…"))
              showedLoading = true;
          }
        }
      });
      observer.observe(document.querySelector(".page")!, {
        childList: true,
        subtree: true,
      });
      for (let i = 0; i < 3; i++) {
        window.dispatchEvent(new Event("focus"));
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }
      observer.disconnect();
      return {
        keptContent: heading === document.querySelector(".page h1"),
        keptFocus: document.activeElement === link,
        keptScroll: window.scrollY === scroll,
        showedLoading,
      };
    });
    expect(result).toEqual({
      keptContent: true,
      keptFocus: true,
      keptScroll: true,
      showedLoading: false,
    });
  }
});

for (const width of [320, 375, 390, 430, 768, 1440]) {
  test(`mosaic and entry flow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: brand.headline }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator(".day-grid")).toHaveCSS(
      "grid-template-columns",
      width <= 680 ? /^(\S+\s){4}\S+$/ : /^(\S+\s){6}\S+$/,
    );
    const alignment = await page
      .locator(".month-controls button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const outer = button.getBoundingClientRect();
          const icon = button.querySelector("svg")!.getBoundingClientRect();
          return {
            x: Math.abs(
              outer.left + outer.width / 2 - (icon.left + icon.width / 2),
            ),
            y: Math.abs(
              outer.top + outer.height / 2 - (icon.top + icon.height / 2),
            ),
          };
        }),
      );
    for (const centre of alignment) {
      expect(centre.x).toBeLessThan(0.5);
      expect(centre.y).toBeLessThan(0.5);
    }
    await page.screenshot({
      path: `test-results/mosaic-${width}.png`,
      fullPage: true,
    });
    const date = new Date();
    await expect(page.locator(".day-tile")).toHaveCount(
      new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(),
    );
    await page
      .getByRole("button", { name: "Check in today", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: /Amber A/ }).click();
    await page.getByLabel(/A little note/).fill("A moment to reflect.");
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "Save check-in", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Your day is saved.");
    await page
      .getByRole("button", { name: "Edit today’s entry", exact: true })
      .click();
    await expect(page.getByLabel(/A little note/)).toHaveValue(
      "A moment to reflect.",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit today’s entry", exact: true }),
    ).toBeFocused();
    await page.getByRole("button", { name: "See your trends" }).click();
    await expect(page).toHaveURL(/\/trends$/);
    await page
      .getByRole("button", { name: "Last 30 days", exact: true })
      .click();
    await expect(page.locator(".timeline-day")).toHaveCount(30);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
    const navigation = page.getByRole("navigation", {
      name: width <= 680 ? "Mobile journal" : "Journal",
      exact: true,
    });
    await navigation.getByRole("link", { name: "Notes" }).click();
    await expect(page).toHaveURL(/\/notes$/);
    await expect(page.getByText("A moment to reflect.")).toBeVisible();
    await page.getByRole("button", { name: /A moment to reflect/ }).click();
    await page
      .getByRole("button", { name: "Remove entry", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Confirm removal", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Entry removed.");
    expect(errors).toEqual([]);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/jus-${width}.png`,
      fullPage: true,
    });
  });
}
test("preserved prototype loads as the visual reference", async ({ page }) => {
  test.skip(
    !existsSync("prototype-preview/index.html"),
    "The archived preview is kept locally and excluded from the public repository.",
  );
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("http://127.0.0.1:8080");
  await expect(
    page.getByRole("heading", { name: "Your days, in colour." }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/prototype-390.png",
    fullPage: true,
  });
});
test("native sheet contains keyboard focus", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Check in today", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
    ).toBe(true);
  }
});

test("normal production bundle starts signed out without example days", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("http://127.0.0.1:5174");
  await expect(
    page.getByRole("heading", {
      name: /A little time for you.|Your journal needs a connection./,
    }),
  ).toBeVisible();
  await expect(page.locator(".day-grid")).toHaveCount(0);
  await expect(page.locator(".demo-banner")).toHaveCount(0);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
  ).toEqual([]);
  await page.screenshot({
    path: "test-results/account-320.png",
    fullPage: true,
  });
});

test("production metadata and device icons work without JavaScript", async ({
  request,
  browser,
}) => {
  const origin = "http://127.0.0.1:5174";
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const crawler = await context.newPage();
    await crawler.goto(origin);
    const metadata = await crawler.evaluate(() => {
      const content = (selector: string) =>
        document.querySelector<HTMLMetaElement>(selector)!.content;
      return {
        canonical: document.querySelector<HTMLLinkElement>(
          'link[rel="canonical"]',
        )!.href,
        image: content('meta[property="og:image"]'),
        twitterImage: content('meta[name="twitter:image"]'),
        width: Number(content('meta[property="og:image:width"]')),
        height: Number(content('meta[property="og:image:height"]')),
        links: [
          ...document.querySelectorAll<HTMLLinkElement>(
            'link[rel="icon"], link[rel="apple-touch-icon"], link[rel="mask-icon"]',
          ),
        ].map((link) => link.getAttribute("href")!),
        manifest: document
          .querySelector<HTMLLinkElement>('link[rel="manifest"]')!
          .getAttribute("href")!,
      };
    });
    expect(metadata.canonical).toBe(new URL(brand.siteUrl).href);
    expect(new URL(metadata.image).origin).toBe(
      new URL(metadata.canonical).origin,
    );
    expect([...new URL(metadata.image).searchParams.keys()]).toEqual(["v"]);
    expect(new URL(metadata.image).searchParams.get("v")).toMatch(
      /^[0-9a-f]{12}$/,
    );
    expect(metadata.twitterImage).toBe(metadata.image);
    // Resolve the public image path against the local production bundle, without deploying.
    const share = await request.get(origin + new URL(metadata.image).pathname);
    expect(share.ok()).toBe(true);
    expect(share.headers()["content-type"]).toContain("image/png");
    const dimensions = await sharp(await share.body()).metadata();
    expect([dimensions.width, dimensions.height]).toEqual([
      metadata.width,
      metadata.height,
    ]);
    expect([dimensions.width, dimensions.height]).toEqual([1200, 630]);
    for (const link of metadata.links) {
      const asset = await request.get(new URL(link, origin).href);
      expect(asset.ok()).toBe(true);
      expect(asset.headers()["content-type"]).not.toContain("text/html");
    }
    const manifestResponse = await request.get(
      new URL(metadata.manifest, origin).href,
    );
    const manifest = await manifestResponse.json();
    expect(manifest.name).toBe(brand.name);
    expect(
      manifest.icons.some(
        (icon: { purpose: string }) => icon.purpose === "maskable",
      ),
    ).toBe(true);
    for (const icon of manifest.icons) {
      const asset = await request.get(new URL(icon.src, origin).href);
      expect(asset.ok()).toBe(true);
      const image = await sharp(await asset.body()).metadata();
      expect(`${image.width}x${image.height}`).toBe(icon.sizes);
    }
  } finally {
    await context.close();
  }
});

for (const width of [390, 1440]) {
  test(`direct exit link at ${width}px has no account dialog`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const exit = page
      .locator(width <= 680 ? ".mobile-header" : ".sidebar nav")
      .getByRole("link", { name: "Leave demo", exact: true });
    await expect(exit).toBeVisible();
    await expect(exit.locator("svg + span")).toHaveCount(1);
    if (width <= 680)
      await expect(page.locator(".bottom-nav a")).toHaveCount(3);
    await expect(
      page.getByRole("button", { name: "Account", exact: true }),
    ).toHaveCount(0);
    await expect(exit).toHaveAttribute("href", "/sign-out");
    await exit.click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(
      page.getByRole("heading", { name: brand.tagline, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("page routes survive direct navigation, reloads and back/forward history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/trends");
  await expect(
    page.getByRole("heading", { name: "See the bigger picture." }),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/trends$/);
  await expect(
    page.getByRole("heading", { name: "See the bigger picture." }),
  ).toBeVisible();
  const nav = page.getByRole("navigation", {
    name: "Mobile journal",
    exact: true,
  });
  await nav.getByRole("link", { name: "Notes", exact: true }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(
    nav.getByRole("link", { name: "Notes", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL(/\/trends$/);
  await expect(
    page.getByRole("heading", { name: "See the bigger picture." }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(
    page.getByRole("heading", { name: "Your reflections." }),
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(
    page.getByRole("heading", { name: "Your reflections." }),
  ).toBeVisible();
  await nav.getByRole("link", { name: "My days", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:5173/");
  await expect(
    page.getByRole("heading", { name: brand.headline }),
  ).toBeVisible();
});

test("the production server serves deep routes without exposing a signed-out journal", async ({
  page,
  request,
}) => {
  for (const route of ["/trends", "/notes", "/sign-out"]) {
    const response = await request.get("http://127.0.0.1:5174" + route);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("text/html");
    await page.goto("http://127.0.0.1:5174" + route);
    await expect(page).toHaveURL("http://127.0.0.1:5174/sign-in");
    await expect(
      page.locator(".day-grid, .notes-card, .trend-main"),
    ).toHaveCount(0);
  }
});
