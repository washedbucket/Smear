// Parses the subset of CSS that the web runner uses for styling. It reads rule sets, media queries and custom properties, and resolves var() references. The results feed the style computation for the simulated DOM.

import { parseSelectorList, matchComplex, splitTop, readBalanced } from "./selector.js";

// Splits the body of a rule into property and value pairs.
export function parseDecls(body) {
  const out = [];
  for (const part of splitTop(body, ";")) {
    const at = part.indexOf(":");
    if (at <= 0) continue;
    const name = part.slice(0, at).trim();
    let value = part.slice(at + 1).trim();
    let important = false;
    const bang = /\s*!important\s*$/i.exec(value);
    if (bang !== null) {
      important = true;
      value = value.slice(0, bang.index);
    }
    if (name === "" || value === "") continue;
    out.push({ name: name.startsWith("--") ? name : name.toLowerCase(), value, important });
  }
  return out;
}

// Tells whether a media query such as a width condition matches the given viewport environment.
export function mediaMatches(query, env) {
  const q = query.trim().toLowerCase();
  if (q === "" || q === "all" || q === "screen") return true;
  return splitTop(q, ",").some((alt) =>
    alt
      .split(/\s+and\s+/)
      .map((c) => c.trim())
      .every((cond) => {
        if (cond === "screen" || cond === "all" || cond === "only screen") return true;
        if (cond === "print" || cond === "speech") return false;
        const m = /^\(\s*(min|max)-(width|height)\s*:\s*([\d.]+)(px|em|rem)?\s*\)$/.exec(cond);
        if (m !== null) {
          const size = parseFloat(m[3]) * (m[4] === "em" || m[4] === "rem" ? 16 : 1);
          const have = m[2] === "width" ? env.width : env.height;
          return m[1] === "min" ? have >= size : have <= size;
        }
        const s = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/.exec(cond);
        if (s !== null) return s[1] === env.scheme;
        if (/prefers-reduced-motion\s*:\s*reduce/.test(cond)) return false;
        if (/hover\s*:\s*hover|pointer\s*:\s*fine/.test(cond)) return true;
        return false;
      }),
  );
}

// Parses a stylesheet into a RuleSet, skipping media rules that do not match the environment.
export function parseCss(text, env) {
  const rules = [];
  let order = 0;
  const source = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const run = (s) => {
    let i = 0;
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (i >= s.length) break;
      if (s[i] === "@") {
        const brace = s.indexOf("{", i);
        const semi = s.indexOf(";", i);
        if (brace === -1 || (semi !== -1 && semi < brace)) {
          i = semi === -1 ? s.length : semi + 1;
          continue;
        }
        const end = readBalanced(s, brace, "{", "}");
        const head = s.slice(i, brace).trim();
        const inner = s.slice(brace + 1, end);
        if (/^@media\b/i.test(head)) {
          if (mediaMatches(head.slice(6), env)) run(inner);
        } else if (/^@(supports|layer)\b/i.test(head)) run(inner);
        i = end + 1;
        continue;
      }
      const brace = s.indexOf("{", i);
      if (brace === -1) break;
      const end = readBalanced(s, brace, "{", "}");
      const decls = parseDecls(s.slice(brace + 1, end));
      for (const cx of parseSelectorList(s.slice(i, brace))) {
        if (cx.skip || decls.length === 0) continue;
        rules.push({ cx, spec: cx.spec, order: order++, decls, state: cx.state, element: cx.element });
      }
      i = end + 1;
    }
  };
  run(source);
  return rules;
}

// Holds the parsed rules and the custom properties. Matching a rule set against an element returns the declarations that apply.
export class RuleSet {
  constructor(rules) {
    this.byId = new Map();
    this.byClass = new Map();
    this.byTag = new Map();
    this.rest = [];
    const add = (map, key, rule) => {
      const list = map.get(key);
      if (list === undefined) map.set(key, [rule]);
      else list.push(rule);
    };
    for (const rule of rules) {
      const last = rule.cx.parts[rule.cx.parts.length - 1];
      if (last.id !== null) add(this.byId, last.id, rule);
      else if (last.classes.length > 0) add(this.byClass, last.classes[0], rule);
      else if (last.tag !== null && last.tag !== "*") add(this.byTag, last.tag, rule);
      else this.rest.push(rule);
    }
  }

  compute(el, inline) {
    const found = [];
    const take = (list) => {
      if (list === undefined) return;
      for (const rule of list) if (matchComplex(el, rule.cx)) found.push(rule);
    };
    if (el.id !== "") take(this.byId.get(el.id));
    for (const name of el.classList) take(this.byClass.get(name));
    take(this.byTag.get(el.localName));
    take(this.rest);
    found.sort((a, b) => a.spec - b.spec || a.order - b.order);
    const base = new Map();
    const states = {};
    const pseudo = {};
    const important = [];
    for (const rule of found) {
      if (rule.element && rule.state !== null) continue;
      const target = rule.element ? (pseudo[rule.element] ??= new Map()) : rule.state === null ? base : (states[rule.state] ??= new Map());
      for (const d of rule.decls) {
        if (d.important) important.push([target, d]);
        else target.set(d.name, d.value);
      }
    }
    for (const [name, value] of inline) base.set(name, value);
    for (const [target, d] of important) target.set(d.name, d.value);
    return { base, states, pseudo };
  }
}

// Replaces var(--name) references in a value with the values of the custom properties, including fallbacks.
export function resolveVars(value, vars) {
  let out = value;
  for (let n = 0; n < 8 && out.indexOf("var(") !== -1; n++) {
    out = out.replace(/var\(\s*(--[^,)\s]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (_, name, fallback) => vars.get(name) ?? fallback ?? "");
  }
  return out.trim();
}
