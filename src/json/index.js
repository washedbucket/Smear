// Fetches JSON for the application. It prefers a Web Worker so that large responses are parsed off the main thread, and it falls back to fetching on the main thread when workers are not available or fail.

import { WorkerError, wrap } from "../worker/index.js";
import { applyQuery } from "./query.js";

let shared = null;

function jsonWorker() {
  if (shared === null) shared = wrap(new Worker(new URL("./worker.js", import.meta.url), { type: "module" }));
  return shared;
}

function cloneableInit(init) {
  const out = {};
  for (const key of ["method", "headers", "body", "credentials", "mode", "cache", "redirect", "referrerPolicy", "integrity"]) {
    if (init[key] === undefined) continue;
    out[key] = key === "headers" ? [...new Headers(init[key])] : init[key];
  }
  return out;
}

async function onMainThread(href, init, query, signal) {
  const response = await fetch(href, { ...init, signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  const data = await response.json();
  return query === null ? data : applyQuery(data, query);
}

// Fetches the URL, checks the response status, parses the JSON and optionally applies a query. The request runs in a shared worker when possible and can be cancelled with an AbortSignal.
export async function fetchJSON(url, { query = null, worker = true, signal, ...init } = {}) {
  const href = new URL(String(url), globalThis.location?.href).href;
  if (worker && shared !== false && typeof Worker === "function") {
    try {
      return await jsonWorker().call("fetchJSON", [href, cloneableInit(init), query], { signal });
    } catch (error) {
      if (!(error instanceof WorkerError)) throw error;
      shared?.close?.();
      shared = false;
    }
  }
  return onMainThread(href, init, query, signal);
}

// Stops the shared worker and clears it. A later fetch starts a new worker.
export function closeJSONWorker() {
  if (shared !== null && shared !== false) shared.close();
  shared = null;
}

export { applyQuery };
