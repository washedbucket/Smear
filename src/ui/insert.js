// Keeps the children of a node in step with a reactive value. It turns values into nodes, inserts them in order and removes nodes that are no longer needed.

import { effect, untrack } from "../reactivity/core.js";
import { warn } from "./dev.js";

const isNode = (value) => value !== null && typeof value === "object" && value.host !== undefined && typeof value.kind === "string";
const isEmpty = (value) => value === null || value === undefined || typeof value === "boolean";

// Creates a text node in the host.
export function textNode(host, content) {
  const node = host.create("text");
  host.set(node, "content", content);
  return node;
}

// Flattens a value such as text, numbers, nodes, arrays or nested functions into a list of nodes.
export function toNodes(host, value, out = []) {
  if (isEmpty(value)) return out;
  if (isNode(value)) {
    if (value.host !== host) warn("host-mix", "a node from another host was inserted; hosts cannot be mixed");
    out.push(value);
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) toNodes(host, value[i], out);
  } else if (typeof value === "function") {
    toNodes(host, value(), out);
  } else out.push(textNode(host, String(value)));
  return out;
}

// Removes a node, running its outro animation first when one is set.
export function leave(host, node) {
  if (node.outro !== null) node.outro(node);
  else host.remove(node);
}

// Moves and inserts nodes so the parent ends with the next list, reusing nodes that are still present.
export function reconcile(host, parent, current, next, anchor) {
  if (current.length === 0 && next.length === 0) return;
  const keep = new Set(next);
  for (let i = 0; i < current.length; i++) if (!keep.has(current[i])) leave(host, current[i]);
  let ref = anchor;
  for (let i = next.length - 1; i >= 0; i--) {
    const node = next[i];
    if (node.parent !== parent || node.next !== ref) host.insert(parent, node, ref);
    ref = node;
  }
}

// Inserts a reactive value into a parent before an anchor node and keeps it updated.
export function insertValue(parent, value, before = null) {
  const host = parent.host;
  if (isEmpty(value)) return;
  if (isNode(value)) {
    host.insert(parent, value, before);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) insertValue(parent, value[i], before);
    return;
  }
  if (typeof value !== "function") {
    host.insert(parent, textNode(host, String(value)), before);
    return;
  }
  const anchor = host.create("anchor");
  host.insert(parent, anchor, before);
  let current = [];
  let text = null;
  effect(() => {
    const result = value();
    const primitive = typeof result === "string" || typeof result === "number";
    if (text !== null && primitive) {
      host.set(text, "content", String(result));
      return;
    }
    const next = toNodes(host, result);
    text = primitive && next.length === 1 ? next[0] : null;
    untrack(() => reconcile(host, anchor.parent, current, next, anchor));
    current = next;
  });
}
