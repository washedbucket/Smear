// The retained element tree that the UI layer builds and updates. Each node has a kind, props, events and children. The host collects change operations and sends them to a sink, which is either the native renderer or the web runner. Nothing is drawn here; the host only describes the tree.

import { batch, reportError } from "../reactivity/core.js";
import { normalize } from "./props.js";

let nextId = 1;

// A tree node with an id, kind, props, events, a list of children and a link to its parent and siblings.
export class Node {
  constructor(host, kind, id) {
    this.host = host;
    this.id = id;
    this.kind = kind;
    this.props = {};
    this.handlers = null;
    this.owner = null;
    this.parent = null;
    this.prev = null;
    this.next = null;
    this.first = null;
    this.last = null;
    this.outro = null;
    this.virtual = kind === "anchor";
  }

  get children() {
    const out = [];
    for (let n = this.first; n !== null; n = n.next) out.push(n);
    return out;
  }
}

function unlink(node) {
  const parent = node.parent;
  if (parent === null) return;
  if (node.prev === null) parent.first = node.next;
  else node.prev.next = node.next;
  if (node.next === null) parent.last = node.prev;
  else node.next.prev = node.prev;
  node.parent = node.prev = node.next = null;
}

function nextReal(node) {
  let n = node;
  while (n !== null && n.virtual) n = n.next;
  return n;
}

function releaseTree(host, node) {
  host.nodes.delete(node.id);
  for (let c = node.first; c !== null; c = c.next) releaseTree(host, c);
}

// Owns the root node, creates and removes nodes, records operations, dispatches events to listeners, flushes pending operations to the sink and returns a snapshot of the tree.
export class Host {
  constructor(options = {}) {
    this.sink = options.sink ?? null;
    this.clock = options.clock ?? null;
    this.nodes = new Map();
    this.queue = [];
    this.scheduled = false;
    this.root = new Node(this, "root", 0);
    this.nodes.set(0, this.root);
    this.ops = options.record === true ? [] : null;
  }

  create(kind) {
    const node = new Node(this, kind, nextId++);
    this.nodes.set(node.id, node);
    if (!node.virtual) this.emit(["c", node.id, kind]);
    return node;
  }

  set(node, prop, value) {
    this.setWire(node, prop, normalize(prop, value));
  }

  setWire(node, prop, next) {
    if (Object.is(node.props[prop], next)) return;
    if (next === undefined) delete node.props[prop];
    else node.props[prop] = next;
    if (!node.virtual) this.emit(["s", node.id, prop, next === undefined ? null : next]);
  }

  insert(parent, node, before = null) {
    if (node === before) return;
    unlink(node);
    node.parent = parent;
    if (before === null) {
      node.prev = parent.last;
      if (parent.last !== null) parent.last.next = node;
      else parent.first = node;
      parent.last = node;
    } else {
      node.next = before;
      node.prev = before.prev;
      if (before.prev !== null) before.prev.next = node;
      else parent.first = node;
      before.prev = node;
    }
    if (node.virtual) return;
    const ref = nextReal(node.next);
    this.emit(["i", parent.id, node.id, ref === null ? 0 : ref.id]);
  }

  remove(node) {
    if (node.parent === null) return;
    unlink(node);
    releaseTree(this, node);
    if (!node.virtual) this.emit(["r", node.id]);
  }

  listen(node, name, on) {
    if (node.handlers === null) node.handlers = new Map();
    const had = node.handlers.has(name);
    if (on === null) {
      if (had) {
        node.handlers.delete(name);
        this.emit(["l", node.id, name, 0]);
      }
      return;
    }
    node.handlers.set(name, on);
    if (!had) this.emit(["l", node.id, name, 1]);
  }

  dispatch(target, name, ...args) {
    const node = typeof target === "number" ? this.nodes.get(target) : target;
    if (node === undefined) return undefined;
    const handler = node.handlers?.get(name);
    if (handler === undefined) return undefined;
    let result;
    batch(() => {
      try {
        result = handler(...args);
      } catch (error) {
        reportError(error, node.owner);
      }
    });
    return result;
  }

  emit(op) {
    if (this.ops !== null) this.ops.push(op);
    if (this.sink === null) return;
    this.queue.push(op);
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => this.flush());
    }
  }

  flush() {
    this.scheduled = false;
    if (this.queue.length === 0 || this.sink === null) return;
    const ops = this.queue;
    this.queue = [];
    this.sink(ops);
  }

  snapshot(node = this.root) {
    return snapshotNode(node);
  }
}

function snapshotNode(node) {
  const children = [];
  collect(node, children);
  const out = { id: node.id, kind: node.kind, props: { ...node.props } };
  if (node.handlers !== null && node.handlers.size > 0) out.events = [...node.handlers.keys()];
  out.children = children;
  return out;
}

function collect(node, out) {
  for (let c = node.first; c !== null; c = c.next) {
    if (c.virtual) collect(c, out);
    else out.push(snapshotNode(c));
  }
}

// Creates a Host with an optional sink, clock and record flag. Recording keeps every operation so tests and snapshots can read them.
export function createHost(options) {
  return new Host(options);
}
