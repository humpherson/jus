import { act, render, screen } from "@testing-library/react";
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
  const source = screen.getByTitle("Ask jus. canvas").getAttribute("src")!;
  const url = new URL(source, window.location.href);
  expect(url.pathname).toBe("/ask-sandbox.html");
  expect(url.searchParams.get("instance")).toMatch(/^[0-9a-f-]{36}$/);
  expect(screen.getByTitle("Ask jus. canvas")).not.toHaveAttribute("srcdoc");
  expect(container.querySelector("script")).toBeNull();
  expect(bridge).not.toHaveBeenCalled();
});

it("accepts only the current trusted frame handshake and connects once", async () => {
  const channels: {
    port1: {
      onmessage: ((event: MessageEvent) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    };
    port2: object;
  }[] = [];
  const WorkerMock = vi.fn(function () {
    return {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
  });
  vi.stubGlobal("Worker", WorkerMock);
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = { onmessage: null, postMessage: vi.fn(), close: vi.fn() };
      port2 = {};
      constructor() {
        channels.push(this);
      }
    },
  );
  const { unmount } = render(
    <Canvas
      artifact={{ html: "<h1>Local fixture</h1>" }}
      complete
      refreshKey={0}
      bridge={vi.fn()}
    />,
  );
  try {
    const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    const instance = new URL(frame.src).searchParams.get("instance");
    const announce = (source: Window, id: string | null) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source,
          origin: "null",
          data: { type: "jus-ask-display-ready", instance: id },
        }),
      );
    announce(window, instance);
    announce(frame.contentWindow!, "old-session");
    expect(channels).toHaveLength(0);
    announce(frame.contentWindow!, instance);
    announce(frame.contentWindow!, instance);
    expect(channels).toHaveLength(1);
    channels[0].port1.onmessage!({ data: { type: "ready" } } as MessageEvent);
    channels[0].port1.onmessage!({ data: { type: "ready" } } as MessageEvent);
    expect(WorkerMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("Loading your view…");
    act(() =>
      channels[0].port1.onmessage!({
        data: { type: "painted" },
      } as MessageEvent),
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(frame).toHaveAttribute("aria-busy", "false");
  } finally {
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("makes failure terminal, clears the frame and ignores late paints and bridge results", async () => {
  const worker = {
    onmessage: null as ((event: MessageEvent) => Promise<void>) | null,
    onerror: null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  const port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  let resolve!: (value: unknown) => void;
  const bridge = vi.fn(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      return worker;
    }),
  );
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port;
      port2 = {};
    },
  );
  const { unmount } = render(
    <Canvas
      artifact={{ html: "<h1>Local fixture</h1>" }}
      complete
      refreshKey={0}
      bridge={bridge}
    />,
  );
  try {
    const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    const instance = new URL(frame.src).searchParams.get("instance");
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "null",
        data: { type: "jus-ask-display-ready", instance },
      }),
    );
    port.onmessage!({ data: { type: "ready" } } as MessageEvent);
    expect(screen.getByRole("status")).toBeVisible();
    const receive = worker.onmessage!;
    const pending = receive({
      data: { type: "call", id: 1, name: "getContext", args: {} },
    } as MessageEvent);
    expect(bridge).toHaveBeenCalledOnce();
    await act(async () => {
      await receive({ data: { type: "error" } } as MessageEvent);
      await receive({
        data: { type: "paint", html: "Late paint", css: "" },
      } as MessageEvent);
      resolve({ today: "2026-01-01" });
      await pending;
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert")).toBeVisible();
    expect(frame).toHaveAttribute("src", "about:blank");
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalledOnce();
    expect(port.postMessage).not.toHaveBeenCalled();
    expect(worker.postMessage).toHaveBeenCalledTimes(1); // Mount only, no late result.
    expect(worker.onmessage).toBeNull();
  } finally {
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it.each(["startup", "worker"])(
  "pauses the %s watchdog during tab suspension but still stops a stalled view",
  async (stage) => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(
      () => visibility,
    );
    const worker = {
      onmessage: null,
      onerror: null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
    const port = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      postMessage: vi.fn(),
      close: vi.fn(),
    };
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        return worker;
      }),
    );
    vi.stubGlobal(
      "MessageChannel",
      class {
        port1 = port;
        port2 = {};
      },
    );
    const { unmount } = render(
      <Canvas
        artifact={{ html: "<h1>Suspended view</h1>" }}
        complete
        refreshKey={0}
        bridge={vi.fn()}
      />,
    );
    try {
      const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
      vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(
        () => {},
      );
      if (stage === "worker") {
        const instance = new URL(frame.src).searchParams.get("instance");
        window.dispatchEvent(
          new MessageEvent("message", {
            source: frame.contentWindow,
            origin: "null",
            data: { type: "jus-ask-display-ready", instance },
          }),
        );
        port.onmessage!({ data: { type: "ready" } } as MessageEvent);
        (worker.onmessage as unknown as (event: MessageEvent) => void)({
          data: { type: "started" },
        } as MessageEvent);
      }
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      await act(async () => {
        visibility = "hidden";
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(20000);
      });
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => {
        visibility = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(5000);
      });
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(stage === "startup" ? 25001 : 2001);
      });
      expect(screen.getByRole("alert")).toBeVisible();
      expect(frame).toHaveAttribute("src", "about:blank");
      if (stage === "worker") expect(worker.terminate).toHaveBeenCalledOnce();
    } finally {
      unmount();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  },
);

