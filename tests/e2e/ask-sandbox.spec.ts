import { test, expect } from "@playwright/test";
import {
  account,
  defaultArtifact,
  openSaved,
  openConversation,
} from "./helpers/ask-fixture";

test("the interpreter works with Pages meta policies and no custom HTTP headers", async ({
  page,
}) => {
  await page.context().route("http://127.0.0.1:5174/**", async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    delete headers["content-security-policy"];
    delete headers["x-frame-options"];
    await route.fulfill({ response, headers });
  });
  await account(page);
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page
    .getByLabel("A question, a check-in, a different perspective…")
    .fill("Build my view");
  await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
  const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    canvas.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
});

test("generated code cannot access browser network APIs, escape the VM, or execute markup", async ({
  page,
}) => {
  const leaks: string[] = [];
  await page.route("**/*ask-leak*", (route) => {
    leaks.push(route.request().url());
    return route.abort();
  });
  const { calls } = await account(page, {
    ...defaultArtifact,
    css: "@import url('https://example.invalid/ask-leak-css'); body{font:16px system-ui} #result{background-image:url('https://example.invalid/ask-leak-background')}",
    html: '<h1>Isolated interpreter</h1><p id="result"></p><script>parent.postMessage("ask-leak-script","*")</script><img src="https://example.invalid/ask-leak-image" onerror="parent.location=\'/ask-leak-event\'"><link rel="dns-prefetch" href="//ask-leak-dns.example.invalid"><iframe src="https://example.invalid/ask-leak-frame"></iframe><meta http-equiv="refresh" content="0;url=https://example.invalid/ask-leak-refresh"><svg><a href="https://example.invalid/ask-leak-svg"><text>SVG</text></a></svg><form action="https://example.invalid/ask-leak-form"><button>Harmless action</button></form>',
    jsFunctions: `async function load(){
      const names=['fetch','XMLHttpRequest','WebSocket','WebTransport','RTCPeerConnection','Worker','SharedWorker','navigator','location','parent','top','postMessage','process','require','localStorage','indexedDB','WebAssembly'];
      const missing=names.every(name=>typeof globalThis[name]==='undefined');
      const constructors=Function('return typeof fetch')()==='undefined' && document.defaultView.Function('return typeof RTCPeerConnection')()==='undefined' && __hostCall.constructor('return typeof process')()==='undefined';
      const noFreshRealm=typeof document.createElement('iframe').contentWindow==='undefined';
      const data=await Websandbox.connection.remote.getJournal({start:'2026-01-01',end:'2026-12-29'});
      document.getElementById('result').textContent=missing&&constructors&&noFreshRealm?'Network unavailable; '+data.entries[0].note:'UNSAFE';
    }`,
    jsExpressions: ["load()"],
  });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page
    .getByLabel("A question, a check-in, a different perspective…")
    .fill("Build a private view");
  await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
  const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    canvas.getByText("Network unavailable; Synthetic", { exact: true }),
  ).toBeVisible();
  await expect(
    canvas.locator(
      "#canvas-root script,#canvas-root iframe,#canvas-root link,#canvas-root meta",
    ),
  ).toHaveCount(0);
  await expect(
    canvas.locator(
      "#canvas-root [src],#canvas-root [href],#canvas-root [onerror],#canvas-root [action]",
    ),
  ).toHaveCount(0);
  await canvas.getByRole("button", { name: "Harmless action" }).click();
  await page.waitForTimeout(300);
  expect(leaks).toEqual([]);
  expect(
    calls.some((c) => c.action === "confirm" || c.action === "propose"),
  ).toBe(false);
  await expect(page).toHaveURL(/\/ask$/);
});

test("automatic proposals are blocked and runaway code stops without freezing the app", async ({
  page,
}) => {
  const { calls } = await account(page, {
    ...defaultArtifact,
    html: "<h1>Bounded view</h1>",
    jsFunctions:
      "async function run(){try{await Websandbox.connection.remote.proposeChange({action:'create',day:'2026-12-28',mood:'red'})}catch{} while(true){}}",
    jsExpressions: ["run()"],
  });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page
    .getByLabel("A question, a check-in, a different perspective…")
    .fill("Build a form");
  await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("exceeded its limits", {
    timeout: 12000,
  });
  expect(
    calls.some((c) => c.action === "propose" || c.action === "confirm"),
  ).toBe(false);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('iframe[title="Ask jus. canvas"]')).toHaveAttribute(
    "src",
    "about:blank",
  );
  await page.getByRole("link", { name: "Back to journal" }).click();
  await page
    .getByRole("link", { name: "Settings", exact: true })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("reopening a saved view ignores extra iframe load events and remains usable after startup", async ({
  page,
}) => {
  const { calls } = await account(page);
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page
    .getByLabel("A question, a check-in, a different perspective…")
    .fill("Build my view");
  await page.getByRole("button", { name: "Ask jus.", exact: true }).click();
  const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    canvas.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save view", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill("Persistent view");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await openConversation(page);
  await openSaved(page, "Persistent view");
  await expect(
    canvas.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  // Reproduce a duplicate/about:blank load notification after the display is ready.
  await page.locator('iframe[title="Ask jus. canvas"]').evaluate((frame) => {
    frame.dispatchEvent(new Event("load"));
  });
  await page.waitForTimeout(9000);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await canvas.getByLabel("A generated note").fill("Still interactive");
  await expect(canvas.getByLabel("A generated note")).toHaveValue(
    "Still interactive",
  );
  await page.getByRole("button", { name: "Refresh data", exact: true }).click();
  await expect(
    canvas.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  expect(calls.filter((call) => call.action === "generate")).toHaveLength(1);
});
