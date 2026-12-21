import { Host } from "../ui/host.js";
import { translate, style as cssToNrl } from "../ui/compat.js";
import { parseHtml, escapeAttr, escapeText, VOID } from "./html.js";
import { parseSelectorList, matchComplex, matchesSelector, withScope } from "./selector.js";
import { parseCss, parseDecls, RuleSet, resolveVars } from "./css.js";
import { resolveValue, minPercent } from "./values.js";

const SKIP = new Set(["head", "script", "style", "link", "meta", "title", "template", "noscript", "option", "optgroup", "datalist", "base", "source", "track"]);
const KNOWN = /^(div|span|p|a|label|button|input|textarea|img|select|dialog|hr|br|table|tbody|thead|tr|td|th|ul|ol|li|section|article|main|header|footer|nav|aside|form|fieldset|figure|details|summary|body|svg|strong|b|em|i|small|code|pre|legend|figcaption|blockquote|h[1-6])$/;
const INHERIT = ["color", "font-size", "font-weight"];
const STYLED = new Set(["text", "button", "input", "textarea", "select", "icon"]);
const kebab = (name) => (name === "cssFloat" ? "float" : name.replace(/^(webkit|moz|ms)(?=[A-Z])/, "-$1").replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

class DEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? true;
    this.cancelable = init.cancelable ?? true;
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    this.timeStamp = Date.now();
    this._stop = false;
    this._halt = false;
    Object.assign(this, init);
  }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopPropagation() {
    this._stop = true;
  }

  stopImmediatePropagation() {
    this._stop = true;
    this._halt = true;
  }

  composedPath() {
    const out = [];
    for (let n = this.target; n !== null && n !== undefined; n = n.parentNode) out.push(n);
    return out;
  }
}

function later(error) {
  queueMicrotask(() => {
    throw error;
  });
}

function removeListener(node, type, fn) {
  const list = node._listeners?.get(type);
  if (list === undefined) return;
  const at = list.findIndex((e) => e.fn === fn);
  if (at !== -1) list.splice(at, 1);
  node.ownerDocument?._dirty?.();
}

function runListeners(node, ev) {
  ev.currentTarget = node;
  const list = node._listeners?.get(ev.type);
  if (list !== undefined) {
    for (const entry of [...list]) {
      if (entry.once) removeListener(node, ev.type, entry.fn);
      try {
        if (typeof entry.fn === "function") entry.fn.call(node, ev);
        else entry.fn.handleEvent(ev);
      } catch (error) {
        later(error);
      }
      if (ev._halt) return;
    }
  }
  const on = node._on?.[ev.type];
  if (typeof on === "function") {
    try {
      on.call(node, ev);
    } catch (error) {
      later(error);
    }
  }
}

function dispatch(target, ev) {
  ev.target = target;
  for (let n = target; n !== null && n !== undefined && !ev._stop; n = n.parentNode) {
    runListeners(n, ev);
    if (!ev.bubbles) return !ev.defaultPrevented;
  }
  const win = target.ownerDocument?.window;
  if (!ev._stop && win !== undefined && win !== null) win._fire(ev);
  return !ev.defaultPrevented;
}

class DNode {
  constructor(doc) {
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
    this.hn = null;
    this.gen = 0;
    this._listeners = null;
    this._on = null;
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling() {
    const p = this.parentNode;
    return p === null ? null : (p.childNodes[p.childNodes.indexOf(this) + 1] ?? null);
  }

  get previousSibling() {
    const p = this.parentNode;
    if (p === null) return null;
    const i = p.childNodes.indexOf(this);
    return i > 0 ? p.childNodes[i - 1] : null;
  }

  get parentElement() {
    return this.parentNode !== null && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get isConnected() {
    for (let n = this; n !== null; n = n.parentNode) if (n.nodeType === 9) return true;
    return false;
  }

  hasChildNodes() {
    return this.childNodes.length > 0;
  }

  appendChild(child) {
    return this.insertBefore(child, null);
  }

  insertBefore(child, ref) {
    if (child.nodeType === 11) {
      for (const k of [...child.childNodes]) this.insertBefore(k, ref);
      return child;
    }
    if (child.contains(this)) throw new Error("HierarchyRequestError: cannot insert a node into itself");
    if (ref === child) ref = child.nextSibling;
    if (child.parentNode !== null) child.parentNode.removeChild(child);
    const at = ref === null || ref === undefined ? -1 : this.childNodes.indexOf(ref);
    if (ref !== null && ref !== undefined && at === -1) throw new Error("NotFoundError: the reference node is not a child of this node");
    if (at === -1) this.childNodes.push(child);
    else this.childNodes.splice(at, 0, child);
    child.parentNode = this;
    this.ownerDocument._dirty();
    return child;
  }

  removeChild(child) {
    const at = this.childNodes.indexOf(child);
    if (at === -1) throw new Error("NotFoundError: the node to be removed is not a child of this node");
    this.childNodes.splice(at, 1);
    child.parentNode = null;
    this.ownerDocument._dirty();
    return child;
  }

  replaceChild(next, old) {
    this.insertBefore(next, old);
    this.removeChild(old);
    return old;
  }

  contains(node) {
    for (let n = node; n !== null && n !== undefined; n = n.parentNode) if (n === this) return true;
    return false;
  }

  remove() {
    if (this.parentNode !== null) this.parentNode.removeChild(this);
  }

  get textContent() {
    let out = "";
    for (const c of this.childNodes) if (c.nodeType === 3 || c.nodeType === 1) out += c.textContent;
    return out;
  }

  set textContent(value) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    const text = value === null || value === undefined ? "" : String(value);
    if (text !== "") this.appendChild(this.ownerDocument.createTextNode(text));
  }

  addEventListener(type, fn, options) {
    if (fn === null || fn === undefined) return;
    this._listeners ??= new Map();
    let list = this._listeners.get(type);
    if (list === undefined) this._listeners.set(type, (list = []));
    if (list.some((e) => e.fn === fn)) return;
    list.push({ fn, once: typeof options === "object" && options !== null && !!options.once });
    this.ownerDocument?._dirty?.();
  }

  removeEventListener(type, fn) {
    removeListener(this, type, fn);
  }

  dispatchEvent(ev) {
    return dispatch(this, ev);
  }
}

class DText extends DNode {
  constructor(doc, data) {
    super(doc);
    this.nodeType = 3;
    this.nodeName = "#text";
    this._data = data;
  }

