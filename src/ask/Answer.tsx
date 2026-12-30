import type { ComponentPropsWithoutRef } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AskEvent } from "../../ask/contracts";

const allowedElements = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "del",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "hr",
  "br",
];
const components = {
  // The conversation has an h2; response headings belong beneath it.
  h1: ({ children }: ComponentPropsWithoutRef<"h1">) => <h3>{children}</h3>,
  h2: ({ children }: ComponentPropsWithoutRef<"h2">) => <h3>{children}</h3>,
  table: ({ children }: ComponentPropsWithoutRef<"table">) => (
    <div
      className="ask-table-scroll"
      role="region"
      aria-label="Response table"
      tabIndex={0}
    >
      <table>{children}</table>
    </div>
  ),
};

export function Answer({ events }: { events: AskEvent[] }) {
  const messages = new Map<string, string>();
  for (const event of events) {
    if (
      event.type !== "TEXT_MESSAGE_CONTENT" ||
      typeof event.delta !== "string"
    )
      continue;
    const id =
      typeof event.messageId === "string" ? event.messageId : "response";
    messages.set(id, (messages.get(id) ?? "") + event.delta);
  }
  return (
    <div className="ask-answer">
      {[...messages].map(([id, text]) => (
        <Markdown
          key={id}
          remarkPlugins={[remarkGfm]}
          allowedElements={allowedElements}
          unwrapDisallowed
          skipHtml
          components={components}
        >
          {text}
        </Markdown>
      ))}
    </div>
  );
}
