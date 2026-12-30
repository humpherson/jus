import DOMPurify from "dompurify";
import { formatAskDatesInText } from "../ask/date-format";

// Browser realm: fixed trusted code only. Generated scripts/event attributes
// are never evaluated here. All generated JavaScript runs in the interpreter.
const root = document.getElementById("canvas-root")!;
const sheet = document.getElementById("canvas-style")!;
let port: MessagePort | undefined;
let sequence = 0,
  processed = 0,
  interactive = false;
const urlAttributes = new Set([
  "src",
  "srcset",
  "href",
  "xlink:href",
  "action",
  "formaction",
  "poster",
  "background",
  "ping",
  "cite",
  "data",
  "codebase",
  "manifest",
  "target",
  "download",
  "srcdoc",
]);

function clean(html: string): DocumentFragment {
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [
      "script",
      "style",
      "link",
      "meta",
      "base",
      "iframe",
      "frame",
      "frameset",
      "object",
      "embed",
      "applet",
      "portal",
      "video",
      "audio",
      "source",
      "track",
      "foreignobject",
      "animate",
      "animatemotion",
      "animatetransform",
      "set",
    ],
    ADD_ATTR: ["data-jus-node"],
  });
  if (!fragment) throw new Error("View could not be sanitised");
  const elements = fragment.querySelectorAll("*");
  if (elements.length > 2000) throw new Error("Too many elements");
  for (const element of elements) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (
        urlAttributes.has(name) ||
        name.startsWith("on") ||
        name === "is" ||
        name === "autofocus" ||
        name === "autoplay" ||
        name === "nonce"
      )
        element.removeAttribute(attribute.name);
    }
    if (
      element.hasAttribute("data-jus-node") &&
      !/^\d{1,8}$/.test(element.getAttribute("data-jus-node")!)
    )
      element.removeAttribute("data-jus-node");
    for (const attribute of ["aria-label", "title", "alt"]) {
      const value = element.getAttribute(attribute);
      if (value) element.setAttribute(attribute, formatAskDatesInText(value));
    }
  }
  // Display only: never rewrite the guest's DOM, selectors, date input values,
  // edited notes, literal quotations or code. Older saved views keep their code.
  const text = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode;
    if (
      !node.parentElement?.closest(
        "textarea,input,select,option,pre,code,blockquote,[data-jus-verbatim]",
      )
    ) {
      const formatted = formatAskDatesInText(node.nodeValue ?? "");
      node.nodeValue = formatted;
      // Existing generated styles may uppercase a date heading. Keep the
      // requested weekday/month capitalisation in its visible presentation.
      if (
        /\b[A-Z][a-z]+, \d{1,2}(?:st|nd|rd|th) [A-Z][a-z]+ \d{4}\b/.test(
          formatted,
        )
      )
        node.parentElement?.style.setProperty(
          "text-transform",
          "none",
          "important",
        );
    }
  }
  return fragment;
}
function patch(parent: Node, fresh: Node) {
  const keyed = new Map<string, Node>();
  for (const child of parent.childNodes)
    if (child instanceof Element && child.hasAttribute("data-jus-node"))
      keyed.set(child.getAttribute("data-jus-node")!, child);
  let cursor = parent.firstChild;
  for (const next of [...fresh.childNodes]) {
    const key =
      next instanceof Element ? next.getAttribute("data-jus-node") : null;
    let current = key ? (keyed.get(key) ?? null) : cursor;
    if (
      !current ||
      current.nodeType !== next.nodeType ||
      (current instanceof Element &&
        next instanceof Element &&
        (current.tagName !== next.tagName ||
          current.namespaceURI !== next.namespaceURI))
    ) {
      current = next.cloneNode(true);
      parent.insertBefore(current, cursor);
    } else {
      if (current !== cursor) parent.insertBefore(current, cursor);
      if (current instanceof Element && next instanceof Element) {
        for (const attr of [...current.attributes])
          if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
        for (const attr of [...next.attributes])
          if (current.getAttribute(attr.name) !== attr.value)
            current.setAttribute(attr.name, attr.value);
        const field =
          current instanceof HTMLInputElement ||
          current instanceof HTMLTextAreaElement ||
          current instanceof HTMLSelectElement;
        const editing =
          field && current === document.activeElement && processed < sequence;
        if (
          !editing &&
          current instanceof HTMLTextAreaElement &&
          next instanceof HTMLTextAreaElement
        ) {
          if (current.value !== next.value) current.value = next.value;
        } else if (!(current instanceof HTMLTextAreaElement))
          patch(current, next);
        if (field && !editing) {
          const control = current as
            HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
          const value = (next as HTMLInputElement).value;
          if (control.value !== value) control.value = value;
          if (current instanceof HTMLInputElement)
            current.checked = (next as HTMLInputElement).checked;
        }
      } else if (current.nodeValue !== next.nodeValue)
        current.nodeValue = next.nodeValue;
    }
    cursor = current.nextSibling;
  }
  while (cursor) {
    const next = cursor.nextSibling;
    parent.removeChild(cursor);
    cursor = next;
  }
}

window.addEventListener("message", (event) => {
  if (
    event.source !== parent ||
    port ||
    event.data !== "jus-ask-connect" ||
    !event.ports[0]
  )
    return;
  port = event.ports[0];
  port.onmessage = ({ data }) => {
    if (
      data?.type !== "paint" ||
      typeof data.html !== "string" ||
      data.html.length > 262144 ||
      typeof data.css !== "string" ||
      data.css.length > 40000
    )
      return;
    try {
      processed = Number.isSafeInteger(data.sequence) ? data.sequence : 0;
      interactive = data.interactive === true;
      root.inert = !interactive;
      sheet.textContent = data.css;
      patch(root, clean(data.html));
      port?.postMessage({ type: "painted" });
    } catch {
      root.textContent = "This view could not be displayed.";
      port?.postMessage({ type: "display-error" });
    }
  };
  port.start();
  port.postMessage({ type: "ready" });
});

for (const type of ["click", "input", "change", "submit", "keydown"]) {
  root.addEventListener(
    type,
    (event) => {
      if (
        type === "submit" ||
        (type === "click" && (event.target as Element)?.closest("a"))
      )
        event.preventDefault();
      if (!event.isTrusted || !interactive || !port) return;
      const target = (event.target as Element)?.closest("[data-jus-node]");
      if (!target) return;
      const values = [
        ...root.querySelectorAll<
          HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
        >("input,textarea,select"),
      ]
        .slice(0, 200)
        .map((field) => ({
          id: Number(field.dataset.jusNode),
          value: field.type === "file" ? "" : field.value.slice(0, 4000),
          checked: field instanceof HTMLInputElement && field.checked,
        }));
      port.postMessage({
        type: "event",
        sequence: ++sequence,
        event: {
          type,
          target: Number(target.getAttribute("data-jus-node")),
          values,
          ...(event instanceof KeyboardEvent ? { key: event.key } : {}),
        },
      });
    },
    true,
  );
}

// Announce readiness only after the trusted renderer has installed its listener.
// The per-navigation id lets the parent reject messages from earlier documents.
parent.postMessage(
  {
    type: "jus-ask-display-ready",
    instance: new URL(location.href).searchParams.get("instance"),
  },
  "*",
);