  get data() {
    return this._data;
  }

  set data(v) {
    this._data = String(v);
    this.ownerDocument._dirty();
  }

  get nodeValue() {
    return this._data;
  }

  set nodeValue(v) {
    this.data = v;
  }

  get textContent() {
    return this._data;
  }

  set textContent(v) {
    this.data = v ?? "";
  }

  cloneNode() {
    return new DText(this.ownerDocument, this._data);
  }
}

class DComment extends DNode {
  constructor(doc, data) {
    super(doc);
    this.nodeType = 8;
    this.nodeName = "#comment";
    this.data = data;
  }

  get textContent() {
    return "";
  }

  set textContent(_) {}

  cloneNode() {
    return new DComment(this.ownerDocument, this.data);
  }
}

class DFragment extends DNode {
  constructor(doc) {
    super(doc);
    this.nodeType = 11;
    this.nodeName = "#document-fragment";
  }

  querySelector(sel) {
    return query(this, sel, true);
  }

  querySelectorAll(sel) {
    return query(this, sel, false);
  }
}

function query(root, text, first) {
  const list = parseSelectorList(text).filter((cx) => !cx.skip && !cx.element);
  const out = [];
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType !== 1) continue;
      if (list.some((cx) => matchComplex(c, cx))) {
        out.push(c);
        if (first) return true;
      }
      if (walk(c)) return true;
    }
    return false;
  };
  withScope(root, () => walk(root));
  return first ? (out[0] ?? null) : out;
}

function styleApi(el) {
  const dirty = () => el.ownerDocument._dirty();
  const api = {
    setProperty(name, value) {
      if (value === "" || value === null || value === undefined) el._style.delete(name);
      else el._style.set(name, String(value));
      dirty();
    },
    removeProperty(name) {
      const old = el._style.get(name) ?? "";
      el._style.delete(name);
      dirty();
      return old;
    },
    getPropertyValue: (name) => el._style.get(name) ?? "",
    get cssText() {
      return [...el._style].map(([k, v]) => `${k}: ${v};`).join(" ");
    },
    set cssText(text) {
      el._style = new Map(parseDecls(String(text)).map((d) => [d.name, d.value]));
      dirty();
    },
    get length() {
      return el._style.size;
    },
  };
  return new Proxy(api, {
    get(t, p) {
      if (typeof p === "symbol") return undefined;
      if (p in t) return t[p];
      return el._style.get(kebab(p)) ?? "";
    },
    set(t, p, v) {
      if (p === "cssText") t.cssText = v;
      else api.setProperty(kebab(p), v);
      return true;
    },
  });
}

function classApi(el) {
  let text = "";
  let parsed = [];
  const cached = () => {
    const now = el.attrs.get("class") ?? "";
    if (now !== text) {
      text = now;
      parsed = now.split(/\s+/).filter(Boolean);
    }
    return parsed;
  };
  const tokens = () => cached().slice();
  const write = (list) => el.setAttribute("class", list.join(" "));
  return {
    contains: (name) => cached().includes(name),
    add(...names) {
      const list = tokens();
      for (const n of names) if (!list.includes(n)) list.push(n);
      write(list);
    },
    remove(...names) {
      write(tokens().filter((t) => !names.includes(t)));
    },
    toggle(name, force) {
      const has = tokens().includes(name);
      const want = force === undefined ? !has : !!force;
      if (want && !has) this.add(name);
      else if (!want && has) this.remove(name);
      return want;
    },
    replace(a, b) {
      const list = tokens();
      const at = list.indexOf(a);
      if (at === -1) return false;
      list[at] = b;
      write(list);
      return true;
    },
    item: (i) => tokens()[i] ?? null,
    get length() {
      return tokens().length;
    },
    get value() {
      return el.attrs.get("class") ?? "";
    },
    toString: () => el.attrs.get("class") ?? "",
    [Symbol.iterator]: () => cached()[Symbol.iterator](),
    forEach: (fn) => tokens().forEach(fn),
  };
}

const EVENT_PROPS = ["click", "input", "change", "keydown", "keyup", "keypress", "submit", "mouseenter", "mouseleave", "mouseover", "mouseout", "mousedown", "mouseup", "focus", "blur", "dblclick", "contextmenu", "pointerdown", "pointerup", "scroll", "wheel", "load", "error"];
const ATTR_PROPS = { title: "title", alt: "alt", placeholder: "placeholder", src: "src", href: "href", type: "type", name: "name", htmlFor: "for", rel: "rel", target: "target", min: "min", max: "max", step: "step", role: "role", lang: "lang", dir: "dir", accept: "accept", rows: "rows", cols: "cols", autocomplete: "autocomplete" };
const BOOL_PROPS = ["disabled", "hidden", "readOnly", "required", "multiple", "autofocus", "open"];

