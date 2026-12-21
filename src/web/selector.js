// CSS selector engine for the simulated DOM. It parses selector lists with combinators, attribute checks, pseudo-classes and nth expressions, and matches them against elements.

const STATE = new Set(["hover", "active", "focus", "focus-within", "focus-visible", "visited", "link", "target"]);
const IDENT = /^(?:\\.|[-\w -￿])+/;
const cache = new Map();

const unescape = (text) => text.replace(/\\(.)/g, "$1");

// Helpers that split text at top-level separators and read balanced brackets, used by the parser.
function splitTop(text, separator) {
  const out = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== "") {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === separator && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

function readBalanced(text, i, open, close) {
  let depth = 0;
  for (let k = i; k < text.length; k++) {
    if (text[k] === open) depth++;
    else if (text[k] === close && --depth === 0) return k;
  }
  return text.length;
}

function parseCompoundAttr(body) {
  const m = /^\s*([^\s~|^$*=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+[iIsS])?)?\s*$/.exec(body);
  if (m === null) return null;
  return { name: m[1].toLowerCase(), op: m[2] ?? null, value: m[3] ?? m[4] ?? m[5] ?? "" };
}

function parseComplex(source) {
  const s = source.trim();
  const parts = [];
  let cur = null;
  let pending = null;
  let skip = false;
  let element = null;
  let state = null;
  let i = 0;
  const push = () => {
    if (cur !== null) {
      parts.push(cur);
      cur = null;
    }
  };
  const begin = () => {
    if (cur === null) {
      cur = { tag: null, id: null, classes: [], attrs: [], pseudos: [], comb: pending };
      pending = null;
    }
  };
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (cur !== null) {
        push();
        pending = " ";
      }
      continue;
    }
    if (ch === ">" || ch === "+" || ch === "~") {
      push();
      pending = ch;
      i++;
      continue;
    }
    begin();
    if (ch === "*") {
      cur.tag = "*";
      i++;
    } else if (ch === "#") {
      const m = IDENT.exec(s.slice(i + 1));
      if (m === null) return { skip: true };
      cur.id = unescape(m[0]);
      i += 1 + m[0].length;
    } else if (ch === ".") {
      const m = IDENT.exec(s.slice(i + 1));
      if (m === null) return { skip: true };
      cur.classes.push(unescape(m[0]));
      i += 1 + m[0].length;
    } else if (ch === "[") {
      const end = readBalanced(s, i, "[", "]");
      const attr = parseCompoundAttr(s.slice(i + 1, end));
      if (attr === null) return { skip: true };
      cur.attrs.push(attr);
      i = end + 1;
    } else if (ch === ":") {
      if (s[i + 1] === ":") {
        const m = IDENT.exec(s.slice(i + 2));
        if (m !== null && (m[0] === "before" || m[0] === "after")) element = m[0];
        else skip = true;
        i += 2 + (m === null ? 0 : m[0].length);
        continue;
      }
      const m = IDENT.exec(s.slice(i + 1));
      if (m === null) return { skip: true };
      const name = m[0].toLowerCase();
      i += 1 + m[0].length;
      let arg = null;
      if (s[i] === "(") {
        const end = readBalanced(s, i, "(", ")");
        arg = s.slice(i + 1, end);
        i = end + 1;
      }
      if (name === "before" || name === "after") element = name;
      else if (name === "first-line" || name === "first-letter" || name === "selection" || name === "placeholder") skip = true;
      else if (STATE.has(name)) state = state ?? name;
      else cur.pseudos.push({ name, arg: arg === null ? null : /^(not|is|where)$/.test(name) ? parseSelectorList(arg) : arg.trim() });
    } else {
      const m = IDENT.exec(s.slice(i));
      if (m === null) return { skip: true };
      cur.tag = unescape(m[0]).toLowerCase();
      i += m[0].length;
    }
  }
  push();
  if (parts.length === 0) return { skip: true };
  let ids = 0;
  let classes = 0;
  let tags = 0;
  for (const p of parts) {
    if (p.id !== null) ids++;
    classes += p.classes.length + p.attrs.length + p.pseudos.length;
    if (p.tag !== null && p.tag !== "*") tags++;
  }
  return { parts, skip, state, element, spec: ids * 10000 + classes * 100 + tags };
}

