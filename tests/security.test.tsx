import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NotesView } from "../src/components/NotesView";
import { todayKey } from "../src/domain/journal";
import { render } from "./render";

const hostileNotes = [
  '<img src=x onerror="window.__noteExecuted=true">',
  '<svg onload="window.__noteExecuted=true"></svg>',
  "</textarea><script>window.__noteExecuted=true</script>",
  '<a href="javascript:window.__noteExecuted=true">open</a>',
  "'; DROP TABLE mood_entries; --",
];

it.each(hostileNotes)(
  "renders hostile note content as literal text: %s",
  (note) => {
    const openDay = vi.fn();
    const today = todayKey();
    const { container } = render(
      <NotesView
        entries={[{ day: today, mood: "red", note, revision: 1 }]}
        today={today}
        openDay={openDay}
        page={[]}
        setPage={vi.fn()}
      />,
    );
    expect(screen.getByText(note)).toBeVisible();
    expect(container.querySelector("script, img, svg, iframe, a")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp("A hard day") }),
    );
    expect(openDay).toHaveBeenCalledWith(today);
  },
);