export class DElement extends DNode {
  constructor(doc, tag) {
    super(doc);
    this.nodeType = 1;
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.nodeName = this.tagName;
    this.attrs = new Map();
    this._style = new Map();
    this._value = undefined;
    this._checked = undefined;
    this._computed = null;
    this._native = new Set();
    this._applied = new Set();
    this._pending = null;
    this._scrollTop = 0;
    this.hnKind = null;
    this.style = styleApi(this);
    this.classList = classApi(this);
    this.dataset = new Proxy(
      {},
      {
        get: (_, p) => (typeof p === "symbol" ? undefined : this.attrs.get(`data-${kebab(p)}`)),
        set: (_, p, v) => (this.setAttribute(`data-${kebab(p)}`, v), true),
        has: (_, p) => this.attrs.has(`data-${kebab(p)}`),
        deleteProperty: (_, p) => (this.removeAttribute(`data-${kebab(p)}`), true),
      },
    );
  }

  get id() {
    return this.attrs.get("id") ?? "";
  }

  set id(v) {
    this.setAttribute("id", v);
  }

  get className() {
    return this.attrs.get("class") ?? "";
  }

  set className(v) {
    this.setAttribute("class", v);
  }

  get children() {
    return this.childNodes.filter((c) => c.nodeType === 1);
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get lastElementChild() {
    const c = this.children;
    return c[c.length - 1] ?? null;
  }

  get nextElementSibling() {
    for (let n = this.nextSibling; n !== null; n = n.nextSibling) if (n.nodeType === 1) return n;
    return null;
  }

  get previousElementSibling() {
    for (let n = this.previousSibling; n !== null; n = n.previousSibling) if (n.nodeType === 1) return n;
    return null;
  }

  get value() {
    if (this._value !== undefined) return this._value;
    if (this.localName === "textarea") return this.textContent;
    if (this.localName === "select") {
      const opts = this.querySelectorAll("option");
      const picked = opts.find((o) => o.hasAttribute("selected")) ?? opts[0];
      return picked === undefined ? "" : (picked.attrs.get("value") ?? picked.textContent);
    }
    return this.attrs.get("value") ?? "";
  }

  set value(v) {
    this._value = String(v ?? "");
    this.ownerDocument._dirty();
  }

  get checked() {
    return this._checked ?? this.attrs.has("checked");
  }

  set checked(v) {
    this._checked = !!v;
    this.ownerDocument._dirty();
  }

  get innerText() {
    return this.textContent;
  }

  set innerText(v) {
    this.textContent = v;
  }

  get innerHTML() {
    return this.childNodes.map(serialize).join("");
  }

  set innerHTML(html) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    for (const spec of parseHtml(String(html)).children) this.appendChild(build(this.ownerDocument, spec));
  }

  get outerHTML() {
    return serialize(this);
  }

  insertAdjacentHTML(where, html) {
    const nodes = parseHtml(String(html)).children.map((s) => build(this.ownerDocument, s));
    if (where === "beforeend") for (const n of nodes) this.appendChild(n);
    else if (where === "afterbegin") for (const n of [...nodes].reverse()) this.insertBefore(n, this.firstChild);
    else if (where === "beforebegin") for (const n of nodes) this.parentNode?.insertBefore(n, this);
    else if (where === "afterend") {
      const next = this.nextSibling;
      for (const n of nodes) this.parentNode?.insertBefore(n, next);
    }
  }

  _node(item) {
    return typeof item === "object" && item !== null ? item : this.ownerDocument.createTextNode(String(item));
  }

  append(...items) {
    for (const i of items) this.appendChild(this._node(i));
  }

  prepend(...items) {
    const first = this.firstChild;
    for (const i of items) this.insertBefore(this._node(i), first);
  }

  before(...items) {
    for (const i of items) this.parentNode?.insertBefore(this._node(i), this);
  }

  after(...items) {
    const next = this.nextSibling;
    for (const i of items) this.parentNode?.insertBefore(this._node(i), next);
  }

  replaceWith(...items) {
    this.before(...items);
    this.remove();
  }

