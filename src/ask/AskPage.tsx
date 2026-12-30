import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MessageCircle,
  Plus,
  RefreshCw,
  Bookmark,
  Square,
  ArrowLeft,
  ArrowUpRight,
  ArrowDown,
  Library as LibraryIcon,
  PanelRightClose,
  PanelRightOpen,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import { logoUrl } from "../brand";
import { Library } from "./Library";
import { useConversationScroll } from "./useConversationScroll";
import { Dialog } from "../components/Dialog";
import { moods, todayKey } from "../domain/journal";
import { formatAskDate } from "../../ask/date-format";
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
import { Canvas, CanvasLoading } from "./Canvas";
import { Answer } from "./Answer";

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
  const [chatOpen, setChatOpen] = useState(true);
  const [desktop, setDesktop] = useState(
    () => window.matchMedia?.("(min-width: 1024px)").matches ?? true,
  );
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{
    kind: "thread" | "view";
    id: string;
    name: string;
  }>();
  const libraryButton = useRef<HTMLButtonElement>(null);
  const librarySearch = useRef<HTMLInputElement>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [threadRefreshKey, setThreadRefreshKey] = useState(0);
  const [threadLoading, setThreadLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [intent, setIntent] = useState<Intent>();
  const [notice, setNotice] = useState("");
  const [nameDialog, setNameDialog] = useState<{
    action: "save" | "rename";
    kind: "thread" | "view";
    id: string;
  }>();
  const [name, setName] = useState("");
  const restoreLibraryFocus = useRef(false);
  useEffect(() => {
    // Closing a mutation dialog can precede its state reload. Wait for the
    // destination to be enabled and native dialog cleanup to finish before focusing.
    if (!restoreLibraryFocus.current || busy || nameDialog || deleteDialog)
      return;
    const target = libraryOpen ? librarySearch.current : libraryButton.current;
    if (!target || target.disabled) return;
    restoreLibraryFocus.current = false;
    target.focus();
  }, [busy, libraryOpen, nameDialog, deleteDialog]);
  const alive = useRef(true),
    generation = useRef(0),
    request = useRef<AbortController | null>(null);
  const consentRef = useRef(false);
  const pendingRef = useRef(false);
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
    if (!thread || !state?.consent?.enabled) return;
    let active = true,
      loading = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const current = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    async function refresh() {
      if (loading) return;
      clearTimeout(timer);
      loading = true;
      try {
        const result = await api.call<RunRecord[]>(
          { action: "thread", id: thread },
          controller.signal,
        );
        if (active && current === generation.current) {
          setRuns(result);
          const last = result.at(-1);
          if (
            last?.status === "running" &&
            Date.parse(last.deadline) > Date.now() &&
            document.visibilityState === "visible"
          )
            timer = setTimeout(() => void refresh(), 1000);
        }
      } catch {
        if (active)
          setError("Conversation could not refresh. Reopen it to reconnect.");
      } finally {
        if (active && current === generation.current) setThreadLoading(false);
        loading = false;
      }
    }
    void refresh();
    const visibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [thread, api, threadRefreshKey, state?.consent?.enabled]);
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
    if (
      !prompt.trim() ||
      running ||
      !consentRef.current ||
      !generationEnabled ||
      (state?.remainingTurns ?? 0) <= 0
    )
      return;
    const question = prompt.trim();
    conversation.jumpToLatest();
    await work(async () => {
      setSubmitting(true);
      try {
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
        setThreadRefreshKey((key) => key + 1);
        await load();
      } finally {
        if (alive.current) setSubmitting(false);
      }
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
  const exhausted = !!state && state.remainingTurns <= 0;
  const title = view?.name ?? "Your canvas";
  const messages = useMemo(
    () =>
      JSON.stringify(
        runs.map((run) => [
          run.id,
          run.prompt,
          run.status,
          run.events
            .filter((event) => event.type === "TEXT_MESSAGE_CONTENT")
            .map((event) => [event.messageId, event.delta]),
        ]),
      ),
    [runs],
  );
  const conversation = useConversationScroll(
    thread,
    messages,
    desktop ? chatOpen : tab === "chat",
    runs.length > 0,
  );
  function focusComposer(text?: string) {
    if (text) setPrompt(text);
    setChatOpen(true);
    setTab("chat");
    requestAnimationFrame(() => promptInput.current?.focus());
  }
  function newConversation() {
    setThreadLoading(false);
    setThread(undefined);
    setRuns([]);
    setView(undefined);
    setPrompt("");
    setNotice("");
    focusComposer();
  }
  function openItem(kind: "thread" | "view", id: string) {
    setThreadLoading(kind === "thread");
    if (kind === "view") {
      setView(state?.views.find((item) => item.id === id));
      setRefreshKey((key) => key + 1);
      setTab("view");
    } else {
      setThread(id);
      setThreadRefreshKey((key) => key + 1);
      setRuns([]);
      setView(undefined);
      setChatOpen(true);
      setTab("chat");
    }
    setNotice("");
    setLibraryOpen(false);
  }
  function closeNameDialog() {
    restoreLibraryFocus.current = true;
    setNameDialog(undefined);
  }
  function closeDeleteDialog() {
    setDeleteDialog(undefined);
  }
  return (
    <main
      className={`ask-studio ${chatOpen ? "" : "ask-chat-closed"} ask-show-${tab}`}
      tabIndex={-1}
      id="ask-main"
    >
      {state && (enabled || !generationEnabled) && (
        <a
          href="#ask-canvas-title"
          className="skip-link"
          onClick={() => {
            setTab("view");
            requestAnimationFrame(() =>
              document.getElementById("ask-canvas-title")?.focus(),
            );
          }}
        >
          Skip to canvas
        </a>
      )}
      <header className="studio-topbar">
        <Link to="/" className="studio-back" aria-label="Back to journal">
          <ArrowLeft size={19} aria-hidden="true" />
          <span>Back</span>
        </Link>
        <div className="studio-brand">
          <img src={logoUrl} alt="" width={30} height={30} />
          <h1>
            Ask jus<span>.</span>
          </h1>
        </div>
        <span className="studio-private">
          <span aria-hidden="true">•</span> A little space of your own
        </span>
        <div className="studio-actions">
          <button
            className="studio-button"
            disabled={!enabled || busy || running}
            onClick={newConversation}
            aria-label="New conversation"
          >
            <Plus size={18} aria-hidden="true" />
            <span>New</span>
          </button>
          <button
            ref={libraryButton}
            className="studio-button"
            disabled={!state || busy}
            onClick={() => setLibraryOpen(true)}
            aria-haspopup="dialog"
            aria-label="Open library"
          >
            <LibraryIcon size={18} aria-hidden="true" />
            <span>Library</span>
          </button>
          {state && (enabled || !generationEnabled) && (
            <button
              className="studio-button studio-chat-toggle"
              aria-label={chatOpen ? "Hide conversation" : "Show conversation"}
              aria-expanded={chatOpen}
              aria-controls="ask-chat"
              onClick={() => setChatOpen((open) => !open)}
            >
              {chatOpen ? (
                <PanelRightClose size={19} aria-hidden="true" />
              ) : (
                <PanelRightOpen size={19} aria-hidden="true" />
              )}
              <span>Conversation</span>
            </button>
          )}
        </div>
      </header>
      {error && (
        <div role="alert" className="studio-banner studio-error">
          {error}
          <button
            className="text-btn"
            onClick={() =>
              void work(async () => {
                await load();
                setThreadRefreshKey((key) => key + 1);
              })
            }
          >
            Retry
          </button>
        </div>
      )}
      {!state && !error && (
        <div role="status" className="studio-banner">
          Opening your studio…
        </div>
      )}
      {state && !generationEnabled && (
        <div role="status" className="studio-banner">
          Ask jus. is still being prepared. Your journal stays available in My
          days.
        </div>
      )}
      {state && !enabled && generationEnabled && (
        <div className="studio-consent-wrap">
          <section
            className="studio-consent"
            aria-labelledby="ask-consent-title"
          >
            <span className="studio-kicker">A NEW WAY TO NOTICE</span>
            <h2 id="ask-consent-title">
              A little more
              <br />
              perspective.
            </h2>
            <p>
              Make room for a different view of your days. Ask a question,
              explore a pattern, or create a check-in that feels like you.
            </p>
            <p>
              With your permission, Ask jus. sends your questions and requested
              journal dates, moods and notes to OpenAI. Conversations and named
              views are saved privately in jus.
            </p>
            <details>
              <summary>A little about your privacy</summary>
              <p>
                OpenAI API data is not used for training by default.
                Abuse-monitoring logs may be retained for up to 30 days, subject
                to provider exceptions. This does not provide diagnosis or
                establish causes.
              </p>
              <p>
                Withdraw permission or delete Ask jus. history in Settings.
                Saved conversations can contain past notes even after journal
                edits.
              </p>
            </details>
            <button
              className="primary-button"
              disabled={busy}
              onClick={() => void work(() => consent(true))}
            >
              Allow journal sharing with OpenAI
              <ArrowUpRight size={18} aria-hidden="true" />
            </button>
            <Link to="/settings" className="text-btn">
              Manage permissions in Settings
            </Link>
          </section>
          <div className="studio-consent-art" aria-hidden="true">
            <img src={logoUrl} alt="" />
            <span>
              More than
              <br />
              one way
              <br />
              <i>to see it.</i>
            </span>
          </div>
        </div>
      )}
      {state && (enabled || !generationEnabled) && (
        <>
          <div
            className="studio-mobile-tabs"
            role="tablist"
            aria-label="Ask jus. workspace"
          >
            {(["chat", "view"] as const).map((item) => (
              <button
                key={item}
                role="tab"
                aria-label={item === "chat" ? "Chat" : "View"}
                tabIndex={tab === item ? 0 : -1}
                aria-selected={tab === item}
                aria-controls={`ask-${item}`}
                id={`ask-tab-${item}`}
                onKeyDown={(event) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                      event.key,
                    )
                  ) {
                    event.preventDefault();
                    const next =
                      event.key === "Home"
                        ? "chat"
                        : event.key === "End"
                          ? "view"
                          : item === "chat"
                            ? "view"
                            : "chat";
                    setTab(next);
                    document.getElementById(`ask-tab-${next}`)?.focus();
                  }
                }}
                onClick={() => setTab(item)}
              >
                {item === "chat" ? (
                  <MessageCircle size={17} aria-hidden="true" />
                ) : (
                  <Sparkles size={17} aria-hidden="true" />
                )}
                {item === "chat" ? "Chat" : "View"}
                {item === "view" && complete && (
                  <span className="studio-ready-dot" aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
          <div className="studio-workspace">
            <section
              className="studio-canvas"
              id="ask-view"
              role={desktop ? "region" : "tabpanel"}
              aria-label="Generated view"
              aria-hidden={!desktop && tab !== "view"}
              inert={!desktop && tab !== "view"}
            >
              <div className="studio-canvas-toolbar">
                <div className="studio-canvas-label">
                  <span
                    className={`studio-status-dot ${running ? "is-creating" : ""}`}
                    aria-hidden="true"
                  />
                  <h2 id="ask-canvas-title" tabIndex={-1}>
                    {title}
                  </h2>
                  <span className="studio-canvas-meta">
                    {running
                      ? "Taking shape"
                      : view
                        ? "Saved perspective"
                        : complete
                          ? "Made for you"
                          : "Yours to imagine"}
                  </span>
                </div>
                <div className="studio-canvas-tools">
                  <button
                    className="studio-tool"
                    aria-label="Refresh data"
                    disabled={!artifact || !complete || !enabled}
                    onClick={() => {
                      setRefreshKey((key) => key + 1);
                      setNotice(
                        "View refreshed with current journal data. No AI turn used.",
                      );
                    }}
                  >
                    <RefreshCw size={17} aria-hidden="true" />
                    <span>Refresh data</span>
                  </button>
                  {!view &&
                    latest?.artifact &&
                    latest.status === "complete" && (
                      <button
                        className="studio-tool studio-save"
                        aria-label="Save view"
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
                        <span>Save view</span>
                      </button>
                    )}
                </div>
              </div>
              {notice && (
                <p role="status" className="studio-notice">
                  {notice}
                </p>
              )}
              <div className="studio-canvas-surface">
                {enabled &&
                (submitting ||
                  threadLoading ||
                  (running && !artifact?.html)) ? (
                  <CanvasLoading />
                ) : enabled && artifact && artifact.html ? (
                  <Canvas
                    artifact={artifact}
                    complete={complete}
                    refreshKey={refreshKey}
                    bridge={bridge}
                  />
                ) : (
                  <div className="studio-blank">
                    <span className="studio-orbit" aria-hidden="true">
                      <img src={logoUrl} alt="" />
                    </span>
                    <span className="studio-kicker">
                      YOUR DAYS. A DIFFERENT PERSPECTIVE.
                    </span>
                    <h2>
                      A little curiosity.
                      <br />
                      <i>A whole new view.</i>
                    </h2>
                    <p>
                      {running
                        ? "Your question is becoming something you can explore."
                        : "Turn a question into a space to explore, reflect and make your own."}
                    </p>
                    <div className="studio-starters">
                      {[
                        [
                          "See my week",
                          "Show my recorded moods for the last seven days, clearly marking missing days",
                        ],
                        [
                          "Find a pattern",
                          "Compare my recorded moods by weekday this month, with sample sizes and missing days",
                        ],
                        [
                          "Make a check-in",
                          "Build a simple check-in form for today",
                        ],
                      ].map(([label, text]) => (
                        <button
                          key={label}
                          disabled={
                            !enabled || busy || running || !generationEnabled
                          }
                          onClick={() => focusComposer(text)}
                        >
                          {label}
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                    <span className="studio-blank-note">
                      {running
                        ? "Creating your view…"
                        : "Start with an idea. The layout is yours to discover."}
                    </span>
                  </div>
                )}
              </div>
              {!complete && artifact && (
                <p role="status" className="studio-preview-note">
                  Taking shape · interactions become available when generation
                  finishes.
                </p>
              )}
            </section>
            <section
              className="studio-conversation"
              id="ask-chat"
              role={desktop ? "region" : "tabpanel"}
              aria-label="Conversation"
              aria-hidden={desktop ? !chatOpen : tab !== "chat"}
              inert={desktop ? !chatOpen : tab !== "chat"}
            >
              <header className="studio-conversation-heading">
                <div>
                  <span className="studio-kicker">LET’S EXPLORE</span>
                  <h2>Conversation</h2>
                </div>
                <MessageCircle size={21} aria-hidden="true" />
              </header>
              <div className="studio-message-wrap">
                <div
                  className="ask-messages"
                  ref={conversation.ref}
                  onScroll={conversation.onScroll}
                  tabIndex={0}
                  aria-label="Conversation messages"
                  aria-live="polite"
                  aria-relevant="additions text"
                >
                  {!runs.length && (
                    <div className="studio-chat-welcome">
                      <span className="studio-chat-spark" aria-hidden="true">
                        ✳
                      </span>
                      <h3>Follow your curiosity.</h3>
                      <p>What would you like to notice about your days?</p>
                      <p className="secondary">
                        Ask for a new perspective, a pattern, or a check-in made
                        for you.
                      </p>
                    </div>
                  )}
                  {runs.map((run) => (
                    <article className="ask-turn" key={run.id}>
                      <p className="ask-question">{run.prompt}</p>
                      <Answer events={run.events} />
                      {run.status === "running" &&
                      Date.parse(run.deadline) > Date.now() ? (
                        <p className="studio-run-status">
                          Creating your response…
                        </p>
                      ) : (
                        run.status !== "complete" && (
                          <p className="secondary">
                            Generation stopped before completion. Your journal
                            has not changed. Try a narrower request or a new
                            conversation.
                          </p>
                        )
                      )}
                    </article>
                  ))}
                </div>
                {conversation.hasNewMessages && (
                  <button
                    className="studio-jump"
                    onClick={conversation.jumpToLatest}
                  >
                    <ArrowDown size={15} aria-hidden="true" />
                    Jump to latest
                  </button>
                )}
              </div>
              <form
                className="ask-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                <label htmlFor="ask-prompt">
                  A question, a check-in, a different perspective…
                </label>
                <div className="studio-prompt-box">
                  <textarea
                    ref={promptInput}
                    id="ask-prompt"
                    value={prompt}
                    maxLength={4000}
                    disabled={!enabled || busy || running || !generationEnabled}
                    onChange={(event) => setPrompt(event.target.value)}
                    rows={3}
                    placeholder="What if I could see…"
                  />
                  {running ? (
                    <button
                      type="button"
                      className="studio-send"
                      aria-label="Stop"
                      disabled={busy}
                      onClick={() =>
                        void work(async () => {
                          await api.call({ action: "stop", runId: latest!.id });
                        })
                      }
                    >
                      <Square size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      className="studio-send"
                      aria-label="Ask jus."
                      disabled={
                        busy ||
                        !enabled ||
                        !prompt.trim() ||
                        !generationEnabled ||
                        exhausted
                      }
                    >
                      <ArrowUpRight size={21} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="studio-quota">
                  <span className={exhausted ? "studio-quota-empty" : ""}>
                    {state.remainingTurns} AI turns left today
                  </span>
                  <span>Resets at midnight UTC</span>
                </div>
                {exhausted && (
                  <p className="studio-composer-note">
                    A little pause until tomorrow. Your saved views can still
                    refresh, and you can keep drafting.
                  </p>
                )}
                {view && (
                  <p className="studio-composer-note">
                    New requests can redesign “{view.name}”. The saved original
                    stays available.
                  </p>
                )}
              </form>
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
          <p>{formatAskDate(intent.day)}</p>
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
          close={closeNameDialog}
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
                  if (view?.id === nameDialog.id && nameDialog.kind === "view")
                    setView({ ...view, name: name.trim() });
                }
                closeNameDialog();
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
      {libraryOpen && state && (
        <Library
          threads={state.threads}
          views={state.views}
          selectedThread={thread}
          selectedView={view?.id}
          busy={busy || !!running}
          searchRef={librarySearch}
          error={error}
          close={() => {
            restoreLibraryFocus.current = true;
            setLibraryOpen(false);
          }}
          open={openItem}
          rename={(kind, item) => {
            setLibraryOpen(false);
            setName(item.name);
            setNameDialog({ action: "rename", kind, id: item.id });
          }}
          remove={(kind, item) => {
            setError("");
            setDeleteDialog({ kind, ...item });
          }}
        />
      )}
      {deleteDialog && (
        <Dialog
          title={`Delete ${deleteDialog.kind === "view" ? "saved view" : "conversation"}`}
          close={closeDeleteDialog}
          busy={busy}
          className="ask-delete-confirm"
          describedBy="ask-delete-details"
        >
          <h2>Let this one go?</h2>
          <div id="ask-delete-details">
            <p className="ask-delete-name">“{deleteDialog.name}”</p>
            <p className="ask-delete-description">
              {deleteDialog.kind === "thread"
                ? "Deleting this conversation removes its history."
                : "Deleting this saved view keeps your journal and conversation."}
            </p>
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="ask-delete-actions">
            <button
              className="ask-delete-cancel"
              disabled={busy}
              onClick={closeDeleteDialog}
            >
              Keep it
            </button>
            <button
              className="primary-button"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  await api.call({
                    action: "delete",
                    kind: deleteDialog.kind,
                    id: deleteDialog.id,
                  });
                  setState((current) =>
                    current
                      ? {
                          ...current,
                          threads:
                            deleteDialog.kind === "thread"
                              ? current.threads.filter(
                                  (item) => item.id !== deleteDialog.id,
                                )
                              : current.threads,
                          views:
                            deleteDialog.kind === "view"
                              ? current.views.filter(
                                  (item) => item.id !== deleteDialog.id,
                                )
                              : current.views,
                        }
                      : current,
                  );
                  if (
                    deleteDialog.kind === "view" &&
                    view?.id === deleteDialog.id
                  )
                    setView(undefined);
                  if (
                    deleteDialog.kind === "thread" &&
                    thread === deleteDialog.id
                  ) {
                    setThread(undefined);
                    setRuns([]);
                  }
                  restoreLibraryFocus.current = true;
                  closeDeleteDialog();
                  await load();
                })
              }
            >
              {busy ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
