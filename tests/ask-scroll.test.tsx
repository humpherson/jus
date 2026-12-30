import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { useConversationScroll } from "../src/ask/useConversationScroll";
function Log({
  content,
  visible = true,
  thread = "one",
}: {
  content: string;
  visible?: boolean;
  thread?: string;
}) {
  const scroll = useConversationScroll(thread, content, visible, true);
  return (
    <>
      <div ref={scroll.ref} onScroll={scroll.onScroll} data-testid="log">
        {content}
      </div>
      {scroll.hasNewMessages && (
        <button onClick={scroll.jumpToLatest}>Jump to latest</button>
      )}
    </>
  );
}
function metrics() {
  const log = screen.getByTestId("log");
  Object.defineProperty(log, "scrollHeight", {
    configurable: true,
    value: 1200,
  });
  Object.defineProperty(log, "clientHeight", {
    configurable: true,
    value: 200,
  });
  return log;
}
it("keeps an earlier reading position through unchanged polls and new content until explicitly resumed", () => {
  const { rerender } = render(<Log content="first" />);
  const log = metrics();
  log.scrollTop = 200;
  fireEvent.scroll(log);
  rerender(<Log content="first" />);
  expect(log.scrollTop).toBe(200);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<Log content="second" />);
  expect(log.scrollTop).toBe(200);
  fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
  expect(log.scrollTop).toBe(1200);
  expect(screen.queryByRole("button")).toBeNull();
});
it("follows new content when the reader was within 64 pixels of the bottom", () => {
  const { rerender } = render(<Log content="first" />);
  const log = metrics();
  log.scrollTop = 960;
  fireEvent.scroll(log);
  rerender(<Log content="second" />);
  expect(log.scrollTop).toBe(1200);
});
it("restores earlier positions across collapse and conversation switches", () => {
  const { rerender } = render(<Log content="first" />);
  const log = metrics();
  log.scrollTop = 150;
  fireEvent.scroll(log);
  rerender(<Log content="first" visible={false} />);
  log.scrollTop = 0;
  rerender(<Log content="first" />);
  expect(log.scrollTop).toBe(150);
  rerender(<Log thread="two" content="other" />);
  rerender(<Log thread="one" content="first" />);
  expect(log.scrollTop).toBe(150);
});
