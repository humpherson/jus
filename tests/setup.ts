import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
afterEach(cleanup);
// jsdom does not implement the native dialog API. Browser tests cover native behavior.
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

beforeEach(() => {
  if (typeof window !== "undefined")
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
