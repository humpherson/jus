import { ChevronLeft, ChevronRight } from "lucide-react";
import { brand } from "../brand";
import type { ReactNode } from "react";
import {
  dayKey,
  fromDay,
  monthKeys,
  moods,
  pretty,
  stats,
  type Entry,
} from "../domain/journal";
import { Distribution, Face, Legend } from "./visuals";
export function MonthView({
  banner,
  month,
  today,
  entries,
  setMonth,
  openDay,
  trends,
}: {
  banner?: ReactNode;
  month: string;
  today: string;
  entries: Entry[];
  setMonth: (month: string) => void;
  openDay: (day: string) => void;
  trends: () => void;
}) {
  const days = monthKeys(month),
    summary = stats(entries, days),
    current = month.slice(0, 7) === today.slice(0, 7);
  const byDay = new Map(entries.map((entry) => [entry.day, entry]));
  const shiftMonth = (amount: number) => {
    const date = fromDay(month);
    setMonth(
      dayKey(
        new Date(
          Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1, 12),
        ),
      ),
    );
  };
  const todayEntry = byDay.get(today);
  return (
    <>
      <header className="page-header">
        <div>
          <div className="eyebrow">YOUR DAILY CHECK-IN</div>
          <h1>{brand.headline}</h1>
          <p>{brand.tagline}</p>
        </div>
        <div className="header-date">
          {pretty(today, { weekday: "long", day: "numeric", month: "long" })}
        </div>
      </header>
      {banner}
      <div className="dashboard">
        <section className="card month-card" aria-label="Monthly mosaic">
          <div className="month-title">
            <div>
              <h2>{pretty(month, { month: "long", year: "numeric" })}</h2>
              <p>
                {current ? "Make this month yours." : "A little look back."}
              </p>
            </div>
            <div className="month-controls">
              <button
                className="icon-button"
                aria-label="Previous month"
                disabled={month <= "0100-01-01"}
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Next month"
                disabled={current}
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight size={22} aria-hidden="true" />
              </button>
            </div>
          </div>
          {!current && (
            <button
              className="text-btn back-current"
              onClick={() => setMonth(today.slice(0, 7) + "-01")}
            >
              Back to this month
            </button>
          )}
          <div className="progress-header">
            <span>
              <strong>{summary.total}</strong> of {days.length} days logged
            </span>
            <strong>{Math.round((summary.total / days.length) * 100)}%</strong>
          </div>
          <div
            className="progress-track"
            aria-label="Full month completion"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={days.length}
            aria-valuenow={summary.total}
          >
            <div style={{ width: `${(summary.total / days.length) * 100}%` }} />
          </div>
          <div className="day-grid">
            {days.map((day, i) => {
              const entry = byDay.get(day),
                isToday = day === today;
              return (
                <button
                  key={day}
                  className={`day-tile ${entry?.mood ?? "unlogged"}${isToday ? " today" : ""}${day > today ? " future" : ""}`}
                  disabled={day > today}
                  onClick={() => openDay(day)}
                  aria-label={`${pretty(day)}, ${entry ? moods[entry.mood].meaning : "not logged"}${isToday ? ", today" : ""}${entry?.note ? ", has note" : ""}`}
                >
                  <span className="day-number">{i + 1}</span>
                  {entry ? (
                    <Face mood={entry.mood} />
                  ) : (
                    <span className="tile-empty" aria-hidden="true">
                      {day > today ? "·" : "+"}
                    </span>
                  )}
                  {entry?.note && (
                    <span className="note-mark" aria-hidden="true">
                      •
                    </span>
                  )}
                  {isToday && <span className="today-label">TODAY</span>}
                </button>
              );
            })}
          </div>
          <Legend />
          <div className="month-hint">
            Tap any day to add or edit a check-in.
          </div>
        </section>
        <div className="side-stack">
          <section className="check-card">
            <div className="check-top">
              <span className="check-sun" aria-hidden="true">
                ✳
              </span>
              <span className="check-date">
                {pretty(today, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })}
              </span>
            </div>
            <h2>{todayEntry ? "Today is recorded." : "How was your day?"}</h2>
            <p>
              {todayEntry
                ? "You made a little time for yourself."
                : "Take a moment to check in with yourself."}
            </p>
            <button className="check-button" onClick={() => openDay(today)}>
              {todayEntry ? "Edit today’s entry" : "Check in today"}
              <span aria-hidden="true">+</span>
            </button>
          </section>
          <section className="card summary-card">
            <div className="section-top">
              <div>
                <h2>Month at a glance</h2>
                <p>Your logged days</p>
              </div>
            </div>
            <Distribution {...summary} />
            <button className="outline-button" onClick={trends}>
              See your trends <span aria-hidden="true">›</span>
            </button>
          </section>
          <div className="gentle-note">
            <span aria-hidden="true">✧</span>
            <p>No perfect days required. Every colour counts.</p>
          </div>
        </div>
      </div>
    </>
  );
}
