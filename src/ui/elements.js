import { effect, getOwner, onCleanup, untrack, useContext } from "../reactivity/core.js";
import { Host } from "./host.js";
import { EVENTS, PROPS } from "./props.js";
import { insertValue } from "./insert.js";
import { warn } from "./dev.js";
import { getClock } from "./anim.js";
import { isHtmlTag, looksHtml, translate } from "./compat.js";

export const HostContext = { defaultValue: null };

let fallback = null;

export function currentHost() {
  return useContext(HostContext) ?? (fallback ??= new Host());
// Current limit: inline text with element children becomes a row (no text wrapping or mixed inline flow), upgrade when Nrl text supports spans
}

export const KINDS = {
  div: { wire: "div" },
  row: { wire: "div", preset: { direction: "row" } },
  column: { wire: "div", preset: { direction: "column" } },
  stack: { wire: "div", preset: { direction: "stack" } },
  grid: { wire: "div", preset: { direction: "grid" } },
  text: { wire: "text" },
  button: { wire: "button" },
  input: { wire: "input" },
  textarea: { wire: "textarea" },
  image: { wire: "image" },
  icon: { wire: "icon" },
  checkbox: { wire: "checkbox" },
  switch: { wire: "switch" },
  slider: { wire: "slider" },
  radio: { wire: "radio" },
  select: { wire: "select" },
  tabs: { wire: "tabs" },
  dialog: { wire: "dialog" },
  list: { wire: "list" },
  deferred: { wire: "deferred" },
};

const SPECIAL = new Set(["children", "ref", "use", "style", "group", "outro", "fill", "on"]);
const BIND_EVENT = { value: "change", checked: "toggle", selected: "select", on: "toggle" };
const BOUND = Symbol("smear.bind");

export function isKnownProp(key) {
  return key in PROPS || key in EVENTS || SPECIAL.has(key);
}

export function bind(source) {
  if (typeof source !== "function" || typeof source.set !== "function") {
    warn("bind-source", "bind() needs a signal (a function with .set)");
  }
  return { [BOUND]: source };
}

const isBound = (value) => value !== null && typeof value === "object" && value[BOUND] !== undefined;
const isSignal = (value) => typeof value === "function" && typeof value.peek === "function";
const isNode = (value) => value !== null && typeof value === "object" && value.host !== undefined && typeof value.kind === "string";
const read = (value) => (typeof value === "function" ? value() : value);

function write(host, node, key, value) {
  if (key === "size" && Array.isArray(value)) {
    host.set(node, "width", value[0]);
    host.set(node, "height", value[1]);
  } else if (key === "fill") {
    if (value) {
      host.setWire(node, "width", { fr: 1 });
      host.setWire(node, "height", { fr: 1 });
    }
  } else host.set(node, key === "on" ? "checked" : key, value);
}

function setProp(host, node, kind, key, value) {
  if (!isKnownProp(key)) {
    const hint = key === "class" || key === "className" || key === "id" || key === "href" ? "; there is no HTML or CSS, style with Nrl props (padding, background, radius, ...)" : "";
    warn(`prop:${kind}:${key}`, `unknown prop "${key}" on <${kind}>${hint}`);
  }
  if (typeof value === "function") effect(() => write(host, node, key, value()));
  else write(host, node, key, value);
}

function addHandler(host, node, name, fn) {
  if (typeof fn !== "function") {
    warn(`handler:${name}`, `handler for "${name}" must be a function`);
    return;
  }
  const old = node.handlers?.get(name);
  host.listen(
    node,
    name,
    old === undefined
      ? fn
      : (...args) => {
          const a = old(...args);
          const b = fn(...args);
          return b === undefined ? a : b;
        },
  );
}

function bindProp(host, node, kind, key, source, props) {
  if (isBound(source)) source = source[BOUND];
  if (typeof source !== "function" || typeof source.set !== "function") {
    warn(`bind:${kind}:${key}`, `bind:${key} on <${kind}> needs a signal`);
    return;
  }
  if (key === "group") {
    effect(() => host.set(node, "selected", source() === read(props.value)));
    addHandler(host, node, "select", () => source.set(read(props.value)));
    return;
  }
  const event = BIND_EVENT[key];
  if (event === undefined) {
    warn(`bind-key:${key}`, `cannot bind "${key}"; bindable props are value, checked, selected, on and group`);
    return;
  }
  effect(() => write(host, node, key, source()));
  addHandler(host, node, event, (value) => source.set(value));
}

export function setOutro(host, node, spec) {
  const config = spec === true ? {} : spec;
  if (node.props.transition === undefined) host.set(node, "transition", { duration: config.duration ?? 0.2, curve: config.curve, delay: config.delay });
  const seconds = config.duration ?? 0.2;
  node.outro = (leaving) => {
    host.set(leaving, "opacity", 0);
    getClock().timeout(() => host.remove(leaving), seconds * 1000);
  };
}

