// The main module of the web runner. It creates a simulated window and document around the simulated DOM, loads the page's HTML, applies its stylesheets, runs its scripts, and returns a handle that can flush updates to the Smear host. This is how a Smear app runs without a real browser.
//
// re-exports:
// DDocument, DElement, DEvent, parseHtml and parseCss are re-exported from the DOM, HTML and CSS modules.

import { Host } from "../ui/host.js";
import { parseHtml } from "./html.js";
import { mediaMatches } from "./css.js";
import { DDocument, DEvent, DElement, DNode, DText } from "./dom.js";
import { warn } from "../ui/dev.js";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => void map.set(String(k), String(v)),
    removeItem: (k) => void map.delete(String(k)),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

// Builds a minimal window object with storage, observer stubs and the globals that scripts expect. Extra globals are attached to it.
export function createWindow(document, extra = {}) {
  const listeners = new Map();
  const queries = [];
  const win = {
    document,
    Node: DNode,
    Element: DElement,
    HTMLElement: DElement,
    NodeFilter: { FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3, SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    Text: DText,
    Event: DEvent,
    CustomEvent: class extends DEvent {
      constructor(type, init = {}) {
        super(type, init);
        this.detail = init.detail ?? null;
      }
    },
    KeyboardEvent: DEvent,
    MouseEvent: DEvent,
    InputEvent: DEvent,
    MutationObserver: Observer,
    ResizeObserver: Observer,
    IntersectionObserver: Observer,
    innerWidth: document.env.width,
    innerHeight: document.env.height,
    outerWidth: document.env.width,
    outerHeight: document.env.height,
    devicePixelRatio: 1,
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    navigator: { userAgent: "Cascade Nrl", language: "en-US", languages: ["en-US"], platform: "Nrl", clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve("") } },
    location: { href: "cascade://app/", origin: "cascade://app", protocol: "cascade:", host: "app", hostname: "app", pathname: "/", search: "", hash: "", reload() {}, assign() {}, replace() {} },
    history: { pushState() {}, replaceState() {}, back() {}, forward() {}, length: 1 },
    CSS: { supports: () => false, escape: (s) => String(s) },
    scrollTo() {},
    scrollBy() {},
    focus() {},
    blur() {},
    open: () => null,
    close() {},
    alert() {},
    confirm: () => false,
    prompt: () => null,
    getSelection: () => ({ toString: () => "", removeAllRanges() {}, addRange() {}, rangeCount: 0 }),
    matchMedia: (query) => {
      const watchers = new Set();
      const list = {
        media: String(query),
        matches: mediaMatches(String(query), document.env),
        addEventListener: (_, fn) => watchers.add(fn),
        removeEventListener: (_, fn) => watchers.delete(fn),
        addListener: (fn) => watchers.add(fn),
        removeListener: (fn) => watchers.delete(fn),
        update() {
          const next = mediaMatches(list.media, document.env);
          if (next === list.matches) return;
          list.matches = next;
          for (const fn of watchers) fn(list);
          list.onchange?.(list);
        },
      };
      queries.push(list);
      return list;
    },
    resize(width, height, scheme = document.env.scheme) {
      Object.assign(document.env, { width, height, scheme });
      Object.assign(win, { innerWidth: width, innerHeight: height, outerWidth: width, outerHeight: height });
      if (win.window !== win) Object.assign(win.window, { innerWidth: width, innerHeight: height });
      document._sheetKey = null;
      document.commit();
      for (const list of queries) list.update();
      win._fire(new DEvent("resize", { bubbles: false }));
    },
    _types: () => [...listeners].filter(([, list]) => list.length > 0).map(([type]) => type),
    getComputedStyle: (el) => {
      const computed = el._computed;
      return new Proxy(
        { getPropertyValue: (name) => computed?.get(name) ?? el._style.get(name) ?? "" },
        {
          get(t, p) {
            if (typeof p === "symbol") return undefined;
            if (p in t) return t[p];
            const key = p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
            return computed?.get(key) ?? el._style.get(key) ?? "";
          },
        },
      );
    },
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    requestIdleCallback: (fn) => setTimeout(() => fn({ timeRemaining: () => 8, didTimeout: false }), 1),
    cancelIdleCallback: (id) => clearTimeout(id),
    addEventListener(type, fn) {
      if (fn === null || fn === undefined) return;
      let list = listeners.get(type);
      if (list === undefined) listeners.set(type, (list = []));
      if (!list.includes(fn)) list.push(fn);
      document._dirty();
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (list !== undefined && list.includes(fn)) list.splice(list.indexOf(fn), 1);
    },
    dispatchEvent(ev) {
      win._fire(ev);
      return !ev.defaultPrevented;
    },
    _fire(ev) {
      ev.currentTarget = win;
      for (const fn of [...(listeners.get(ev.type) ?? [])]) {
        try {
          if (typeof fn === "function") fn.call(win, ev);
          else fn.handleEvent(ev);
        } catch (error) {
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    },
  };
  win.window = win;
  win.self = win;
  win.top = win;
  win.parent = win;
  win.globalThis = win;
  Object.assign(win, extra);
  document.window = win;
  return win;
}

// Loads the page. It parses the HTML, reads and applies linked stylesheets, runs the scripts through the execute function (module scripts are run as classic scripts, with a warning), fires DOMContentLoaded and load, and commits the result to the host. It returns the document, window, host, a list of script errors, a flush function and a tree function that gives a snapshot.
export function runWeb({ html = "", readFile, execute, host = new Host(), viewport, scheme, globals = {}, prepare } = {}) {
  const document = new DDocument({ host, viewport, scheme });
  const window = createWindow(document, globals);
  if (typeof prepare === "function") prepare(window);
  document.load(parseHtml(html));
  if (typeof readFile === "function") {
    for (const link of document.querySelectorAll("link")) {
      const rel = (link.getAttribute("rel") ?? "").toLowerCase();
      if (rel !== "stylesheet") continue;
      const href = link.getAttribute("href");
      try {
        const text = readFile(href);
        if (typeof text === "string") document.addStylesheet(text);
      } catch (error) {
        warn(`web:link:${href}`, `stylesheet ${href} could not be read: ${error.message}`);
      }
    }
  }
  const errors = [];
  if (typeof execute === "function") {
    for (const script of document.querySelectorAll("script")) {
      const src = script.getAttribute("src");
      const type = (script.getAttribute("type") ?? "").toLowerCase();
      if (type !== "" && type !== "text/javascript" && type !== "application/javascript") {
        if (type === "module") warn(`web:module:${src ?? "inline"}`, "type=module scripts run as classic scripts; import/export statements fail");
        else continue;
      }
      let code = script.textContent;
      let name = "inline-script";
      if (src !== null) {
        name = src;
        try {
          code = readFile(src);
        } catch (error) {
          errors.push({ name, error });
          continue;
        }
      }
      try {
        execute(code, name, window);
      } catch (error) {
        errors.push({ name, error });
      }
    }
  }
  if (typeof execute?.finish === "function") {
    try {
      execute.finish(window);
    } catch (error) {
      errors.push({ name: "scripts", error });
    }
  }
  document.readyState = "interactive";
  document.dispatchEvent(new DEvent("DOMContentLoaded", { bubbles: true }));
  document.readyState = "complete";
  window._fire(new DEvent("load", { bubbles: false }));
  document.commit();
  host.flush();
  return {
    document,
    window,
    host,
    errors,
    flush() {
      document.commit();
      host.flush();
    },
    tree: () => host.snapshot(),
  };
}

export { DDocument, DElement, DEvent } from "./dom.js";
export { parseHtml } from "./html.js";
export { parseCss } from "./css.js";
