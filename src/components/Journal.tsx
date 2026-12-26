import { useLocation, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  monthKeys,
  periodKeys,
  type Entry,
  type Period,
} from "../domain/journal";
import type { Repository } from "../data/repository";
import { useToday } from "../hooks/useToday";
import { AppLayout } from "./AppLayout";
import { MonthView } from "./MonthView";
import { TrendsView } from "./TrendsView";
import { NotesView } from "./NotesView";
import { EntrySheet } from "./EntrySheet";
type View = "month" | "trends" | "notes";
export function Journal({
  repository,
  timezone,
  demo = false,
  view = "month",
}: {
  repository: Repository;
  timezone?: string;
  demo?: boolean;
  view?: View;
}) {
  const today = useToday(timezone);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const [period, setPeriod] = useState<Period>("This month");
  const [page, setPage] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<{
    key: string;
    repository: Repository;
    entries: Entry[];
  }>();
  const [loadError, setLoadError] = useState<{
    key: string;
    repository: Repository;
    message: string;
  }>();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<{
    day: string;
    entry?: Entry;
    path: string;
  }>();
  const [notice, setNotice] = useState("");
  const opening = useRef<AbortController | null>(null);
  useEffect(() => {
    setSelected(undefined);
    setLoadError(undefined);
    return () => opening.current?.abort();
  }, [pathname]);
  const days = useMemo(
    () => (view === "month" ? monthKeys(month) : periodKeys(period, today)),
    [view, month, period, today],
  );
  const before = page.at(-1);
  // Refresh attempts share a data identity, so the current page stays visible.
  // Different accounts, views and date ranges must still load independently.
  const queryKey = JSON.stringify([view, days[0], days.at(-1), before]);
  const start = days[0],
    end = days.at(-1)!;
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    repository
      .list(
        view === "notes" ? { notes: true, before } : { start, end },
        controller.signal,
      )
      .then((entries) => {
        if (active) {
          setLoaded({ key: queryKey, repository, entries });
          setLoadError(undefined);
        }
      })
      .catch(() => {
        if (active)
          setLoadError({
            key: queryKey,
            repository,
            message:
              "Your journal could not be loaded. Check your connection and try again.",
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [repository, view, start, end, before, queryKey, revision]);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const entries =
    loaded?.key === queryKey && loaded.repository === repository
      ? loaded.entries
      : undefined;
  const error =
    loadError?.key === queryKey && loadError.repository === repository
      ? loadError.message
      : "";
  async function openDay(day: string) {
    if (day > today) return;
    opening.current?.abort();
    const controller = new AbortController();
    opening.current = controller;
    try {
      const rows = await repository.list(
        { start: day, end: day },
        controller.signal,
      );
      if (!controller.signal.aborted)
        setSelected({ day, entry: rows[0], path: pathname });
    } catch {
      if (!controller.signal.aborted)
        setNotice(
          "This day could not be opened. Check your connection and try again.",
        );
    }
  }
  const banner = demo ? (
    <div className="demo-banner" role="note">
      Demo preview · example days · changes reset on reload. No account or cloud
      storage.
    </div>
  ) : null;
  const overlays = (
    <>
      {selected?.path === pathname && (
        <EntrySheet
          key={selected.day}
          day={selected.day}
          entry={selected.entry}
          repository={repository}
          close={() => setSelected(undefined)}
          saved={(message) => {
            setSelected(undefined);
            setNotice(message);
            setRevision((value) => value + 1);
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
  return (
    <AppLayout demo={demo} overlays={overlays}>
      {error && (
        <section className="card" role="alert">
          {entries ? <h2>Let’s try again</h2> : <h1>Let’s try again</h1>}
          <p className="secondary">
            {entries
              ? "Your latest changes could not be loaded. Showing the last loaded journal. Check your connection and try again."
              : error}
          </p>
          <button
            className="outline-button"
            onClick={() => {
              setLoadError(undefined);
              setRevision((value) => value + 1);
            }}
          >
            Retry
          </button>
        </section>
      )}
      {!entries ? (
        !error && (
          <p role="status" className="card">
            Loading your journal…
          </p>
        )
      ) : view === "month" ? (
        <MonthView
          banner={banner}
          month={month}
          today={today}
          entries={entries}
          setMonth={setMonth}
          openDay={(day) => void openDay(day)}
          trends={() => navigate("/trends")}
        />
      ) : view === "trends" ? (
        <TrendsView
          banner={banner}
          entries={entries}
          days={days}
          today={today}
          period={period}
          setPeriod={setPeriod}
          openDay={(day) => void openDay(day)}
        />
      ) : (
        <NotesView
          banner={banner}
          entries={entries}
          today={today}
          openDay={(day) => void openDay(day)}
          page={page}
          setPage={setPage}
        />
      )}
    </AppLayout>
  );
}
