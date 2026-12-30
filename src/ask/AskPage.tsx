import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Bookmark,
  Square,
} from "lucide-react";
import { AppLayout } from "../components/AppLayout";
import { Dialog } from "../components/Dialog";
import { moods, pretty, todayKey } from "../domain/journal";
import {
  proposalSchema,
  querySchema,
  previewFromEvents,
  artifactSchema,
  type NamedView,
} from "../../ask/contracts";
import {
  askApi,
  generationEnabled,
  type AskApi,
  type AskState,
  type RunRecord,
  type Intent,
} from "./api";
import { Canvas } from "./Canvas";

export default function AskPage({
  client,
  timezone,
  api: providedApi,
}: {
  client?: SupabaseClient;
  timezone: string;
  api?: AskApi;
}) {
  const api = useMemo(
    () => providedApi ?? askApi(client!),
    [providedApi, client],
  );
  const [state, setState] = useState<AskState>();
  const [thread, setThread] = useState<string>();
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [view, setView] = useState<NamedView>();
  const [prompt, setPrompt] = useState("");
  const [tab, setTab] = useState<"chat" | "view">("chat");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [intent, setIntent] = useState<Intent>();
  const [notice, setNotice] = useState("");
  const [nameDialog, setNameDialog] = useState<{
    action: "save" | "rename";
    kind: "thread" | "view";
    id: string;
  }>();
  const [name, setName] = useState("");
  const alive = useRef(true),
    generation = useRef(0),
    request = useRef<AbortController | null>(null);
  const consentRef = useRef(false);
  const pendingRef = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
    };
  }, []);
  const load = useCallback(async () => {
    const result = await api.call<AskState>({ action: "state" });
    if (!alive.current) return;
    consentRef.current = !!result.consent?.enabled;
    setState(result);
    if (!result.consent?.enabled) {
      setIntent(undefined);
      setView(undefined);
    }
  }, [api]);
  useEffect(() => {
    const refresh = () => {
      void load().catch(() => {
        if (alive.current)
          setError("Ask jus. could not load. Check your connection and retry.");
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);
  const latest = runs.at(-1);
  const running =
    latest?.status === "running" && Date.parse(latest.deadline) > Date.now();
  useEffect(() => {
    if (!thread) return;
    let active = true,
      loading = false;
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const result = await api.call<RunRecord[]>(
          { action: "thread", id: thread },
          controller.signal,
        );
        if (active && current === generation.current) setRuns(result);
      } catch {
        if (active)
          setError("Conversation could not refresh. Reopen it to reconnect.");
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 1000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
    };
  }, [thread, api]);
  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [runs]);
  const work = useCallback(async (fn: () => Promise<void>) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (alive.current)
        setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      pendingRef.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);
  async function consent(enabled: boolean) {
    // Tear down current journal bridge immediately when withdrawing consent.
    if (!enabled) {
      consentRef.current = false;
      setView(undefined);
      setIntent(undefined);
    }
    await api.call({ action: "consent", enabled });
    await load();
  }
  async function send() {
    if (!prompt.trim() || running || !consentRef.current || !generationEnabled)
      return;
    const question = prompt.trim();
    await work(async () => {
      let id = thread;
      if (!id) {
        const t = await api.call<{ id: string }>({
          action: "createThread",
          name: question.slice(0, 80),
        });
        id = t.id;
        setThread(id);
        setRuns([]);
      }
      await api.call({
        action: "generate",
        threadId: id,
        prompt: question,
        ...(view ? { viewId: view.id } : {}),
      });
      if (!alive.current) return;
      setPrompt("");
      setView(undefined);
      setRuns(await api.call<RunRecord[]>({ action: "thread", id }));
      await load();
    });
  }
  const preview = useMemo(
    () => (latest ? previewFromEvents(latest.events) : null),
    [latest],
  );
  const artifactJson = JSON.stringify(
    view?.artifact ??
      (latest?.status === "complete" ? latest.artifact : null) ??
      preview,
  );
  // Polling a conversation must not remount a finished form or lose input.
  const artifact = useMemo(
    () => JSON.parse(artifactJson) as Partial<import("./api").Artifact> | null,
    [artifactJson],
  );
  const complete =
    !!view || (latest?.status === "complete" && !!latest.artifact);
  const bridge = useCallback(
    async (name: string, args: unknown) => {
      if (!alive.current || !consentRef.current)
        throw new Error("Consent required");
      if (name === "getContext") return { today: todayKey(timezone), timezone };
      if (name === "getJournal")
        return api.call({ action: "query", query: querySchema.parse(args) });
      if (name === "proposeChange") {
        if (!complete) throw new Error("Wait for generation to finish");
        const proposal = proposalSchema.parse(args);
        if (pendingRef.current) throw new Error("A request is pending");
        const result = await api.call<Intent>({ action: "propose", proposal });
        if (alive.current && consentRef.current) {
          setIntent(result);
          setTab("view");
          return { status: "awaiting-confirmation" };
        }
        throw new Error("Access changed");
      }
      throw new Error("Unsupported bridge operation");
    },
    [api, timezone, complete],
  );
  const enabled = !!state?.consent?.enabled;
  return (
    <AppLayout pageClassName="ask-page">
      <header className="ask-heading">
        <div>
          <div className="eyebrow">A LITTLE SPACE TO EXPLORE</div>
          <h1>Ask jus.</h1>
          <p className="secondary">Your journal, seen your way.</p>
        </div>
        <MessageCircle aria-hidden="true" size={32} />
      </header>
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          <button className="text-btn" onClick={() => void work(load)}>
            Retry
          </button>
        </p>
      )}
      {!state && !error && <p role="status">Preparing Ask jus.…</p>}
      {state && !generationEnabled && (
        <p role="status" className="secondary">
          Ask jus. is still being prepared. Your journal stays available in My
          days.
        </p>
      )}
      {state && !enabled && generationEnabled && (
        <section className="card ask-consent">
          <h2>A little more perspective.</h2>
          <p>
            Ask questions about your days, explore possible patterns, or build
            your own check-in interface.
          </p>
          <p>
            With your permission, Ask jus. sends your questions and requested
            journal dates, moods and notes to OpenAI. Your conversations and
            named views are saved privately in jus.
          </p>
          <p className="secondary">
            OpenAI API data is not used for training by default.
            Abuse-monitoring logs may be retained for up to 30 days, subject to
            provider exceptions. This does not provide diagnosis or establish
            causes.
          </p>
          <p className="secondary">
            You can withdraw permission or delete Ask jus. history in Settings.
            Saved conversations can contain past notes even after you edit your
            journal.
          </p>
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => void work(() => consent(true))}
          >
            Allow journal sharing with OpenAI
          </button>
        </section>
      )}
      {state && (
        <>
          <div className="ask-toolbar">
            <label>
              Conversation
              <select
                className="auth-input"
                aria-label="Conversation"
                value={thread ?? ""}
                disabled={busy}
                onChange={(e) => {
                  setThread(e.target.value || undefined);
                  setRuns([]);
                  setView(undefined);
                  setNotice("");
                }}
              >
                <option value="">New conversation</option>
                {state.threads.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="outline-button"
              disabled={busy || running}
              onClick={() => {
                setThread(undefined);
                setRuns([]);
                setView(undefined);
                setPrompt("");
              }}
            >
              <Plus size={17} aria-hidden="true" />
              New
            </button>
            <label>
              Saved view
              <select
                className="auth-input"
                aria-label="Saved view"
                value={view?.id ?? ""}
                disabled={busy || !enabled}
                onChange={(e) => {
                  setView(state.views.find((v) => v.id === e.target.value));
                  setRefreshKey((k) => k + 1);
                  setTab("view");
                  setNotice("");
                }}
              >
                <option value="">Conversation canvas</option>
                {state.views.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {(thread || view) && (
              <button
                className="text-btn"
                disabled={busy || running}
                onClick={() => {
                  setName(
                    view?.name ??
                      state.threads.find((t) => t.id === thread)?.name ??
                      "",
                  );
                  setNameDialog({
                    action: "rename",
                    kind: view ? "view" : "thread",
                    id: view?.id ?? thread!,
                  });
                }}
              >
                Rename
              </button>
            )}
            {(thread || view) && (
              <button
                className="text-btn"
                disabled={busy || running}
                onClick={() =>
                  void work(async () => {
                    if (
                      !window.confirm(
                        `Delete this ${view ? "saved view" : "conversation"}?`,
                      )
                    )
                      return;
                    await api.call({
                      action: "delete",
                      kind: view ? "view" : "thread",
                      id: view?.id ?? thread,
                    });
                    if (view) setView(undefined);
                    else {
                      setThread(undefined);
                      setRuns([]);
                    }
                    await load();
                  })
                }
              >
                Delete
              </button>
            )}
          </div>
          <div
            className="ask-tabs"
            role="tablist"
            aria-label="Ask jus. workspace"
          >
            {(["chat", "view"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                tabIndex={tab === t ? 0 : -1}
                aria-selected={tab === t}
                aria-controls={`ask-${t}`}
                id={`ask-tab-${t}`}
                onKeyDown={(e) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                  ) {
                    e.preventDefault();
                    const next =
                      e.key === "Home"
                        ? "chat"
                        : e.key === "End"
                          ? "view"
                          : t === "chat"
                            ? "view"
                            : "chat";
                    setTab(next);
                    document.getElementById(`ask-tab-${next}`)?.focus();
                  }
                }}
                onClick={() => setTab(t)}
              >
                {t === "chat" ? "Chat" : "View"}
              </button>
            ))}
          </div>
          <div className={`ask-workspace ask-show-${tab}`}>
            <section
              className="card ask-chat"
              id="ask-chat"
              aria-label="Conversation"
            >
              <div
                className="ask-messages"
                ref={scroll}
                aria-live="polite"
                aria-relevant="additions text"
              >
                {!runs.length && (
                  <div className="ask-empty">
                    <MessageCircle size={32} aria-hidden="true" />
                    <h2>What would you like to notice?</h2>
                    <p>
                      Try “Compare my weekdays over the last three months” or
                      “Build a simple check-in for today”.
                    </p>
                  </div>
                )}
                {runs.map((r) => (
                  <article className="ask-turn" key={r.id}>
                    <p className="ask-question">{r.prompt}</p>
                    {r.events
                      .filter((e) => e.type === "TEXT_MESSAGE_CONTENT")
                      .map((e, i) => (
                        <span key={i}>{String(e.delta ?? "")}</span>
                      ))}
                    {r.status === "running" &&
                    Date.parse(r.deadline) > Date.now() ? (
                      <p className="secondary">Creating your response…</p>
                    ) : (
                      r.status !== "complete" && (
                        <p className="secondary">
                          Generation stopped before completion. Your journal has
                          not changed. Try a narrower request or a new
                          conversation.
                        </p>
                      )
                    )}
                  </article>
                ))}
              </div>
              <form
                className="ask-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <label htmlFor="ask-prompt">
                  A question, a check-in, a different perspective…
                </label>
                <textarea
                  id="ask-prompt"
                  value={prompt}
                  maxLength={4000}
                  disabled={!enabled || busy || running || !generationEnabled}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                />
                <div className="ask-composer-actions">
                  <small className="secondary">
                    {state.remainingTurns} AI turns left today · resets at
                    midnight UTC
                  </small>
                  {running ? (
                    <button
                      type="button"
                      className="outline-button"
                      disabled={busy}
                      onClick={() =>
                        void work(async () => {
                          await api.call({ action: "stop", runId: latest!.id });
                        })
                      }
                    >
                      <Square size={16} aria-hidden="true" />
                      Stop
                    </button>
                  ) : (
                    <button
                      className="primary-button"
                      disabled={
                        busy || !enabled || !prompt.trim() || !generationEnabled
                      }
                    >
                      <Send size={17} aria-hidden="true" />
                      {busy ? "Starting…" : "Ask jus."}
                    </button>
                  )}
                </div>
                {view && (
                  <small>
                    New requests can redesign “{view.name}”. The saved original
                    stays available.
                  </small>
                )}
              </form>
            </section>
            <section
              className="card ask-view"
              id="ask-view"
              aria-label="Generated view"
            >
              <div className="ask-view-toolbar">
                <h2>{view?.name ?? "Your canvas"}</h2>
                <button
                  className="text-btn"
                  disabled={!artifact || !complete || !enabled}
                  onClick={() => {
                    setRefreshKey((k) => k + 1);
                    setNotice(
                      "View refreshed with current journal data. No AI turn used.",
                    );
                  }}
                >
                  <RefreshCw size={17} aria-hidden="true" />
                  Refresh data
                </button>
                {!view && latest?.artifact && latest.status === "complete" && (
                  <button
                    className="text-btn"
                    disabled={!enabled || busy}
                    onClick={() => {
                      setName("");
                      setNameDialog({
                        action: "save",
                        kind: "view",
                        id: latest.id,
                      });
                    }}
                  >
                    <Bookmark size={17} aria-hidden="true" />
                    Save view
                  </button>
                )}
              </div>
              {notice && (
                <p role="status" className="secondary">
                  {notice}
                </p>
              )}
              {enabled && artifact && artifact.html ? (
                <Canvas
                  artifact={artifact}
                  complete={complete}
                  refreshKey={refreshKey}
                  bridge={bridge}
                />
              ) : (
                <div className="ask-empty">
                  <Bookmark size={32} aria-hidden="true" />
                  <h2>A view made for you.</h2>
                  <p>Your generated interface will appear here.</p>
                </div>
              )}
              {!complete && artifact && (
                <p className="secondary" role="status">
                  Preview · interactions become available when generation
                  finishes.
                </p>
              )}
            </section>
          </div>
        </>
      )}
      {intent && (
        <Dialog
          title="Confirm journal change"
          close={() => setIntent(undefined)}
          busy={busy}
        >
          <h2>
            Confirm {intent.operation === "delete" ? "removal" : "check-in"}
          </h2>
          <p>{pretty(intent.day)}</p>
          {intent.previous && (
            <div className="ask-confirm-entry">
              <h3>Currently recorded</h3>
              <p>{moods[intent.previous.mood].meaning}</p>
              <p>{intent.previous.note || "No note"}</p>
            </div>
          )}
          {intent.operation !== "delete" && (
            <div className="ask-confirm-entry">
              <h3>{intent.previous ? "After this change" : "Your check-in"}</h3>
              <p>{intent.mood && moods[intent.mood].meaning}</p>
              <p>{intent.note || "No note"}</p>
            </div>
          )}
          <p className="secondary">
            Only this change will be saved to your journal.
          </p>
          <button
            className="primary-button"
            disabled={busy}
            onClick={() =>
              void work(async () => {
                await api.call({ action: "confirm", intent: intent.id });
                if (!alive.current) return;
                setIntent(undefined);
                setRefreshKey((k) => k + 1);
                setNotice(
                  intent.operation === "delete"
                    ? "Entry removed."
                    : "Your day is saved.",
                );
              })
            }
          >
            {busy
              ? "Saving…"
              : intent.operation === "delete"
                ? "Confirm removal"
                : "Save check-in"}
          </button>
          <button
            className="text-btn"
            disabled={busy}
            onClick={() => setIntent(undefined)}
          >
            Cancel
          </button>
        </Dialog>
      )}
      {nameDialog && (
        <Dialog
          title={nameDialog.action === "save" ? "Save view" : "Rename"}
          close={() => setNameDialog(undefined)}
          busy={busy}
        >
          <h2>
            {nameDialog.action === "save" ? "Keep this view" : "Choose a name"}
          </h2>
          <form
            className="settings-form"
            onSubmit={(e) => {
              e.preventDefault();
              void work(async () => {
                if (nameDialog.action === "save") {
                  const saved = await api.call<NamedView>({
                    action: "saveView",
                    runId: nameDialog.id,
                    name: name.trim(),
                  });
                  setView({
                    ...saved,
                    artifact: artifactSchema.parse(saved.artifact),
                  });
                } else {
                  await api.call({
                    action: "rename",
                    kind: nameDialog.kind,
                    id: nameDialog.id,
                    name: name.trim(),
                  });
                  if (view) setView({ ...view, name: name.trim() });
                }
                setNameDialog(undefined);
                await load();
              });
            }}
          >
            <label>
              Name
              <input
                className="auth-input"
                value={name}
                maxLength={80}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="primary-button" disabled={busy || !name.trim()}>
              Save
            </button>
          </form>
        </Dialog>
      )}
    </AppLayout>
  );
}