function applyProps(host, node, kind, props) {
  for (const key of Object.keys(props)) {
    if (key === "children" || key === "ref" || key === "use") continue;
    const value = props[key];
    if (key === "style") {
      if (typeof value === "function") {
        effect(() => {
          const style = value();
          for (const name of Object.keys(style ?? {})) write(host, node, name, style[name]);
        });
      } else if (value !== null && typeof value === "object") {
        for (const name of Object.keys(value)) setProp(host, node, kind, name, value[name]);
      }
    } else if (key.startsWith("bind:")) bindProp(host, node, kind, key.slice(5), value, props);
    else if (isBound(value)) bindProp(host, node, kind, key, value, props);
    else if (key in EVENTS) addHandler(host, node, EVENTS[key], value);
    else if (key === "outro") {
      if (value) setOutro(host, node, value);
    } else if (key !== "group") setProp(host, node, kind, key, value);
  }
}

function runActions(node, use) {
  if (use === undefined || use === null) return;
  const list = typeof use === "function" ? [[use]] : Array.isArray(use[0]) ? use : [use];
  for (const [action, param] of list) {
    if (typeof action !== "function") {
      warn("action", "use: needs a function or [function, param]");
      continue;
    }
    const handle = untrack(() => action(node, isSignal(param) ? param.peek() : param));
    if (isSignal(param) && handle !== null && typeof handle === "object" && typeof handle.update === "function") {
      let first = true;
      effect(() => {
        const next = param();
        if (first) first = false;
        else untrack(() => handle.update(next));
      });
    }
    onCleanup(() => {
      if (typeof handle === "function") handle();
      else if (handle !== null && typeof handle === "object" && typeof handle.destroy === "function") handle.destroy();
    });
  }
}

function str(value) {
  return value === null || value === undefined || typeof value === "boolean" ? "" : String(value);
}

function textContent(host, node, children) {
  const parts = children.flat(Infinity);
  if (parts.length === 0) return;
  if (parts.every((part) => typeof part !== "function")) host.set(node, "content", parts.map(str).join(""));
  else effect(() => host.set(node, "content", parts.map((part) => str(typeof part === "function" ? part() : part)).join("")));
}

function build(kind, wire, props, children) {
  const spec = KINDS[kind];
  const host = currentHost();
  const node = host.create(spec.wire);
  node.owner = getOwner();
  if (spec.preset !== undefined) for (const key of Object.keys(spec.preset)) host.setWire(node, key, spec.preset[key]);
  if (wire !== null && wire !== undefined) for (const key of Object.keys(wire)) host.setWire(node, key, wire[key]);
  if (props !== null && props !== undefined) {
    applyProps(host, node, kind, props);
    if (props.children !== undefined) children = [props.children, ...children];
  }
  if (kind === "text") textContent(host, node, children);
  else for (let i = 0; i < children.length; i++) insertValue(node, children[i]);
  if (props !== null && props !== undefined) {
    const ref = props.ref;
    if (typeof ref === "function") {
      if (typeof ref.set === "function") ref.set(node);
      else ref(node);
    }
    runActions(node, props.use);
  }
  return node;
}

export function elementCompiled(kind, wire, props, children) {
  return build(kind, wire, props, children);
}

export function Fragment(props) {
  return props.children;
}

function component(fn, props, children) {
  const merged = children.length === 0 ? props : { ...props, children: children.length === 1 ? children[0] : children };
  const result = untrack(() => fn(merged));
  if (result === undefined) warn(`returns:${fn.name}`, `component ${fn.name || "(anonymous)"} returned undefined; return null to render nothing`);
  return result;
}

export function create(type, props, children) {
  if (typeof type === "function") return component(type, props ?? {}, children);
  if (typeof type === "string") {
    if (isHtmlTag(type) && (KINDS[type] === undefined || looksHtml(props))) {
      if (type === "br") return null;
      const out = translate(type, props);
      if (out.kind === "text" && children.flat(Infinity).some(isNode)) {
        out.kind = "row";
      }
      return build(out.kind, null, out.props, children);
    }
    if (KINDS[type] === undefined) {
      warn(`kind:${type}`, `unknown element "${type}"; Nrl elements are ${Object.keys(KINDS).join(", ")}`);
      return build("div", null, props, children);
    }
    return build(type, null, props, children);
  }
  warn("type", `h() needs an element name or a component function, got ${typeof type}`);
  return null;
}

export function h(type, props, ...children) {
  return create(type, props ?? null, children);
}

const isProps = (value) => value !== null && typeof value === "object" && !Array.isArray(value) && !isNode(value);

function factory(kind) {
  return (first, ...rest) => (isProps(first) ? create(kind, first, rest) : create(kind, null, first === undefined && rest.length === 0 ? [] : [first, ...rest]));
}

export const div = factory("div");
export const row = factory("row");
export const column = factory("column");
export const stack = factory("stack");
export const grid = factory("grid");
export const text_ = factory("text");
export const button = factory("button");
export const input = factory("input");
export const textarea = factory("textarea");
export const image = factory("image");
export const icon = factory("icon");
export const checkbox = factory("checkbox");
export const switch_ = factory("switch");
export const slider = factory("slider");
export const radio = factory("radio");
export const select = factory("select");
export const tabs = factory("tabs");
export const dialog = factory("dialog");
export const list = factory("list");
export const deferred = factory("deferred");
export { text_ as text };
