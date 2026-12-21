import { useRef, useState } from "react";
import { moods, pretty, type Entry, type Mood } from "../domain/journal";
import type { Repository } from "../data/repository";
import { Dialog } from "./Dialog";
import { Face } from "./visuals";
export function EntrySheet({
  day,
  entry,
  repository,
  close,
  saved,
}: {
  day: string;
  entry?: Entry;
  repository: Repository;
  close: () => void;
  saved: (message: string) => void;
}) {
  const [mood, setMood] = useState<Mood | null>(entry?.mood ?? null);
  const [note, setNote] = useState(entry?.note ?? "");
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function submit(remove: boolean) {
    if (inFlight.current || !mood) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (remove && entry) await repository.remove(entry);
      else await repository.save({ day, mood, note: note.trim() }, entry);
      saved(remove ? "Entry removed." : "Your day is saved.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Please try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title="Daily check-in" close={close} busy={busy}>
      <div className="eyebrow">
        {pretty(day, { weekday: "long", day: "numeric", month: "long" })}
      </div>
      <h2>{removing ? "Remove this entry?" : "How did you feel?"}</h2>
      {removing ? (
        <>
          <p className="secondary">
            This will remove the mood and note for this day.
          </p>
          <button
            className="primary-button full"
            disabled={busy}
            onClick={() => void submit(true)}
          >
            {busy ? "Removing…" : "Confirm removal"}
          </button>
          <button
            className="outline-button"
            disabled={busy}
            onClick={() => setRemoving(false)}
          >
            Keep entry
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
        >
          <p className="secondary">
            Choose the colour that feels right for this day.
          </p>
          <fieldset disabled={busy}>
            <legend className="sr-only">Your mood</legend>
            <div className="mood-options">
              {Object.entries(moods).map(([m, value]) => (
                <button
                  type="button"
                  key={m}
                  className={`mood-option ${m} ${mood === m ? "selected" : ""}`}
                  aria-pressed={mood === m}
                  onClick={() => setMood(m as Mood)}
                >
                  <Face mood={m as Mood} size="large" />
                  <strong>{value.label}</strong> <small>{value.meaning}</small>
                  {mood === m && (
                    <span className="mood-tick" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              ))}
            </div>
            <label htmlFor="note" className="label">
              A little note <span>(optional)</span>
            </label>
            <textarea
              id="note"
              rows={4}
              value={note}
              onChange={(e) =>
                setNote(Array.from(e.target.value).slice(0, 280).join(""))
              }
              placeholder="What stood out about the day?"
              aria-describedby="note-help"
            />
            <div id="note-help" className="note-footer">
              <span>Private to your journal</span>
              <span>{Array.from(note).length}/280</span>
            </div>
            <button className="primary-button full" disabled={!mood || busy}>
              {busy ? "Saving…" : "Save check-in"}
            </button>
            {entry && (
              <button
                type="button"
                className="delete-btn"
                onClick={() => setRemoving(true)}
              >
                Remove entry
              </button>
            )}
          </fieldset>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