  replaceChildren(...items) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    this.append(...items);
  }

  setAttribute(name, value) {
    const n = String(name).toLowerCase();
    const v = String(value);
    if (n === "style") this._style = new Map(parseDecls(v).map((d) => [d.name, d.value]));
    else {
      if (n === "value") this._value = undefined;
      else if (n === "checked") this._checked = undefined;
      this.attrs.set(n, v);
    }
    this.ownerDocument._dirty();
  }

  getAttribute(name) {
    const n = String(name).toLowerCase();
    if (n === "style") return this.style.cssText;
    return this.attrs.get(n) ?? null;
  }

  hasAttribute(name) {
    const n = String(name).toLowerCase();
    return n === "style" ? this._style.size > 0 : this.attrs.has(n);
  }

  removeAttribute(name) {
    const n = String(name).toLowerCase();
    if (n === "style") this._style = new Map();
    this.attrs.delete(n);
    this.ownerDocument._dirty();
  }

  toggleAttribute(name, force) {
    const want = force === undefined ? !this.hasAttribute(name) : !!force;
    if (want) this.setAttribute(name, "");
    else this.removeAttribute(name);
    return want;
  }

  matches(sel) {
    return matchesSelector(this, sel);
  }

  closest(sel) {
    for (let n = this; n !== null; n = n.parentElement) if (n.matches(sel)) return n;
    return null;
  }

  querySelector(sel) {
    return query(this, sel, true);
  }

  querySelectorAll(sel) {
    return query(this, sel, false);
  }

  getElementsByTagName(tag) {
    return query(this, tag, false);
  }

  getElementsByClassName(names) {
    return query(this, names.split(/\s+/).filter(Boolean).map((n) => `.${n}`).join(""), false);
  }

  cloneNode(deep) {
    const copy = new DElement(this.ownerDocument, this.localName);
    for (const [k, v] of this.attrs) copy.attrs.set(k, v);
    copy._style = new Map(this._style);
    copy._value = this._value;
    copy._checked = this._checked;
    if (deep) for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    return copy;
  }

  _command(command, arg = null) {
    const host = this.ownerDocument.host;
    if (this.hn !== null && host.nodes.get(this.hn.id) === this.hn) host.emit(["x", this.hn.id, command, arg]);
    else {
      (this._pending ??= []).push([command, arg]);
      this.ownerDocument._dirty();
    }
  }

  focus() {
    if (this.ownerDocument._active === this) return;
    this.ownerDocument._active = this;
    this._command("focus");
  }

  blur() {
    if (this.ownerDocument._active !== this) return;
    this.ownerDocument._active = null;
    this._command("blur");
  }

  click(init = {}) {
    if (this.hasAttribute("disabled")) return;
    const toggle = this.localName === "input" && (this.type === "checkbox" || this.type === "radio");
    if (toggle && Object.keys(init).length === 0) this.checked = this.type === "radio" ? true : !this.checked;
    const ev = new DEvent("click", init);
    if (!this.dispatchEvent(ev)) return;
    const submits = (this.localName === "button" && (this.type === "" || this.type === "submit")) || (this.localName === "input" && this.type === "submit");
    if (submits) this.closest("form")?.requestSubmit();
  }

  requestSubmit() {
    this.dispatchEvent(new DEvent("submit"));
  }

  select() {
    this._command("select");
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
    this._command("selection", [start, end]);
  }

  scrollIntoView(options) {
    this._command("scrollIntoView", options?.block ?? null);
  }

  scrollTo(x, y) {
    const top = typeof x === "object" ? x?.top : y;
    if (top !== undefined) this.scrollTop = top;
  }

  scrollBy(x, y) {
    this.scrollTop += (typeof x === "object" ? x?.top : y) ?? 0;
  }

  get scrollTop() {
    return this.hn?.rect?.scrollTop ?? this._scrollTop;
  }

  set scrollTop(v) {
    this._scrollTop = Number(v) || 0;
    if (this.hn?.rect) this.hn.rect.scrollTop = this._scrollTop;
    this._command("scrollTo", this._scrollTop);
  }

  getBoundingClientRect() {
    const r = this.hn?.rect;
    const x = r?.x ?? 0;
    const y = r?.y ?? 0;
    const width = r?.width ?? 0;
    const height = r?.height ?? 0;
    return { x, y, top: y, left: x, right: x + width, bottom: y + height, width, height };
  }

  getClientRects() {
    return this.hn?.rect ? [this.getBoundingClientRect()] : [];
  }

  get offsetWidth() {
    return this.hn?.rect?.width ?? 0;
  }

  get offsetHeight() {
    return this.hn?.rect?.height ?? 0;
  }

  get offsetTop() {
    return (this.hn?.rect?.y ?? 0) - (this.parentElement?.hn?.rect?.y ?? 0);
  }

  get offsetLeft() {
    return (this.hn?.rect?.x ?? 0) - (this.parentElement?.hn?.rect?.x ?? 0);
  }

  get clientWidth() {
    return this.offsetWidth;
  }

  get clientHeight() {
    return this.offsetHeight;
  }

  get scrollHeight() {
    return this.hn?.rect?.scrollHeight ?? this.offsetHeight;
  }

  get scrollWidth() {
    return this.offsetWidth;
  }

  get offsetParent() {
    return this.isConnected ? this.parentElement : null;
  }

  animate() {
    return { cancel() {}, finish() {}, onfinish: null, finished: Promise.resolve() };
  }

  _deliver(types, init) {
    for (const type of types) dispatch(this, new DEvent(type, init));
  }

  _types() {
    const out = new Set();
    for (const [type, list] of this._listeners ?? []) if (list.length > 0) out.add(type);
    for (const type of Object.keys(this._on ?? {})) if (typeof this._on[type] === "function") out.add(type);
    return out;
  }
}

for (const [prop, attr] of Object.entries(ATTR_PROPS)) {
  Object.defineProperty(DElement.prototype, prop, {
    get() {
      return this.attrs.get(attr) ?? "";
    },
    set(v) {
      this.setAttribute(attr, v);
    },
  });
}
for (const prop of BOOL_PROPS) {
  Object.defineProperty(DElement.prototype, prop, {
    get() {
      return this.attrs.has(prop.toLowerCase());
    },
    set(v) {
      if (v) this.setAttribute(prop, "");
      else this.removeAttribute(prop);
    },
  });
}
for (const type of EVENT_PROPS) {
  Object.defineProperty(DElement.prototype, `on${type}`, {
    get() {
      return this._on?.[type] ?? null;
    },
    set(fn) {
      this._on ??= {};
      this._on[type] = fn;
      this.ownerDocument._dirty();
    },
  });
}
Object.defineProperty(DElement.prototype, "scrollLeft", {
  get() {
    return 0;
  },
  set() {},
});

