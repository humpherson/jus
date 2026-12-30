import { useState, type Ref } from "react";
import {
  Bookmark,
  MessageCircle,
  Pencil,
  Search,
  Trash2,
  ArrowUpRight,
} from "lucide-react";
import { Dialog } from "../components/Dialog";

type Kind = "thread" | "view";
type Entry = { id: string; name: string };
export function Library({
  threads,
  views,
  selectedThread,
  selectedView,
  busy,
  close,
  open,
  rename,
  remove,
  searchRef,
  error,
}: {
  threads: Entry[];
  views: Entry[];
  selectedThread?: string;
  selectedView?: string;
  busy: boolean;
  close: () => void;
  open: (kind: Kind, id: string) => void;
  rename: (kind: Kind, item: Entry) => void;
  remove: (kind: Kind, item: Entry) => void;
  searchRef?: Ref<HTMLInputElement>;
  error?: string;
}) {
  const [tab, setTab] = useState<Kind>(selectedView ? "view" : "thread");
  const [search, setSearch] = useState("");
  const entries = (tab === "view" ? views : threads).filter((item) =>
    item.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <Dialog
      title="Your library"
      close={close}
      busy={busy}
      className="ask-library"
    >
      <div className="eyebrow">A LITTLE COLLECTION OF YOURS</div>
      <h2>Your library</h2>
      <p className="secondary">
        Pick up a conversation. Return to a different perspective.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="ask-library-tabs" role="tablist" aria-label="Library">
        {(["thread", "view"] as const).map((kind) => (
          <button
            key={kind}
            role="tab"
            id={`library-tab-${kind}`}
            aria-selected={tab === kind}
            aria-controls="library-results"
            tabIndex={tab === kind ? 0 : -1}
            onClick={() => setTab(kind)}
            onKeyDown={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? "thread"
                    : event.key === "End"
                      ? "view"
                      : tab === "thread"
                        ? "view"
                        : "thread";
                setTab(next);
                document.getElementById(`library-tab-${next}`)?.focus();
              }
            }}
          >
            {kind === "view" ? (
              <Bookmark size={17} aria-hidden="true" />
            ) : (
              <MessageCircle size={17} aria-hidden="true" />
            )}
            {kind === "view" ? "Saved views" : "Conversations"}
            <span>{kind === "view" ? views.length : threads.length}</span>
          </button>
        ))}
      </div>
      <label className="ask-library-search">
        <Search size={17} aria-hidden="true" />
        <span className="sr-only">Search library</span>
        <input
          ref={searchRef}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Find something you made…"
        />
      </label>
      <div
        role="tabpanel"
        id="library-results"
        aria-labelledby={`library-tab-${tab}`}
      >
        {entries.length ? (
          <ul className="ask-library-list">
            {entries.map((item) => (
              <li key={item.id}>
                <button
                  className="ask-library-open"
                  disabled={busy}
                  onClick={() => open(tab, item.id)}
                  aria-label={`Open ${item.name}`}
                >
                  <span className="ask-library-mark" aria-hidden="true">
                    {tab === "view" ? (
                      <Bookmark size={19} />
                    ) : (
                      <MessageCircle size={19} />
                    )}
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {(tab === "view" ? selectedView : selectedThread) ===
                      item.id
                        ? "Currently open"
                        : tab === "view"
                          ? "Your saved perspective"
                          : "Continue exploring"}
                    </small>
                  </span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </button>
                <button
                  className="studio-icon-button"
                  disabled={busy}
                  aria-label={`Rename ${item.name}`}
                  onClick={() => rename(tab, item)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  className="studio-icon-button"
                  disabled={busy}
                  aria-label={`Delete ${item.name}`}
                  onClick={(event) => {
                    // Safari does not focus buttons on pointer activation.
                    // Give the confirmation a reliable return-focus target.
                    event.currentTarget.focus();
                    remove(tab, item);
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="ask-library-empty">
            {search
              ? "Nothing matches that name."
              : tab === "view"
                ? "Your saved views will live here."
                : "Your conversations will live here."}
          </div>
        )}
      </div>
    </Dialog>
  );
}
