// Starts an application in a host. It creates anchor nodes around the app, runs the app inside a reactive root with the host in context, and returns a handle with the host and a dispose function.

import { createRoot, provide } from "../reactivity/core.js";
import { Host } from "./host.js";
import { HostContext, create } from "./elements.js";
import { insertValue } from "./insert.js";
import { beginMount, endMount } from "./lifecycle.js";

// Mounts a component function or a value. Options can supply an existing host, a target node, props, a clock and recording. The returned object has host and dispose(); dispose removes the app's nodes and stops its effects. Calling it twice is safe.
export function mount(app, options = {}) {
  const host = options.host ?? new Host({ sink: options.sink, clock: options.clock, record: options.record });
  const target = options.target ?? host.root;
  const start = host.create("anchor");
  const end = host.create("anchor");
  host.insert(target, start, null);
  let dispose = null;
  beginMount();
  try {
    createRoot((stop) => {
      dispose = stop;
      provide(HostContext, host, () => {
        const out = typeof app === "function" ? create(app, options.props ?? {}, []) : app;
        insertValue(target, out, null);
      });
    });
    host.insert(target, end, null);
  } finally {
    endMount();
  }
  host.flush();
  let done = false;
  return {
    host,
    dispose() {
      if (done) return;
      done = true;
      dispose();
      for (let n = start.next; n !== null && n !== end; ) {
        const next = n.next;
        host.remove(n);
        n = next;
      }
      host.remove(start);
      host.remove(end);
      host.flush();
    },
  };
}
