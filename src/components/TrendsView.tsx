import type { ReactNode } from "react";
import {
  fromDay,
  moods,
  periods,
  pretty,
  stats,
  type Entry,
  type Period,
} from "../domain/journal";
import { Distribution, Face, Legend } from "./visuals";
export function TrendsView({
  banner,
  entries,
  days,
  today,
  period,
  setPeriod,
  openDay,
}: {
  banner?: ReactNode;
  entries: Entry[];
  days: string[];
  today: string;
  period: Period;
  setPeriod: (period: Period) => void;
  openDay: (day: string) => void;
}) {
  const summary = stats(entries, days),
    byDay = new Map(entries.map((entry) => [entry.day, entry])),
    todayMood = byDay.get(today)?.mood;
  return (
    <>
      <header className="page-header">
        <div>
          <div className="eyebrow">YOUR MOOD PATTERNS</div>
          <h1>See the bigger picture.</h1>
          <p>Notice what changes, and what stays the same.</p>
        </div>
      </header>
      {banner}
      <div className="range-tabs" aria-label="Trend period">
        {periods.map((value) => (
          <button
            key={value}
            className={`range-tab ${period === value ? "active" : ""}`}
            aria-pressed={period === value}
            onClick={() => setPeriod(value)}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="dashboard trend-dashboard">
        <section className="card trend-main">
          <div className="section-top">
            <div>
              <h2>Your mood mix</h2>
              <p>
                {pretty(days[0], { day: "numeric", month: "short" })} –{" "}
                {pretty(days.at(-1)!, { day: "numeric", month: "short" })}
              </p>
            </div>
          </div>
          <div className="big-stat">
            <strong>{summary.total}</strong>
            <span>days logged out of {days.length}</span>
          </div>
          <Distribution {...summary} />
          <div className="timeline-title">
            <h3>Day by day</h3>
            <small>Tap to revisit</small>
          </div>
          <div className="timeline">
            {days.map((day) => (
              <button
                key={day}
                className={`timeline-day ${byDay.get(day)?.mood ?? "unlogged"}`}
                onClick={() => openDay(day)}
                aria-label={`${pretty(day)}, ${byDay.has(day) ? moods[byDay.get(day)!.mood].meaning : "not logged"}`}
              >
                <span>{fromDay(day).getUTCDate()}</span>
                {byDay.has(day) ? (
                  <Face mood={byDay.get(day)!.mood} size="small" />
                ) : (
                  <span aria-hidden="true" className="timeline-empty">
                    ·
                  </span>
                )}
              </button>
            ))}
          </div>
          <Legend />
        </section>
        <div className="side-stack">
          <section className="card today-comparison">
            <h2>Today’s check-in</h2>
            {todayMood ? (
              <div className={`today-result ${todayMood}`}>
                <Face mood={todayMood} />
                <div>
                  <strong>{moods[todayMood].meaning}</strong>
                  <p>
                    {summary.counts[todayMood]} of {summary.total} logged days
                    match today (including today).
                  </p>
                </div>
              </div>
            ) : (
              <p>
                You haven’t logged today yet. Add a check-in to see how it
                compares.
              </p>
            )}
            <button className="outline-button" onClick={() => openDay(today)}>
              {todayMood ? "Edit today’s entry" : "Log today"}
            </button>
          </section>
          <section className="card">
            <h2>Patterns by weekday</h2>
            <p className="secondary">
              Mood proportions within each weekday; counts show logged days in
              this period.
            </p>
            <div className="weekday-list">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                (name, i) => {
                  const weekday = stats(
                    entries,
                    days.filter(
                      (day) => (fromDay(day).getUTCDay() + 6) % 7 === i,
                    ),
                  );
                  return (
                    <div
                      key={name}
                      className="weekday-row"
                      role="img"
                      aria-label={`${name}: ${weekday.counts.green} green, ${weekday.counts.amber} amber, ${weekday.counts.red} red; ${weekday.total} logged days`}
                    >
                      <span>{name}</span>
                      <div className="weekday-bar" aria-hidden="true">
                        {Object.keys(moods).map((mood) => (
                          <i
                            key={mood}
                            className={mood}
                            style={{
                              width: `${weekday.total ? (weekday.counts[mood as keyof typeof moods] / weekday.total) * 100 : 0}%`,
                            }}
                          />
                        ))}
                      </div>
                      <small>{weekday.total}</small>
                    </div>
                  );
                },
              )}
            </div>
            <Legend />
          </section>
        </div>
      </div>
    </>
  );
}
