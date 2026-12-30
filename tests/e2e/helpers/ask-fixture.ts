import { expect, type Page } from "@playwright/test";
import { e2eEnvironment } from "../../../e2e-config";
export const origin = "http://127.0.0.1:5174";
export const owner = "00000000-0000-4000-8000-000000000001",
  thread = "10000000-0000-4000-8000-000000000001",
  run = "20000000-0000-4000-8000-000000000001",
  viewId = "30000000-0000-4000-8000-000000000001";
export const defaultArtifact = {
  css: "body{font:16px system-ui;color:#244f78;background:#f5f9ff;padding:16px;margin:0}button{min-height:44px;margin:12px 0}textarea{display:block;width:100%;box-sizing:border-box}svg{max-width:100%}",
  html: '<h1>My own journal view</h1><p id="count">Loading</p><svg role="img" aria-label="Generated mood chart" viewBox="0 0 200 40"><rect width="100" height="35" fill="#3975aa"/></svg><form><label for="note">A generated note</label><textarea id="note"></textarea><button>Propose check-in</button><p id="result"></p></form>',
  jsFunctions:
    "async function initialise(){const {entries}=await Websandbox.connection.remote.getJournal({start:'2026-01-01',end:'2026-12-29'});document.getElementById('count').textContent=entries.length+' recorded days';document.querySelector('form').onsubmit=async e=>{e.preventDefault();await Websandbox.connection.remote.proposeChange({action:'create',day:'2026-12-28',mood:'amber',note:document.getElementById('note').value});document.getElementById('result').textContent='Awaiting confirmation'}}",
  jsExpressions: ["initialise()"],
};
export async function account(
  page: Page,
  artifact = defaultArtifact,
  options: {
    seeded?: boolean;
    answer?: string;
    remainingTurns?: number;
    status?: "running" | "complete";
    deadline?: string;
    threadName?: string;
    viewName?: string;
  } = {},
) {
  const user = {
    id: owner,
    aud: "authenticated",
    role: "authenticated",
    email: "ask@example.invalid",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  };
  const encode = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`;
  let allowed = false,
    generated = !!options.seeded,
    saved = !!options.seeded,
    entries = 1,
    pendingBatchCreates = 0;
  let answer =
    options.answer ??
    "Here is your personalised view.\n\n### Your journal summary\n\n| Scope | Coverage |\n| --- | --- |\n| Synthetic period | Recorded days |";
  let status = options.status ?? "complete";
  let savedName = options.viewName ?? "My saved view",
    threadName = options.threadName ?? "My reflection";
  const calls: Record<string, unknown>[] = [];
  await page.route(`${e2eEnvironment.VITE_SUPABASE_URL}/**`, async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const body = req.postData() ? JSON.parse(req.postData()!) : {};
    let data: unknown = [];
    if (path === "/auth/v1/token")
      data = {
        access_token: token,
        refresh_token: "fixture",
        expires_in: 3600,
        token_type: "bearer",
        user,
      };
    if (path === "/auth/v1/user") data = user;
    if (path.endsWith("get_or_create_journal_timezone")) data = "Europe/London";
    if (path.endsWith("ask-jus")) {
      calls.push(body);
      switch (body.action) {
        case "state":
          data = {
            consent: { enabled: allowed, version: owner },
            threads: generated ? [{ id: thread, name: threadName }] : [],
            views: saved ? [{ id: viewId, name: savedName, artifact }] : [],
            remainingTurns: options.remainingTurns ?? (generated ? 4 : 5),
          };
          break;
        case "consent":
          allowed = body.enabled;
          data = { ok: true };
          break;
        case "createThread":
          data = { id: thread };
          break;
        case "generate":
          generated = true;
          data = { runId: run };
          break;
        case "thread":
          data = generated
            ? [
                {
                  id: run,
                  prompt: "Build my view",
                  status,
                  events: [
                    {
                      type: "TEXT_MESSAGE_CONTENT",
                      messageId: "a",
                      delta: answer,
                    },
                  ],
                  messages: [],
                  artifact: status === "complete" ? artifact : null,
                  created_at: new Date().toISOString(),
                  deadline:
                    options.deadline ??
                    new Date(Date.now() + 90000).toISOString(),
                },
              ]
            : [];
          break;
        case "query":
          data = {
            entries: Array.from({ length: entries }, (_, i) => ({
              day: `2026-12-${i + 1}`,
              mood: "amber",
              note: "Synthetic",
              revision: 1,
            })),
            nextBefore: null,
            today: "2026-12-29",
            timezone: "Europe/London",
          };
          break;
        case "propose":
          data = {
            id: run,
            operation: body.proposal.action,
            day: body.proposal.day,
            mood: body.proposal.mood,
            note: body.proposal.note,
            previous: null,
          };
          break;
        case "proposeBatch":
          pendingBatchCreates = body.changes.filter(
            (p: { action: string }) => p.action === "create",
          ).length;
          data = {
            id: run,
            changes: body.changes.map(
              (p: {
                action: string;
                day: string;
                mood: string;
                note: string;
              }) => ({
                operation: p.action,
                day: p.day,
                mood: p.mood,
                note: p.note,
                previous:
                  p.action === "update"
                    ? { mood: "amber", note: "Existing synthetic note" }
                    : null,
              }),
            ),
          };
          break;
        case "confirmBatch":
          entries += pendingBatchCreates;
          data = { ok: true };
          break;
        case "confirm":
          entries++;
          data = { ok: true };
          break;
        case "saveView":
          saved = true;
          savedName = body.name;
          data = { id: viewId, name: savedName, artifact };
          break;
        case "rename":
          if (body.kind === "view") savedName = body.name;
          else threadName = body.name;
          data = { ok: true };
          break;
        case "delete":
          if (body.kind === "view") saved = false;
          else generated = false;
          data = { ok: true };
          break;
        case "stop":
          status = "complete";
          data = { ok: true };
          break;
        default:
          data = { ok: true };
      }
    }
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
  await page.goto(`${origin}/ask`);
  return {
    calls,
    setAnswer: (text: string) => {
      answer = text;
    },
    finish: () => {
      status = "complete";
    },
  };
}

export async function openSaved(page: Page, name = "My saved view") {
  await page.getByRole("button", { name: "Open library", exact: true }).click();
  await page.getByRole("tab", { name: /^Saved views/ }).click();
  await page.getByRole("button", { name: `Open ${name}`, exact: true }).click();
}
export async function openConversation(page: Page, name = "My reflection") {
  await page.getByRole("button", { name: "Open library", exact: true }).click();
  await page.getByRole("tab", { name: /^Conversations/ }).click();
  await page.getByRole("button", { name: `Open ${name}`, exact: true }).click();
}
