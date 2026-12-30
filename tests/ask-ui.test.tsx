import { render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { Canvas } from "../src/ask/Canvas";

it("mounts only the fixed opaque display frame, never generated browser scripts", () => {
  const bridge = vi.fn();
  const { container } = render(
    <Canvas
      artifact={{ html: "<script>window.privateCode=true</script>" }}
      complete
      refreshKey={0}
      bridge={bridge}
    />,
  );
  expect(screen.getByTitle("Ask jus. canvas")).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-forms",
  );
  expect(screen.getByTitle("Ask jus. canvas")).toHaveAttribute(
    "src",
    "/ask-sandbox.html",
  );
  expect(screen.getByTitle("Ask jus. canvas")).not.toHaveAttribute("srcdoc");
  expect(container.querySelector("script")).toBeNull();
  expect(bridge).not.toHaveBeenCalled();
});