// Parses a comma separated selector list. Results are cached.
export function parseSelectorList(text) {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const list = splitTop(text, ",").map(parseComplex);
  if (cache.size > 2000) cache.clear();
  cache.set(text, list);
  return list;
}

function attrMatch(el, { name, op, value }) {
  if (!el.hasAttribute(name)) return false;
  if (op === null) return true;
  const v = el.getAttribute(name);
  switch (op) {
    case "=":
      return v === value;
    case "~=":
      return v.split(/\s+/).includes(value);
    case "|=":
      return v === value || v.startsWith(`${value}-`);
    case "^=":
      return value !== "" && v.startsWith(value);
    case "$=":
      return value !== "" && v.endsWith(value);
    case "*=":
      return value !== "" && v.includes(value);
  }
  return false;
}

function elementIndex(el) {
  let n = 1;
  for (let p = el.previousElementSibling; p !== null; p = p.previousElementSibling) n++;
  return n;
}

function nth(arg, index) {
  const a = arg.replace(/\s+/g, "").toLowerCase();
  if (a === "odd") return index % 2 === 1;
  if (a === "even") return index % 2 === 0;
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(a);
  if (m !== null) {
    const step = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : parseInt(m[1], 10);
    const offset = m[2] === undefined ? 0 : parseInt(m[2], 10);
    if (step === 0) return index === offset;
    const k = (index - offset) / step;
    return Number.isInteger(k) && k >= 0;
  }
  return index === parseInt(a, 10);
}

function matchesAny(el, list) {
  for (const cx of list) if (!cx.skip && !cx.element && matchComplex(el, cx)) return true;
  return false;
}

function pseudo(el, { name, arg }) {
  switch (name) {
    case "first-child":
      return el.previousElementSibling === null;
    case "last-child":
      return el.nextElementSibling === null;
    case "only-child":
      return el.previousElementSibling === null && el.nextElementSibling === null;
    case "nth-child":
      return nth(arg, elementIndex(el));
    case "not":
      return !matchesAny(el, arg);
    case "is":
    case "where":
      return matchesAny(el, arg);
    case "checked":
      return !!el.checked;
    case "disabled":
      return el.hasAttribute("disabled");
    case "enabled":
      return !el.hasAttribute("disabled");
    case "empty":
      return el.childNodes.length === 0;
    case "root":
      return el.localName === "html";
    case "scope":
      return el === scope;
    default:
      return false;
  }
}

function compound(el, c) {
  if (c.tag !== null && c.tag !== "*" && el.localName !== c.tag) return false;
  if (c.id !== null && el.id !== c.id) return false;
  for (const name of c.classes) if (!el.classList.contains(name)) return false;
  for (const attr of c.attrs) if (!attrMatch(el, attr)) return false;
  for (const p of c.pseudos) if (!pseudo(el, p)) return false;
  return true;
}

function matchAt(el, parts, k) {
  if (!compound(el, parts[k])) return false;
  if (k === 0) return true;
  switch (parts[k].comb) {
    case ">": {
      const p = el.parentElement;
      return p !== null && matchAt(p, parts, k - 1);
    }
    case "+": {
      const p = el.previousElementSibling;
      return p !== null && matchAt(p, parts, k - 1);
    }
    case "~":
      for (let p = el.previousElementSibling; p !== null; p = p.previousElementSibling) if (matchAt(p, parts, k - 1)) return true;
      return false;
    default:
      for (let p = el.parentElement; p !== null; p = p.parentElement) if (matchAt(p, parts, k - 1)) return true;
      return false;
  }
}

let scope = null;

// Runs fn with the scope node set, used for the :scope pseudo-class.
export function withScope(node, fn) {
  const previous = scope;
  scope = node;
  try {
    return fn();
  } finally {
    scope = previous;
  }
}

// Test whether an element matches a parsed complex selector or a selector string.
export function matchComplex(el, cx) {
  return matchAt(el, cx.parts, cx.parts.length - 1);
}

export function matchesSelector(el, text) {
  return matchesAny(el, parseSelectorList(text));
}

export { splitTop, readBalanced };
