// The message bridge between a Smear app and a host process. The app runs in a hidden page or context, and the host sends and receives small JSON messages to render, dispatch events, call native commands and share storage. Nothing here touches the host process directly; it only uses the send function it is given.

import { Host } from "../ui/host.js";
import { runWeb } from "./index.js";

// Creates the bridge. It returns receive(message) for incoming messages and the host object. Incoming messages are: init (starts the app), result (answers an invoke call), emit (delivers a listened event), event (a user event for a node), layout (element rectangles), and viewport (resize). Outgoing messages are: ops (render operations), invoke, listen, unlisten, emit, storage and error. The bridge also provides a Tauri-style global (core.invoke, event listen and emit, window helpers) to the app.
export function createBridge({ send, html, readFile, execute, viewport, scheme } = {}) {
  const pending = new Map();
  const listeners = new Map();
  let nextCall = 1;
  let nextListener = 1;
  let app = null;
  const host = new Host({ sink: (ops) => send({ t: "ops", ops }) });

  const invoke = (cmd, args = {}) =>
    new Promise((resolve, reject) => {
      const id = nextCall++;
      pending.set(id, { resolve, reject });
      send({ t: "invoke", id, cmd, args });
    });

  const listen = (event, fn) => {
    let set = listeners.get(event);
    if (set === undefined) {
      listeners.set(event, (set = new Map()));
      send({ t: "listen", event });
    }
    const id = nextListener++;
    set.set(id, fn);
    return Promise.resolve(() => {
      set.delete(id);
      if (set.size === 0 && listeners.get(event) === set) {
        listeners.delete(event);
        send({ t: "unlisten", event });
      }
    });
  };

  const emit = (event, payload) => Promise.resolve(void send({ t: "emit", event, payload }));
  const once = (event, fn) => {
    const off = listen(event, (e) => {
      off.then((stop) => stop());
      fn(e);
    });
    return off;
  };
  const windowProxy = new Proxy({}, { get: (_, method) => (method === "then" ? undefined : method === "listen" ? listen : method === "label" ? "main" : (...args) => invoke(`plugin:window|${String(method)}`, { args })) });
  const tauri = {
    core: { invoke, convertFileSrc: (path) => `asset://localhost/${encodeURIComponent(path)}` },
    event: { listen, emit, once },
    window: { getCurrentWindow: () => windowProxy },
    webview: { getCurrentWebview: () => windowProxy },
  };

  function persist(storage) {
    return {
      ...storage,
      setItem(key, value) {
        storage.setItem(key, value);
        send({ t: "storage", key: String(key), value: String(value) });
      },
      removeItem(key) {
        storage.removeItem(key);
        send({ t: "storage", key: String(key), value: null });
      },
      get length() {
        return storage.length;
      },
    };
  }

  function start(init = {}) {
    app = runWeb({
      html,
      readFile,
      execute,
      host,
      viewport: init.viewport ?? viewport,
      scheme: init.scheme ?? scheme,
      globals: { __TAURI__: tauri },
      prepare(window) {
        for (const [key, value] of Object.entries(init.storage ?? {})) window.localStorage.setItem(key, value);
        window.localStorage = persist(window.localStorage);
      },
    });
    for (const { name, error } of app.errors) send({ t: "error", message: `${name}: ${error?.message ?? error}` });
    return app;
  }

  function receive(message) {
    if (message.t === "init") return void start(message);
    if (message.t === "result") {
      const call = pending.get(message.id);
      if (call === undefined) return;
      pending.delete(message.id);
      if (message.ok === false) call.reject(message.value);
      else call.resolve(message.value);
      return;
    }
    if (message.t === "emit") {
      for (const fn of [...(listeners.get(message.event)?.values() ?? [])]) fn({ event: message.event, payload: message.payload });
      return;
    }
    if (app === null) return;
    if (message.t === "event") {
      host.dispatch(message.node, message.name, ...(message.args ?? []));
      app.flush();
    } else if (message.t === "layout") {
      for (const [id, x, y, width, height, scrollTop = 0, scrollHeight = height] of message.rects) {
        const node = host.nodes.get(id);
        if (node !== undefined) node.rect = { x, y, width, height, scrollTop, scrollHeight };
      }
    } else if (message.t === "viewport") {
      app.window.resize(message.width, message.height, message.scheme);
      app.flush();
    }
  }

  return { receive, host, get app() { return app; } };
}