function serialize(node) {
  if (node.nodeType === 3) return escapeText(node.data);
  if (node.nodeType === 8) return `<!--${node.data}-->`;
  if (node.nodeType !== 1) return "";
  let attrs = "";
  for (const [k, v] of node.attrs) attrs += ` ${k}="${escapeAttr(v)}"`;
  if (node._style.size > 0) attrs += ` style="${escapeAttr(node.style.cssText)}"`;
  if (VOID.has(node.localName)) return `<${node.localName}${attrs}>`;
  return `<${node.localName}${attrs}>${node.childNodes.map(serialize).join("")}</${node.localName}>`;
}

function build(doc, spec) {
  if (typeof spec === "string") return doc.createTextNode(spec);
  const el = doc.createElement(spec.tag);
  for (const k of Object.keys(spec.attrs)) el.setAttribute(k, spec.attrs[k]);
  for (const c of spec.children) el.appendChild(build(doc, c));
  return el;
}

function nrlEvent(kind, type) {
  switch (type) {
    case "click":
      return "click";
    case "input":
    case "change":
      return kind === "checkbox" || kind === "switch" ? "toggle" : kind === "radio" || kind === "select" || kind === "tabs" ? "select" : "change";
    case "keydown":
    case "keyup":
    case "keypress":
      return "key";
    case "mouseenter":
    case "mouseleave":
    case "mouseover":
    case "mouseout":
      return "hover";
    case "submit":
      return "submit";
    case "focus":
    case "focusin":
      return "focus";
    case "blur":
    case "focusout":
      return "blur";
    case "dblclick":
    case "contextmenu":
    case "scroll":
    case "wheel":
      return type;
    case "mousedown":
    case "mouseup":
    case "mousemove":
    case "pointerdown":
    case "pointerup":
    case "pointermove":
    case "pointercancel":
      return "pointer";
    default:
      return null;
  }
}

function nativeEvent(el, name, args) {
  const arg = args[0];
  switch (name) {
    case "click":
      el.click(pointerInit(arg));
      return;
    case "focus":
      el.ownerDocument._active = el;
      el._deliver(["focus"], { bubbles: false });
      el._deliver(["focusin"], {});
      return;
    case "blur":
      if (el.ownerDocument._active === el) el.ownerDocument._active = null;
      el._deliver(["blur"], { bubbles: false });
      el._deliver(["focusout"], {});
      return;
    case "scroll":
      el._deliver(["scroll"], { bubbles: false });
      return;
    case "wheel":
      el._deliver(["wheel"], { deltaX: arg?.dx ?? 0, deltaY: arg?.dy ?? 0, ...pointerInit(arg) });
      return;
    case "pointer": {
      const phase = arg?.phase === "down" ? ["pointerdown", "mousedown"] : arg?.phase === "up" ? ["pointerup", "mouseup"] : arg?.phase === "cancel" ? ["pointercancel"] : ["pointermove", "mousemove"];
      el._deliver(phase, { pointerId: arg?.id ?? 1, ...pointerInit(arg) });
      return;
    }
    case "dblclick":
    case "contextmenu":
      el._deliver([name], pointerInit(arg));
      return;
    case "toggle":
      el._checked = !!arg;
      el._deliver(["input", "change"], {});
      return;
    case "select":
      if (el.hnKind === "radio") el._checked = true;
      else el._value = typeof arg === "object" && arg !== null ? String(arg.value ?? arg) : String(arg);
      el._deliver(["input", "change"], {});
      return;
    case "change":
      el._value = typeof arg === "object" && arg !== null ? String(arg.value ?? "") : String(arg ?? "");
      el._deliver(["input", "change"], {});
      return;
    case "key": {
      const k = typeof arg === "object" && arg !== null ? arg : { key: String(arg) };
      const up = k.up === true || k.pressed === false || k.state === "up";
      const ev = new DEvent(up ? "keyup" : "keydown", { key: k.key, code: k.code ?? k.key, ctrlKey: !!(k.ctrl ?? k.ctrlKey), shiftKey: !!(k.shift ?? k.shiftKey), altKey: !!(k.alt ?? k.altKey), metaKey: !!(k.meta ?? k.metaKey) });
      const allowed = el.dispatchEvent(ev);
      if (allowed && !up && k.key === "Enter" && el.localName === "input") el.closest("form")?.requestSubmit();
      return;
    }
    case "hover":
      el._deliver(arg === false || arg === 0 ? ["mouseleave", "mouseout"] : ["mouseenter", "mouseover"], { bubbles: false });
      return;
    case "submit":
      el._deliver(["submit"], {});
  }
}

function pointerInit(a) {
  if (typeof a !== "object" || a === null) return {};
  const x = a.x ?? 0;
  const y = a.y ?? 0;
  return { clientX: x, clientY: y, pageX: x, pageY: y, offsetX: a.localX ?? x, offsetY: a.localY ?? y, button: a.button ?? 0, buttons: a.buttons ?? 0, ctrlKey: !!a.ctrl, shiftKey: !!a.shift, altKey: !!a.alt, metaKey: !!a.meta };
}

function mergedText(el) {
  let out = "";
  for (const c of el.childNodes) {
    if (c.nodeType === 3) out += c.data;
    else if (c.nodeType === 1 && c.localName === "br") out += "\n";
    else if (c.nodeType !== 8) return null;
  }
  return out;
}

