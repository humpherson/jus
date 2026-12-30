import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Dialog } from "../src/components/Dialog";

it.each(["library", "confirmation"])(
  "retains the body scroll lock when %s closes before the other modal",
  (first) => {
    document.body.style.overflow = "scroll";
    const content = (library: boolean, confirmation: boolean) => (
      <>
        {library && (
          <Dialog key="library" title="Library" close={() => {}}>
            Library
          </Dialog>
        )}
        {confirmation && (
          <Dialog key="confirmation" title="Confirmation" close={() => {}}>
            Confirmation
          </Dialog>
        )}
      </>
    );
    const { rerender, unmount } = render(content(true, true));
    try {
      expect(document.body.style.overflow).toBe("hidden");
      rerender(content(first !== "library", first !== "confirmation"));
      expect(document.body.style.overflow).toBe("hidden");
      unmount();
      expect(document.body.style.overflow).toBe("scroll");
    } finally {
      unmount();
      document.body.style.overflow = "";
    }
  },
);
