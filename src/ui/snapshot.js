// Produces a static view of an application without a window. It mounts the app into a recording host, returns the tree and the operations, and can render the tree to a pixmap through a renderer that is supplied from outside.

import { Host } from "./host.js";
import { mount } from "./mount.js";
import { REQUIRED_NRL_API } from "./nrl.js";

// Mounts the app with recording turned on and returns the host, the tree, a copy of the operations and a dispose function.
export function renderSnapshot(app, options = {}) {
  const host = new Host({ record: true });
  const mounted = mount(app, { ...options, host });
  return { host, tree: host.snapshot(), ops: host.ops.slice(), dispose: mounted.dispose };
}

// Renders the snapshot tree with the given renderer and returns its result. A renderer must be supplied; without one an error explains what is missing.
export async function renderPixmap(app, { width = 800, height = 600, scale = 1, background = 0xffffffff, renderer, props } = {}) {
  if (typeof renderer !== "function") {
    throw new Error(`Smear: renderPixmap needs a renderer backed by Nrl's headless pixmap; Nrl does not expose one for element trees yet:\n  ${REQUIRED_NRL_API[2]}`);
  }
  const snap = renderSnapshot(app, { props });
  try {
    return await renderer({ tree: snap.tree, width, height, scale, background });
  } finally {
    snap.dispose();
  }
}

// Returns a text listing of the tree with each node's kind, id, props and events, indented by depth.
export function dump(host) {
  const lines = [];
  const walk = (node, depth) => {
    const props = Object.entries(node.props)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(" ");
    const events = node.events === undefined ? "" : ` on:${node.events.join(",")}`;
    lines.push(`${"  ".repeat(depth)}${node.kind}#${node.id}${props === "" ? "" : ` ${props}`}${events}`);
    for (const child of node.children) walk(child, depth + 1);
  };
  walk(host.snapshot(), 0);
  return lines.join("\n");
}
