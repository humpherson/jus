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

test("generated radio groups keep mouse and keyboard selections through animated paints", async ({
  page,
}) => {
  const artifact = {
    css: "body{font:16px system-ui}label{display:block;padding:16px;border:1px solid #aac}button{padding:16px}",
    html: '<form><fieldset id="moods" disabled><legend>Pick the mood that fits</legend><label><input type="radio" name="mood" value="green">Good day</label><label><input type="radio" name="mood" value="amber" checked>Okay day</label><label><input type="radio" name="mood" value="red">Hard day</label></fieldset><label>What stood out?<textarea id="note"></textarea></label><button>Review check-in</button><p id="selection"></p><p id="tick"></p></form>',
    jsFunctions:
      "Websandbox.connection.remote.getContext({}).then(()=>{document.getElementById('moods').disabled=false});let tick=0;setInterval(()=>{document.getElementById('tick').textContent=String(++tick)},80);document.querySelector('form').onsubmit=e=>{e.preventDefault();document.getElementById('selection').textContent=document.querySelector('input[name=mood]:checked').value}",
    jsExpressions: [],
  };
  await account(page, artifact, { seeded: true });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await openSaved(page);
  const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(canvas.getByLabel("Okay day", { exact: true })).toBeChecked();
  await canvas.getByLabel("Good day", { exact: true }).check();
  await page.waitForTimeout(350);
  await expect(canvas.getByLabel("Good day", { exact: true })).toBeChecked();
  await expect(
    canvas.getByLabel("Okay day", { exact: true }),
  ).not.toBeChecked();
  await canvas.getByRole("button", { name: "Review check-in" }).click();
  await expect(canvas.locator("#selection")).toHaveText("green");
  await canvas.getByText("Hard day", { exact: true }).click();
  await page.waitForTimeout(350);
  await expect(canvas.getByLabel("Hard day", { exact: true })).toBeChecked();
  await canvas.getByRole("button", { name: "Review check-in" }).click();
  await expect(canvas.locator("#selection")).toHaveText("red");
  await canvas.getByLabel("Hard day", { exact: true }).focus();
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(350);
  await expect(canvas.getByLabel("Okay day", { exact: true })).toBeChecked();
});

for (const width of [390, 1440])
  test(`Ask dates use full ordinal labels while ISO form values survive at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const artifact = {
      css: defaultArtifact.css + "#date{text-transform:uppercase}",
      html: '<h1 id="date">2026-12-30</h1><p id="range">2026-12-29 – 2026-12-30</p><p id="helper"></p><svg role="img" aria-label="Moods on 2026-12-30" viewBox="0 0 500 40"><text y="25">30 Dec 2026</text></svg><form><label for="machine">Choose day</label><input id="machine" type="date" value="2026-12-30"><label for="note">A generated note</label><textarea id="note">On 2026-12-30</textarea><button>Review date</button></form><code>2026-12-30</code><p data-jus-verbatim>Literal note: 2026-12-30</p>',
      jsFunctions:
        "document.getElementById('helper').textContent=Websandbox.formatDate('2026-12-30');document.querySelector('form').onsubmit=async e=>{e.preventDefault();await Websandbox.connection.remote.proposeChange({action:'create',day:document.getElementById('machine').value,mood:'amber',note:document.getElementById('note').value})}",
      jsExpressions: [],
    };
    const { calls } = await account(page, artifact, { seeded: true });
    await page
      .getByRole("button", { name: "Allow journal sharing with OpenAI" })
      .click();
    await openSaved(page);
    const canvas = page.frameLocator('iframe[title="Ask jus. canvas"]');
    const full = "Wednesday, 30th December 2026";
    await expect(canvas.getByRole("heading", { name: full })).toBeVisible();
    await expect(canvas.locator("#helper")).toHaveText(full);
    await expect(canvas.locator("#date")).toHaveCSS("text-transform", "none");
    await expect(canvas.locator("#range")).toHaveText(
      `Tuesday, 29th December 2026 – ${full}`,
    );
    await expect(
      canvas.getByRole("img", { name: `Moods on ${full}` }),
    ).toBeVisible();
    await expect(canvas.locator("svg text")).toHaveText(full);
    await expect(canvas.getByLabel("Choose day")).toHaveValue("2026-12-30");
    await expect(canvas.getByLabel("A generated note")).toHaveValue(
      "On 2026-12-30",
    );
    await expect(canvas.locator("code")).toHaveText("2026-12-30");
    await expect(canvas.locator("[data-jus-verbatim]")).toHaveText(
      "Literal note: 2026-12-30",
    );
    await canvas.getByRole("button", { name: "Review date" }).click();
    const confirmation = page.getByRole("dialog", {
      name: "Confirm journal change",
    });
    await expect(confirmation.getByText(full, { exact: true })).toBeVisible();
    expect(
      calls.find((call) => call.action === "propose")?.proposal,
    ).toMatchObject({ day: "2026-12-30", note: "On 2026-12-30" });
    expect(calls.filter((call) => call.action === "confirm")).toHaveLength(0);
  });

test("slow worker downloads keep the saved view loading without a false runtime limit", async ({
  page,
}) => {
  await account(page, defaultArtifact, { seeded: true });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let downloading = false;
  await page.route("**/*.wasm", async (route) => {
    downloading = true;
    await held;
    await route.continue();
  });
  await openSaved(page);
  await expect.poll(() => downloading).toBe(true);
  await page.waitForTimeout(9500);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "Loading your view…" }),
  ).toBeVisible();
  release();
  const frame = page.frameLocator('iframe[title="Ask jus. canvas"]');
  await expect(
    frame.getByText("1 recorded days", { exact: true }),
  ).toBeVisible();
  await frame.getByLabel("A generated note").fill("Still interactive");
  await expect(frame.getByLabel("A generated note")).toHaveValue(
    "Still interactive",
  );
});
test("generated script failures are distinct from resource limits and omit private exception text", async ({
  page,
}) => {
  await account(
    page,
    {
      ...defaultArtifact,
      jsFunctions: "throw new Error('Private text must not be displayed')",
      jsExpressions: [],
    },
    { seeded: true },
  );
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await openSaved(page);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("The generated view could not run.");
  await expect(alert).not.toContainText("exceeded its limits");
  await expect(alert).not.toContainText("Private text");
});

test("failed engine downloads offer a workspace reload without claiming a script limit", async ({
  page,
}) => {
  await account(page, defaultArtifact, { seeded: true });
  await page
    .getByRole("button", { name: "Allow journal sharing with OpenAI" })
    .click();
  await page.route("**/*.wasm", (route) => route.abort());
  await openSaved(page);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "The view engine could not finish loading.",
  );
  await expect(
    alert.getByRole("button", { name: "Reload workspace" }),
  ).toBeVisible();
  await expect(alert).not.toContainText("exceeded its limits");
});
