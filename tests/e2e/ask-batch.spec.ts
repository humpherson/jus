import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { account, openSaved } from "./helpers/ask-fixture";

const artifact = {
  css: "body{margin:0;padding:16px;background:#f7faff;color:#142b48;font:16px system-ui}label{display:block;margin:12px 0}select,textarea,button{display:block;min-height:44px;max-width:100%;font:inherit}textarea{width:100%;box-sizing:border-box}button{background:#183b66;color:#fff;border:0;padding:12px;border-radius:8px}",
  html: `<h1>Check in for two days</h1><form id="batch"><label>First mood<select id="first"><option value="green">Good day</option><option value="amber">Okay day</option><option value="red">Hard day</option></select></label><label>First note<textarea id="note1"></textarea></label><label>Second mood<select id="second"><option value="amber">Okay day</option><option value="green">Good day</option><option value="red">Hard day</option></select></label><label>Second note<textarea id="note2"></textarea></label><button>Review two days</button><p id="result"></p><p id="count"></p></form>`,
  jsFunctions: `async function initialise(){const data=await Websandbox.connection.remote.getJournal({start:'2026-12-01',end:'2026-12-29'});document.getElementById('count').textContent=data.entries.length+' recorded days';document.getElementById('batch').onsubmit=async e=>{e.preventDefault();await Websandbox.connection.remote.proposeChanges({changes:[{action:'create',day:'2026-12-28',mood:document.getElementById('first').value,note:document.getElementById('note1').value},{action:'update',day:'2026-12-29',mood:document.getElementById('second').value,note:document.getElementById('note2').value}]});document.getElementById('result').textContent='Awaiting confirmation'}}`,
  jsExpressions: ["initialise()"],
};

async function open(page: import("@playwright/test").Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  const fixture = await account(page, artifact, { seeded: true });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await openSaved(page);
  const frame = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    frame.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  return { ...fixture, frame };
}
for (const width of [320, 390, 1440]) {
  test(`bulk check-ins review all days, cancel safely and save together at ${width}px`, async ({
    page,
  }) => {
    const { frame, calls } = await open(page, width);
    await frame.getByLabel("First mood").selectOption("green");
    await frame.getByLabel("First note").fill("A quiet walk");
    await frame.getByLabel("Second mood").selectOption("red");
    await frame.getByLabel("Second note").fill("A difficult commute");
    await frame.getByRole("button", { name: "Review two days" }).click();
    const dialog = page.getByRole("dialog", {
      name: "Confirm journal changes",
      exact: true,
    });
    await expect(
      dialog.getByRole("heading", { name: "Review 2 days" }),
    ).toBeVisible();
    for (const text of [
      "Monday, 28th December 2026",
      "Tuesday, 29th December 2026",
      "Existing synthetic note",
      "A quiet walk",
      "A difficult commute",
    ])
      await expect(dialog.getByText(text, { exact: true })).toBeVisible();
    expect(calls.filter((c) => c.action === "confirmBatch")).toHaveLength(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    const bounds = (await dialog.boundingBox())!;
    expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThan(2);
    await page.screenshot({
      path: `test-results/ask-batch-review-${width}.png`,
    });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(calls.filter((c) => c.action === "confirmBatch")).toHaveLength(0);
    await expect(frame.getByLabel("Second note")).toHaveValue(
      "A difficult commute",
    );
    await frame.getByRole("button", { name: "Review two days" }).click();
    await dialog.getByRole("button", { name: "Save 2 days" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText("2 days saved to your journal.", { exact: true }),
    ).toBeVisible();
    await expect(
      frame.getByText("2 recorded days", { exact: true }),
    ).toBeVisible();
    expect(calls.filter((c) => c.action === "confirmBatch")).toHaveLength(1);
    expect(calls.filter((c) => c.action === "confirm")).toHaveLength(0);
    expect(calls.filter((c) => c.action === "generate")).toHaveLength(0);
    expect(calls.find((c) => c.action === "proposeBatch")?.changes).toEqual([
      {
        action: "create",
        day: "2026-12-28",
        mood: "green",
        note: "A quiet walk",
      },
      {
        action: "update",
        day: "2026-12-29",
        mood: "red",
        note: "A difficult commute",
      },
    ]);
  });
}
test("a rejected bulk confirmation keeps the full review open and reports that nothing was saved", async ({
  page,
}) => {
  const { frame } = await open(page);
  await page.route("**/functions/v1/ask-jus", async (route) => {
    if (route.request().postDataJSON()?.action === "confirmBatch")
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          message:
            "No days were saved. An entry changed; reload and review all days again.",
        }),
      });
    else await route.fallback();
  });
  await frame.getByRole("button", { name: "Review two days" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Confirm journal changes",
    exact: true,
  });
  await dialog.getByRole("button", { name: "Save 2 days" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("No days were saved");
  await expect(dialog.getByText("Monday, 28th December 2026")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    frame.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("2 days saved to your journal.", { exact: true }),
  ).toHaveCount(0);
});
test("bulk proposals cannot auto-open confirmation when a saved canvas mounts", async ({
  page,
}) => {
  const automatic = {
    ...artifact,
    jsExpressions: [
      ...artifact.jsExpressions,
      `Websandbox.connection.remote.proposeChanges({changes:[{action:'create',day:'2026-12-28',mood:'green',note:'Automatic'}]}).catch(()=>{document.getElementById('result').textContent='Automatic proposal blocked'})`,
    ],
  };
  const { calls } = await account(page, automatic, { seeded: true });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await openSaved(page);
  await expect(
    page
      .frameLocator('iframe[title="Ask jus. canvas"]')
      .getByText("Automatic proposal blocked"),
  ).toBeVisible();
  expect(
    calls.filter(
      (c) => c.action === "proposeBatch" || c.action === "confirmBatch",
    ),
  ).toHaveLength(0);
  await expect(
    page.getByRole("dialog", { name: "Confirm journal changes", exact: true }),
  ).toHaveCount(0);
});