it("allows bulk proposals only following a trusted interaction and validates every day", async () => {
  const worker = {
    onmessage: null as ((e: MessageEvent) => Promise<void>) | null,
    onerror: null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  const port = {
    onmessage: null as ((e: MessageEvent) => void) | null,
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      return worker;
    }),
  );
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port;
      port2 = {};
    },
  );
  const bridge = vi.fn(async () => ({ status: "awaiting-confirmation" }));
  const { unmount } = render(
    <Canvas
      artifact={{ html: "<button>Review</button>" }}
      complete
      refreshKey={0}
      bridge={bridge}
    />,
  );
  try {
    const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "null",
        data: {
          type: "jus-ask-display-ready",
          instance: new URL(frame.src).searchParams.get("instance"),
        },
      }),
    );
    port.onmessage!({ data: { type: "ready" } } as MessageEvent);
    const changes = [
      {
        action: "create",
        day: "2000-01-01",
        mood: "green",
        note: "Chosen by user",
      },
    ];
    const call = (args: unknown) =>
      worker.onmessage!({
        data: { type: "call", id: 1, name: "proposeChanges", args },
      } as MessageEvent);
    await act(async () => {
      await call({ changes });
    });
    expect(bridge).not.toHaveBeenCalled();
    port.onmessage!({
      data: {
        type: "event",
        sequence: 0,
        event: { type: "click", target: 1, values: [] },
      },
    } as MessageEvent);
    await act(async () => {
      await call({ changes: [changes[0], changes[0]] });
    });
    expect(bridge).not.toHaveBeenCalled();
    await act(async () => {
      await call({ changes });
    });
    expect(bridge).toHaveBeenCalledExactlyOnceWith("proposeChanges", {
      changes,
    });
  } finally {
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("waits for slow worker boot and separates startup failures from execution limits", async () => {
  vi.useFakeTimers();
  const worker = {
    onmessage: null as ((event: MessageEvent) => Promise<void>) | null,
    onerror: null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  const port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      return worker;
    }),
  );
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port;
      port2 = {};
    },
  );
  const { unmount } = render(
    <Canvas
      artifact={{ html: "<h1>Slow engine</h1>" }}
      complete
      refreshKey={0}
      bridge={vi.fn()}
    />,
  );
  try {
    const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "null",
        data: {
          type: "jus-ask-display-ready",
          instance: new URL(frame.src).searchParams.get("instance"),
        },
      }),
    );
    port.onmessage!({ data: { type: "ready" } } as MessageEvent);
    await act(async () => {
      vi.advanceTimersByTime(12000);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(worker.terminate).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(19001);
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "view engine could not finish loading",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("exceeded");
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Reload workspace" }),
    ).toBeVisible();
  } finally {
    unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("keeps a healthy worker alive after a scheduler pause without a visibility event", async () => {
  vi.useFakeTimers();
  let time = 0;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  const worker = {
    onmessage: null as ((event: MessageEvent) => Promise<void>) | null,
    onerror: null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  };
  const port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn(),
    close: vi.fn(),
  };
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      return worker;
    }),
  );
  vi.stubGlobal(
    "MessageChannel",
    class {
      port1 = port;
      port2 = {};
    },
  );
  const { unmount } = render(
    <Canvas
      artifact={{ html: "<h1>Healthy view</h1>" }}
      complete
      refreshKey={0}
      bridge={vi.fn()}
    />,
  );
  try {
    const frame = screen.getByTitle("Ask jus. canvas") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "null",
        data: {
          type: "jus-ask-display-ready",
          instance: new URL(frame.src).searchParams.get("instance"),
        },
      }),
    );
    port.onmessage!({ data: { type: "ready" } } as MessageEvent);
    await act(async () => {
      await worker.onmessage!({ data: { type: "started" } } as MessageEvent);
    });
    await act(async () => {
      time = 1000;
      vi.advanceTimersByTime(1000);
    });
    await act(async () => {
      // Simulate suspended host timers and a matching wall-clock jump. No
      // visibilitychange is delivered, as with some occluded/suspended windows.
      time += 60000;
      vi.setSystemTime(Date.now() + 60000);
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(worker.terminate).not.toHaveBeenCalled();
    await act(async () => {
      for (const [message] of worker.postMessage.mock.calls)
        await worker.onmessage!({
          data: { type: "idle", operation: message.operation },
        } as MessageEvent);
      port.onmessage!({ data: { type: "painted" } } as MessageEvent);
      time += 1000;
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(frame).not.toHaveAttribute("src", "about:blank");
  } finally {
    unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
