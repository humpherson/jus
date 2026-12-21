import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("../brand.config.json", () => ({
  default: {
    name: "Quiet & Kind",
    tagline: "A moment for you",
    logoPath: "new-mark.svg",
    wordmarkColor: "#244f78",
    wordmarkAccentColor: "#75a4d7",
  },
}));
import { Brand } from "../src/components/visuals";
it("the app uses the configured name and logo without inventing a trailing dot", () => {
  const { container } = render(<Brand />);
  expect(screen.getByText("Quiet & Kind")).toBeInTheDocument();
  expect(container.querySelector(".brand-dot")).toBeNull();
  expect(container.querySelector("img")?.getAttribute("src")).toBe(
    "/new-mark.svg",
  );
});
