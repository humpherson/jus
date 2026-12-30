// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";
import { getQuickJS, type QuickJSWASMModule } from "quickjs-emscripten";
import { GuestEngine } from "../src/ask/sandbox/engine";
let module: QuickJSWASMModule;
beforeAll(async () => {
  module = await getQuickJS();
});

it("provides a virtual DOM without browser, network, process or import capabilities", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    const result = engine.evaluate(
      `JSON.stringify(['fetch','XMLHttpRequest','WebSocket','WebTransport','RTCPeerConnection','Worker','SharedWorker','navigator','location','parent','top','postMessage','process','require','localStorage','indexedDB'].map(name=>[name,typeof globalThis[name]]))`,
    );
    expect(
      JSON.parse(String(result)).every(
        (pair: string[]) => pair[1] === "undefined",
      ),
    ).toBe(true);
    expect(
      engine.evaluate(`document.defaultView.Function('return typeof fetch')()`),
    ).toBe("undefined");
    expect(
      engine.evaluate(`__hostCall.constructor('return typeof process')()`),
    ).toBe("undefined");
    expect(
      engine.evaluate(`typeof document.createElement('iframe').contentWindow`),
    ).toBe("undefined");
    expect(call).not.toHaveBeenCalled();
  } finally {
    engine.dispose();
  }
});

it("refreshes an arbitrary SVG view through the JSON-only asynchronous bridge", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    engine.mount(
      {
        html: '<h1>Loading</h1><svg><text id="value"></text></svg>',
        jsFunctions:
          "async function load(){const data=await Websandbox.connection.remote.getJournal({start:'2026-01-01',end:'2026-12-29'});document.querySelector('h1').textContent=data.entries[0].note;document.getElementById('value').textContent=data.entries.length}",
        jsExpressions: ["load()"],
      },
      true,
    );
    expect(call).toHaveBeenCalledWith(1, "getJournal", {
      start: "2026-01-01",
      end: "2026-12-29",
    });
    const html = engine.settle(1, {
      entries: [{ note: "<img src=https://example.invalid/secret>" }],
    });
    expect(html).toContain("&lt;img");
    expect(html).toContain(">1</text>");
    expect(engine.evaluate("typeof fetch")).toBe("undefined");
  } finally {
    engine.dispose();
  }
});

it("supports form events, changing fields and generated control handlers", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    engine.mount(
      {
        html: '<form><textarea id="note"></textarea><input id="check" type="checkbox"><select id="mood"><option value="amber">Okay</option><option value="green">Good</option></select><button>Send</button><p id="result"></p></form>',
        jsFunctions:
          "document.querySelector('form').onsubmit=e=>{e.preventDefault();document.getElementById('result').textContent=document.getElementById('note').value+' '+document.getElementById('mood').value+' '+document.getElementById('check').checked}",
        jsExpressions: [],
      },
      true,
    );
    const ids = JSON.parse(
      String(
        engine.evaluate(
          `JSON.stringify(['form','#note','#check','#mood'].map(s=>Number(document.querySelector(s).getAttribute('data-jus-node'))))`,
        ),
      ),
    );
    const html = engine.dispatch({
      type: "submit",
      target: ids[0],
      values: [
        { id: ids[1], value: "My day", checked: false },
        { id: ids[2], value: "on", checked: true },
        { id: ids[3], value: "green", checked: false },
      ],
    });
    expect(html).toContain("My day green true");
    expect(call).not.toHaveBeenCalled();
  } finally {
    engine.dispose();
  }
});

it("reflects asynchronous fieldset enabling into the displayed radio group", () => {
  const engine = new GuestEngine(module, vi.fn());
  try {
    const html = engine.mount(
      {
        html: '<fieldset id="moods" disabled><input type="radio" name="mood" value="amber" checked></fieldset>',
        jsFunctions:
          "Websandbox.connection.remote.getContext({}).then(()=>{document.getElementById('moods').disabled=false})",
        jsExpressions: [],
      },
      true,
    );
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    const ready = engine.settle(1, { today: "2026-12-30" });
    expect(ready).not.toMatch(/<fieldset[^>]*disabled/);
    expect(engine.evaluate("document.getElementById('moods').disabled")).toBe(
      false,
    );
    engine.evaluate("document.getElementById('moods').disabled=true");
    expect(engine.snapshot()).toMatch(/<fieldset[^>]*disabled/);
    engine.evaluate(
      "document.getElementById('moods').removeAttribute('disabled')",
    );
    expect(engine.evaluate("document.getElementById('moods').disabled")).toBe(
      false,
    );
  } finally {
    engine.dispose();
  }
});

it("provides a local date formatter without changing ISO keys or invoking the bridge", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    expect(engine.evaluate("Websandbox.formatDate('2026-12-30')")).toBe(
      "Wednesday, 30th December 2026",
    );
    expect(engine.evaluate("Websandbox.formatDate('2026-02-30')")).toBe(
      "2026-02-30",
    );
    expect(call).not.toHaveBeenCalled();
  } finally {
    engine.dispose();
  }
});

it("never runs scripts contained in HTML or streaming previews", () => {
  const engine = new GuestEngine(module, vi.fn());
  try {
    engine.mount(
      {
        html: "<h1>Preview</h1><script>globalThis.executed=true</script>",
        jsFunctions: "globalThis.executed=true",
        jsExpressions: [],
      },
      false,
    );
    expect(engine.evaluate("typeof executed")).toBe("undefined");
    engine.mount(
      {
        html: "<h1>Ready</h1><script>globalThis.executed=true</script>",
        jsExpressions: [],
      },
      true,
    );
    expect(engine.evaluate("typeof executed")).toBe("undefined");
  } finally {
    engine.dispose();
  }
});

it("interrupts infinite execution and prevents unlimited memory allocation", () => {
  for (const code of ["while(true){}", "'x'.repeat(128*1024*1024)"]) {
    const engine = new GuestEngine(module, vi.fn());
    const start = Date.now();
    try {
      expect(() => engine.evaluate(code, 30)).toThrow();
      expect(Date.now() - start).toBeLessThan(2000);
    } finally {
      engine.dispose();
    }
  }
});

it("treats interruptions after an await as fatal even when the async promise rejects", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    engine.mount(
      {
        html: "<h1>Async</h1>",
        jsFunctions:
          "async function start(){await Websandbox.connection.remote.getContext({});while(true){}}",
        jsExpressions: ["start()"],
      },
      true,
    );
    expect(() => engine.settle(1, {})).toThrow("CPU limit");
  } finally {
    engine.dispose();
  }
});

it("exposes a proposal-only bulk bridge for a full month of Unicode notes", () => {
  const call = vi.fn(),
    engine = new GuestEngine(module, call);
  try {
    engine.evaluate(
      `Websandbox.connection.remote.proposeChanges({changes:Array.from({length:31},(_,i)=>({action:'create',day:'2000-01-'+String(i+1).padStart(2,'0'),mood:'amber',note:'😀'.repeat(280)}))})`,
    );
    expect(call).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][1]).toBe("proposeChanges");
    expect(call.mock.calls[0][2].changes).toHaveLength(31);
    expect(
      engine.evaluate("typeof Websandbox.connection.remote.confirmBatch"),
    ).toBe("undefined");
  } finally {
    engine.dispose();
  }
});
