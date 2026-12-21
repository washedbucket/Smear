// Runs a Smear frontend inside a native webview that the host application provides. The page's HTML and linked files are fetched from the same origin, scripts are executed in the page, and messages go to the host through a named event channel.

import { createBridge } from "./bridge.js";

const SOURCE = /(?:src|href)\s*=\s*"([^"#?]+)"/g;

// Returns a function that queues scripts. When finish is called, all queued scripts are placed in one inline script inside a with-scope so globals resolve to the given scope object.
export function scriptExecutor() {
  const parts = [];
  const run = (code, name) => {
    parts.push({ code, name });
  };
  run.finish = (shim) => {
    const holder = document.createElement("script");
    globalThis.__smear_scope = shim;
    const body = parts.map((p) => `${p.code}\n//# sourceURL=${p.name}`).join("\n;");
    holder.textContent = `(function(){with(globalThis.__smear_scope){\n${body}\n}}).call(globalThis.__smear_scope);`;
    document.head.appendChild(holder);
    holder.remove();
  };
  return run;
}

// Fetches the entry page and every file it links to, creates the bridge, listens for native messages on the topic channel, announces readiness to the host and returns the bridge.
export async function startWebview({ entry, base = "", viewport, scheme, topic = "smear" } = {}) {
  const fetchText = async (path) => (await fetch(`${base}${path}`)).text();
  const html = await fetchText(entry);
  const files = new Map();
  for (const [, path] of html.matchAll(SOURCE)) if (!/^[a-z]+:/.test(path)) files.set(path, await fetchText(path));
  const readFile = (path) => {
    const key = String(path).replace(/^\.?\//, "").split(/[?#]/)[0];
    if (!files.has(key)) throw new Error(`not loaded: ${key}`);
    return files.get(key);
  };
  const send = (message) => window.lwlaf.emit(`${topic}://host`, message);
  const bridge = createBridge({ send, html, readFile, execute: scriptExecutor(), viewport, scheme });
  window.lwlaf.listen(`${topic}://native`, ({ payload }) => bridge.receive(payload));
  send({ t: "ready" });
  return bridge;
}
