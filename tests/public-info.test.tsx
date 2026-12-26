import { expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { render } from "./render";
import { PublicInfo } from "../src/components/PublicInfo";

for (const page of ["privacy", "terms", "support"] as const) {
  for (const signedIn of [false, true]) {
    it(`${page} has a top return button and the correct brand navigation when signed ${signedIn ? "in" : "out"}`, () => {
      const unsubscribe = vi.fn();
      const client = {
        auth: {
          onAuthStateChange: vi.fn((notify) => {
            notify(
              "INITIAL_SESSION",
              signedIn ? ({ user: { id: "fixture" } } as Session) : null,
            );
            return { data: { subscription: { unsubscribe } } };
          }),
        },
      } as unknown as SupabaseClient;
      const view = render(<PublicInfo page={page} client={client} />, {
        route: `/${page}`,
      });
      const back = screen.getByRole("link", {
        name: signedIn ? "Back to Settings" : "Back to jus.",
      });
      expect(back).toHaveAttribute("href", signedIn ? "/settings" : "/");
      expect(back.closest(".card")).toBeNull();
      const card = view.container.querySelector(".card")!;
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        page[0].toUpperCase() + page.slice(1),
      );
      expect(
        screen.getByRole("link", { name: "support@poshgravy.com" }),
      ).toHaveAttribute("href", "mailto:support@poshgravy.com");
      expect(
        screen.queryByText(
          /Draft for owner review|Published by|Public plugin submission|being prepared/,
        ),
      ).toBeNull();
      expect(view.container.querySelector(".info-copy")).toBeVisible();
      expect(
        back.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        within(card as HTMLElement).queryByRole("link", {
          name: /^(Settings|Back to jus\.|Privacy|Manage connected apps)$/,
        }),
      ).toBeNull();
      const brand = view.container.querySelector(".brand")!;
      expect(brand.tagName).toBe(signedIn ? "A" : "DIV");
      if (signedIn) expect(brand).toHaveAttribute("href", "/");
      view.unmount();
      expect(unsubscribe).toHaveBeenCalledOnce();
    });
  }
}
