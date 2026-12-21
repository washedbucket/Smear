// Runs the web runner inside Node.js. It provides an executor that evaluates page scripts in a Node context and a loader that reads a frontend entry from disk.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { runWeb } from "./index.js";

// Returns a function that evaluates a script in a new context with the given extra globals. It also supports a finish step.
export function nodeExecutor(extra = {}) {
  let context = null;
  return (code, name, window) => {
    if (context === null) {
      const base = { console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, structuredClone, atob, btoa, performance, fetch: globalThis.fetch };
      context = vm.createContext(Object.assign(base, window, extra));
      context.window = context;
      context.self = context;
      context.globalThis = context;
    }
    vm.runInContext(code, context, { filename: name });
  };
}

// Reads an entry HTML file and its linked files from disk and runs them with the web runner.
export function loadFrontend(entry, options = {}) {
  const file = resolve(entry);
  const dir = dirname(file);
  const readFile = (path) => readFileSync(resolve(dir, String(path).replace(/^[\/\\]+/, "").split(/[?#]/)[0]), "utf8");
  return runWeb({ html: readFileSync(file, "utf8"), readFile, execute: nodeExecutor(options.globals), ...options });
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [entry, out] = process.argv.slice(2);
  if (entry === undefined) {
    process.stderr.write("usage: node src/web/node.js <index.html> [out.json]\n");
    process.exit(2);
  }
  const app = loadFrontend(entry);
  for (const { name, error } of app.errors) process.stderr.write(`${name}: ${error?.message ?? error}\n`);
  const json = JSON.stringify(app.tree());
  if (out === undefined) process.stdout.write(`${json}\n`);
  else writeFileSync(out, json);
}
