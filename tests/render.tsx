import {
  render as renderReact,
  type RenderOptions,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement, ReactNode } from "react";
export function render(
  ui: ReactElement,
  {
    route = "/",
    ...options
  }: Omit<RenderOptions, "wrapper"> & { route?: string } = {},
) {
  function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>;
  }
  return renderReact(ui, { ...options, wrapper: Wrapper });
}
