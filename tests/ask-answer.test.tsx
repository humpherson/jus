import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Answer } from "../src/ask/Answer";

it("formats streamed date labels and leaves code and literal quotations unchanged", () => {
  const { container } = render(
    <Answer
      events={[
        {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "dates",
          delta: "On 2026-12-",
        },
        {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "dates",
          delta:
            "30.\n\n| Date |\n| --- |\n| 30 Dec 2026 |\n\n`2026-12-30`\n\n> Literal note: 2026-12-30",
        },
      ]}
    />,
  );
  expect(screen.getByText("On Wednesday, 30th December 2026.")).toBeVisible();
  expect(
    screen.getByRole("cell", { name: "Wednesday, 30th December 2026" }),
  ).toBeVisible();
  expect(container.querySelector("code")).toHaveTextContent("2026-12-30");
  expect(container.querySelector("blockquote")).toHaveTextContent(
    "Literal note: 2026-12-30",
  );
});

it("combines streaming fragments into headings, emphasis and a semantic Markdown table", () => {
  render(
    <Answer
      events={[
        {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "answer",
          delta: "### Synthetic summary\n\n**No missing",
        },
        {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "answer",
          delta:
            " days.**\n\n| Date | Mood |\n| --- | --- |\n| Example day | Amber |",
        },
      ]}
    />,
  );
  expect(
    screen.getByRole("heading", { name: "Synthetic summary" }),
  ).toBeVisible();
  expect(screen.getByText("No missing days.").tagName).toBe("STRONG");
  expect(screen.getByRole("columnheader", { name: "Date" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "Amber" })).toBeVisible();
  expect(
    screen.getByRole("region", { name: "Response table" }),
  ).toHaveAttribute("tabindex", "0");
});

it("renders untrusted responses without executable HTML, navigation or external resources", () => {
  const { container } = render(
    <Answer
      events={[
        {
          type: "TEXT_MESSAGE_CONTENT",
          messageId: "unsafe",
          delta: [
            "<script>window.privateCode=true</script>",
            '<img src="https://example.invalid/leak" onerror="alert(1)">',
            "![Remote image](https://example.invalid/image)",
            "[External link](https://example.invalid/private)",
            "[Unsafe link](javascript:alert(1))",
            "```html\n<script>inert code sample</script>\n```",
          ].join("\n\n"),
        },
      ]}
    />,
  );
  expect(
    container.querySelector("script,img,a,iframe,object,embed,style,link"),
  ).toBeNull();
  expect(screen.getByText("External link")).toBeVisible();
  expect(container.querySelector("code")).toHaveTextContent(
    "<script>inert code sample</script>",
  );
});