export class DDocument extends DNode {
  createTreeWalker(root, show = 0xffffffff, filter = null) {
    const accept = typeof filter === "function" ? filter : filter?.acceptNode?.bind(filter);
    const nodes = [];
    const visit = (node) => {
      for (let c = node.firstChild; c !== null; c = c.nextSibling) {
        const bit = 1 << (c.nodeType - 1);
        if ((show & bit) !== 0 && (accept === undefined || accept(c) === 1)) nodes.push(c);
        visit(c);
      }
    };
    visit(root);
    let at = -1;
    return {
      root,
      get currentNode() {
        return nodes[at] ?? root;
      },
      nextNode() {
        at += 1;
        return nodes[at] ?? null;
      },
    };
  }

  constructor({ host, viewport, scheme = "dark" } = {}) {
    super(null);
    this.ownerDocument = this;
    this.nodeType = 9;
    this.nodeName = "#document";
    this.host = host ?? new Host();
    this.env = { width: viewport?.width ?? 1280, height: viewport?.height ?? 800, scheme };
    this.window = null;
    this.gen = 0;
    this._queued = false;
    this._extra = [];
    this._sheetKey = null;
    this._rules = new RuleSet([]);
    this._active = null;
    this.readyState = "loading";
    this.visibilityState = "visible";
    this.hidden = false;
    this.cookie = "";
    this.fonts = { ready: Promise.resolve(), load: () => Promise.resolve([]), add() {} };
    this.documentElement = this.createElement("html");
    this.head = this.createElement("head");
    this.body = this.createElement("body");
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  get defaultView() {
    return this.window;
  }

  get activeElement() {
    return this._active ?? this.body;
  }

  get currentScript() {
    return null;
  }

  get title() {
    return this.querySelector("title")?.textContent ?? "";
  }

  set title(v) {
    let t = this.querySelector("title");
    if (t === null) this.head.appendChild((t = this.createElement("title")));
    t.textContent = v;
  }

  hasFocus() {
    return true;
  }

  createElement(tag) {
    return new DElement(this, String(tag));
  }

  createElementNS(_ns, tag) {
    return new DElement(this, String(tag));
  }

  createTextNode(data) {
    return new DText(this, String(data));
  }

  createComment(data) {
    return new DComment(this, String(data));
  }

  createDocumentFragment() {
    return new DFragment(this);
  }

  createEvent(type) {
    return new DEvent(type);
  }

  getElementById(id) {
    return query(this, `#${String(id).replace(/([^\w-])/g, "\\$1")}`, true);
  }

  querySelector(sel) {
    return query(this, sel, true);
  }

  querySelectorAll(sel) {
    return query(this, sel, false);
  }

  getElementsByTagName(tag) {
    return query(this, tag, false);
  }

  getElementsByClassName(names) {
    return query(this, names.split(/\s+/).filter(Boolean).map((n) => `.${n}`).join(""), false);
  }

  execCommand() {
    return false;
  }

  addStylesheet(text) {
    this._extra.push(text);
    this._sheetKey = null;
    this._dirty();
  }

  load(parsed) {
    const find = (list, tag) => list.find((c) => typeof c !== "string" && c.tag === tag);
    const html = find(parsed.children, "html");
    const root = html ?? parsed;
    const head = find(root.children, "head");
    const body = find(root.children, "body");
    if (html !== undefined) for (const k of Object.keys(html.attrs)) this.documentElement.setAttribute(k, html.attrs[k]);
    if (body !== undefined) for (const k of Object.keys(body.attrs)) this.body.setAttribute(k, body.attrs[k]);
    if (head !== undefined) for (const c of head.children) this.head.appendChild(build(this, c));
    for (const c of root.children) if (c !== head && c !== body) this.body.appendChild(build(this, c));
    if (body !== undefined) for (const c of body.children) this.body.appendChild(build(this, c));
  }

  _types() {
    const out = new Set();
    for (const [type, list] of this._listeners ?? []) if (list.length > 0) out.add(type);
    return out;
  }

  _dirty() {
    if (this._queued) return;
    this._queued = true;
    setTimeout(() => this._queued && this.commit(), 0);
  }

  _ruleSet() {
    const texts = [];
    for (const el of query(this, "style", false)) texts.push(el.textContent);
    for (const t of this._extra) texts.push(t);
    const key = texts.join("\n/*--*/\n");
    if (key !== this._sheetKey) {
      this._sheetKey = key;
      this._rules = new RuleSet(parseCss(key, this.env));
    }
    return this._rules;
  }

  // Current limit: whole-tree commit per microtask (rules are indexed, hosts reused); upgrade to dirty-subtree commits when large pages feel slow
  commit() {
    this._queued = false;
    const gen = ++this.gen;
    const rules = this._ruleSet();
    const extras = [];
    const html = this.documentElement;
    const comp = rules.compute(html, html._style);
    const vars = new Map();
    for (const [k, v] of comp.base) if (k.startsWith("--")) vars.set(k, v);
    const inherit = {};
    for (const p of INHERIT) if (comp.base.has(p)) inherit[p] = resolveVars(comp.base.get(p), vars);
    html._computed = comp.base;
    const heard = new Set([...html._types(), ...this._types(), ...(this.window?._types() ?? [])]);
    const hn = this._element(this.body, { vars, inherit, heard }, rules, gen, extras);
    const host = this.host;
    this._reconcile(host.root, hn === null ? [] : [hn], extras);
    for (const node of extras) {
      const owner = node._dom;
      if (owner !== undefined && owner.hn === node && owner.gen === gen) continue;
      if (host.nodes.get(node.id) === node) host.remove(node);
    }
  }

  _reconcile(parent, desired, extras) {
    let cur = parent.first;
    for (const d of desired) {
      if (d === cur) {
        cur = cur.next;
        continue;
      }
      this.host.insert(parent, d, cur);
    }
    for (; cur !== null; cur = cur.next) extras.push(cur);
  }

  _ensure(owner, kind) {
    const host = this.host;
    if (owner.hn !== null && owner.hnKind === kind && host.nodes.get(owner.hn.id) === owner.hn) return owner.hn;
    owner.hn = host.create(kind);
    owner.hn._dom = owner;
    owner.hnKind = kind;
    owner._applied = new Set();
    owner._native = new Set();
    return owner.hn;
  }

  _text(t, inherit, gen, transform) {
    if (t.data === "") return null;
    t.gen = gen;
    const host = this.host;
    const hn = this._ensure(t, "text");
    host.set(hn, "content", transformText(t.data, transform));
    const raw = {};
    for (const p of INHERIT) if (inherit[p] !== undefined) raw[p] = resolveValue(inherit[p], this.env);
    const props = {};
    cssToNrl(raw, props);
    const want = new Set(["content"]);
    for (const k of Object.keys(props)) {
      want.add(k);
      host.set(hn, k, props[k]);
    }
    for (const k of t._applied) if (!want.has(k)) host.setWire(hn, k, undefined);
    t._applied = want;
    return hn;
  }

  _element(el, pctx, rules, gen, extras) {
    const tag = el.localName;
    if (SKIP.has(tag)) return null;
    el.gen = gen;
    const comp = rules.compute(el, el._style);
    let vars = pctx.vars;
    for (const [k, v] of comp.base) {
      if (!k.startsWith("--")) continue;
      if (vars === pctx.vars) vars = new Map(vars);
      vars.set(k, v);
    }
    const decls = new Map();
    for (const [k, v] of comp.base) if (!k.startsWith("--")) decls.set(k, resolveVars(v, vars));
    el._computed = decls;
    const inherit = {};
    for (const p of INHERIT) {
      const own = decls.get(p);
      inherit[p] = own !== undefined && own !== "inherit" ? own : pctx.inherit[p];
    }
    const attrProps = {};
    for (const k of ["type", "placeholder", "src", "min", "max", "rows", "step", "title", "alt"]) if (el.attrs.has(k)) attrProps[k] = el.attrs.get(k);
    const out = tag === "svg" ? { kind: "icon", props: {} } : translate(tag, attrProps);
    let kind = out.kind;
    const props = out.props;
    if (!KNOWN.test(tag) && props.direction === undefined) props.direction = "column";
    const generated = comp.pseudo.before !== undefined || comp.pseudo.after !== undefined;
    const merged = kind === "text" && !generated ? mergedText(el) : null;
    if (kind === "text" && merged === null) kind = "row";
    if (tag === "body") {
      props.width = { fr: 1 };
      props.height = { fr: 1 };
    }
    if (tag === "input" || tag === "textarea") props.value = el.value;
    if (kind === "checkbox" || kind === "switch" || kind === "radio") props.checked = el.checked;
    if (tag === "select") {
      props.options = el.querySelectorAll("option").map((o) => o.textContent);
      props.value = el.value;
    }
    if (tag === "svg") {
      props.path = el.querySelectorAll("path").map((p) => p.attrs.get("d") ?? "").join(" ");
      props.viewbox = parseFloat((el.attrs.get("viewbox") ?? "0 0 24 24").split(/[\s,]+/)[2]) || 24;
      props.stroke = parseFloat(el.attrs.get("stroke-width") ?? "2");
    }
    const styled = STYLED.has(kind);
    const flat = Object.fromEntries(decls);
    if (el.hasAttribute("hidden")) flat.display = "none";
    if ((flat.display === "flex" || flat.display === "inline-flex") && flat["flex-direction"] === undefined) flat["flex-direction"] = "row";
    if (flat.display === "none") delete flat.opacity;
    for (const k of ["width", "max-width"]) {
      const cap = flat[k] === undefined ? null : minPercent(flat[k]);
      if (cap !== null) {
        flat.width = "100%";
        flat["max-width"] = `${cap}px`;
      }
    }
    const place = this._position(flat);
    for (const k of Object.keys(flat)) {
      let v = resolveValue(flat[k], this.env);
      if (/^(margin|padding)/.test(k)) v = v.replace(/\bauto\b/g, "0");
      flat[k] = v;
    }
    if (styled) {
      for (const p of INHERIT) if (flat[p] === undefined && inherit[p] !== undefined) flat[p] = resolveValue(inherit[p], this.env);
    } else for (const p of INHERIT) delete flat[p];
    const transform = flat["text-transform"];
    delete flat["text-transform"];
    cssToNrl(flat, props);
    Object.assign(props, place);
    for (const [state, map] of Object.entries(comp.states)) {
      const raw = {};
      for (const [k, v] of map) if (!k.startsWith("--")) raw[k] = resolveValue(resolveVars(v, vars), this.env);
      const tmp = {};
      cssToNrl(raw, tmp);
      if (state === "hover" || state === "focus-within") {
        if (tmp.background !== undefined) props.hoverBackground = tmp.background;
      } else if (state === "active") {
        if (tmp.background !== undefined) props.pressBackground = tmp.background;
      } else if ((state === "focus" || state === "focus-visible") && tmp.border !== undefined) props.focusBorder = tmp.border;
    }
    const host = this.host;
    const hn = this._ensure(el, kind);
    if (merged !== null) props.content = transformText(merged, transform);
    el._transform = transform;
    const want = new Set();
    for (const k of Object.keys(props)) {
      if (props[k] === undefined || typeof props[k] === "function") continue;
      want.add(k);
      host.set(hn, k, props[k]);
    }
    for (const k of el._applied) if (!want.has(k)) host.setWire(hn, k, undefined);
    el._applied = want;
    const events = new Set();
    const own = el._types();
    const heard = own.size === 0 ? pctx.heard : new Set([...pctx.heard, ...own]);
    for (const type of heard) {
      const name = nrlEvent(kind, type);
      if (name !== null) events.add(name);
    }
    if (tag === "button" || kind === "checkbox" || kind === "switch" || kind === "radio") events.add(nrlEvent(kind, kind === "button" ? "click" : "change"));
    if (kind === "input" || kind === "textarea" || kind === "select") {
      events.add(nrlEvent(kind, "change"));
      events.add("key");
    }
    for (const name of events) {
      if (el._native.has(name)) continue;
      host.listen(hn, name, (...args) => nativeEvent(el, name, args));
      el._native.add(name);
    }
    for (const name of [...el._native]) {
      if (events.has(name)) continue;
      host.listen(hn, name, null);
      el._native.delete(name);
    }
    const desired = [];
    const before = this._pseudo(el, "before", comp, vars, inherit, gen);
    if (before !== null) desired.push(before);
    if (merged === null && tag !== "svg" && tag !== "select") {
      const next = { vars, inherit, heard, transform };
      for (const child of el.childNodes) {
        const c = child.nodeType === 3 ? this._text(child, inherit, gen, transform) : child.nodeType === 1 ? this._element(child, next, rules, gen, extras) : null;
        if (c !== null) desired.push(c);
      }
    }
    const after = this._pseudo(el, "after", comp, vars, inherit, gen);
    if (after !== null) desired.push(after);
    this._reconcile(hn, desired, extras);
    if (el._pending !== null) {
      for (const [command, arg] of el._pending) host.emit(["x", hn.id, command, arg]);
      el._pending = null;
    }
    return hn;
  }

  _position(flat) {
    const mode = flat.position;
    delete flat.position;
    const inset = flat.inset;
    delete flat.inset;
    const parts = inset === undefined ? [] : resolveValue(inset, this.env).split(/\s+/);
    const side = (name, i) => {
      const raw = flat[name] ?? (parts.length === 0 ? undefined : parts[i] ?? parts[i - 2] ?? parts[0]);
      delete flat[name];
      if (raw === undefined || raw === "auto") return null;
      const value = resolveValue(raw, this.env).trim();
      if (value.endsWith("%")) return value;
      const n = parseFloat(value);
      return Number.isFinite(n) ? (value.endsWith("rem") ? n * 16 : n) : null;
    };
    if (mode !== "absolute" && mode !== "fixed") return {};
    return { [mode]: [side("top", 0), side("right", 1), side("bottom", 2), side("left", 3)] };
  }

  _pseudo(el, which, comp, vars, inherit, gen) {
    const map = comp.pseudo[which];
    if (map === undefined) return null;
    const flat = {};
    for (const [k, v] of map) if (!k.startsWith("--")) flat[k] = resolveVars(v, vars);
    const raw = flat.content;
    delete flat.content;
    if (raw === undefined || raw === "none" || raw === "normal") return null;
    const attr = /^attr\(\s*([\w-]+)\s*\)$/.exec(raw);
    const quoted = /^(["'])([\s\S]*)\1$/.exec(raw);
    const content = attr !== null ? (el.getAttribute(attr[1]) ?? "") : quoted === null ? "" : quoted[2].replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    const key = which === "before" ? "_before" : "_after";
    const owner = (el[key] ??= { hn: null, hnKind: null, gen: 0, _applied: new Set(), _native: new Set() });
    owner.gen = gen;
    const kind = content === "" ? "div" : "text";
    const props = {};
    const place = this._position(flat);
    for (const k of Object.keys(flat)) flat[k] = resolveValue(flat[k], this.env);
    if (flat.display === "none") return null;
    if (kind === "text") for (const p of INHERIT) flat[p] ??= inherit[p] === undefined ? undefined : resolveValue(inherit[p], this.env);
    for (const k of Object.keys(flat)) if (flat[k] === undefined) delete flat[k];
    cssToNrl(flat, props);
    Object.assign(props, place);
    if (kind === "text") props.content = content;
    return this._apply(owner, kind, props);
  }

  _apply(owner, kind, props) {
    const host = this.host;
    const hn = this._ensure(owner, kind);
    const want = new Set();
    for (const k of Object.keys(props)) {
      if (props[k] === undefined || typeof props[k] === "function") continue;
      want.add(k);
      host.set(hn, k, props[k]);
    }
    for (const k of owner._applied) if (!want.has(k)) host.setWire(hn, k, undefined);
    owner._applied = want;
    return hn;
  }
}

function transformText(text, mode) {
  if (mode === "uppercase") return text.toUpperCase();
  if (mode === "lowercase") return text.toLowerCase();
  if (mode === "capitalize") return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  return text;
}

export { DEvent, DText, DNode, build };
