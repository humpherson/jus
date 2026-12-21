import type { ReactNode } from "react";
import { moods, pretty, type Entry } from "../domain/journal";
import { Face } from "./visuals";
export function NotesView({
  banner,
  entries,
  openDay,
  today,
  page,
  setPage,
}: {
  banner?: ReactNode;
  entries: Entry[];
  openDay: (day: string) => void;
  today: string;
  page: string[];
  setPage: (page: string[]) => void;
}) {
  return (
    <>
      <header className="page-header">
        <div>
          <div className="eyebrow">LITTLE MOMENTS</div>
          <h1>Your reflections.</h1>
          <p>Small notes to help you remember the days.</p>
        </div>
      </header>
      {banner}
      <section className="card notes-card">
        {entries.length ? (
          entries.map((entry) => (
            <button
              key={entry.day}
              className="note-row"
              onClick={() => openDay(entry.day)}
            >
              <span className={`note-face ${entry.mood}`}>
                <Face mood={entry.mood} />
              </span>
              <span className="note-body">
                <span className="sr-only">{moods[entry.mood].meaning}.</span>
                <strong>
                  {pretty(entry.day, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </strong>
                <span>{entry.note}</span>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))
        ) : (
          <div className="empty-state">
            <span aria-hidden="true">✧</span>
            <h2>
              {page.length ? "No older reflections" : "Nothing written yet"}
            </h2>
            <p>Add a little note with your next check-in.</p>
            <button className="primary-button" onClick={() => openDay(today)}>
              Check in today
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-3 mt-5">
          {page.length > 0 && (
            <button
              className="text-btn"
              onClick={() => setPage(page.slice(0, -1))}
            >
              Newer notes
            </button>
          )}
          {entries.length === 25 && (
            <button
              className="text-btn"
              onClick={() => setPage([...page, entries.at(-1)!.day])}
            >
              Older notes
            </button>
          )}
        </div>
      </section>
    </>
  );
}
