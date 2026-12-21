// Compatibility layer that turns HTML tags, inline style strings and CSS values into Smear element kinds and props. It is used by the converters so that markup from a web page can be shown with Smear elements.

import { untrack } from "../reactivity/core.js";
import { warn } from "./dev.js";
import { PROPS } from "./props.js";
import { gradient } from "../web/values.js";
import { splitTop } from "../web/selector.js";

const TEXT = new Set(["span", "p", "label", "a", "strong", "b", "em", "i", "small", "code", "pre", "legend", "figcaption", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);
const BLOCK = new Set(["div", "section", "article", "main", "header", "footer", "nav", "aside", "form", "ul", "ol", "li", "fieldset", "figure", "details", "summary", "body"]);
const HEADING = { h1: 32, h2: 24, h3: 19, h4: 16, h5: 13, h6: 11 };
const DROPPED = new Set(["className", "class", "id", "htmlFor", "for", "href", "target", "rel", "type", "name", "tabIndex", "autoFocus", "autoComplete", "role", "lang", "dir", "draggable", "spellCheck", "onFocus", "onBlur", "onScroll", "onLoad", "onError"]);
const ALIAS = { onclick: "onClick", onchange: "onChange", oninput: "onChange", onInput: "onChange", onkeydown: "onKey", onKeyDown: "onKey", onKeyUp: "onKey", onkeyup: "onKey", onMouseEnter: "onHover", onMouseOver: "onHover", onmouseover: "onHover", onsubmit: "onSubmit", defaultValue: "value", defaultChecked: "checked", title: "tooltip", alt: "label" };
const FLEX = { "flex-start": "start", start: "start", "flex-end": "end", end: "end", center: "center", stretch: "stretch", "space-between": "between", "space-around": "around", "space-evenly": "evenly" };
const DIRECTION = { row: "row", "row-reverse": "row", column: "column", "column-reverse": "column" };

// Set of HTML tag names that have a Smear equivalent.
export const HTML_TAGS = new Set([...TEXT, ...BLOCK, "input", "textarea", "button", "img", "select", "dialog", "hr", "br", "table", "tbody", "thead", "tr", "td", "th"]);

const MARKERS = new Set(["className", "class", "id", "htmlFor", "href", "type", "title", "alt", "disabled", "defaultValue", "defaultChecked", "onInput", "onMouseEnter", "onMouseOver", "onKeyDown", "onKeyUp", "onclick", "onchange", "oninput", "onFocus", "onBlur"]);

// Tells whether a name is a known HTML tag.
export function isHtmlTag(tag) {
  return HTML_TAGS.has(tag);
}

// Checks whether a props object carries HTML-style attributes such as class or style strings.
export function looksHtml(props) {
  if (props === null || props === undefined) return false;
  for (const key of Object.keys(props)) {
    if (MARKERS.has(key)) return true;
    if (key === "style") {
      const value = props.style;
      if (typeof value === "string") return true;
      if (value !== null && typeof value === "object") for (const name of Object.keys(value)) if (!(name in PROPS)) return true;
    }
  }
  return false;
}

function px(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  const m = /^(-?[\d.]+)(px|rem|em)?$/.exec(value.trim());
  if (m === null) return undefined;
  return m[2] === "rem" || m[2] === "em" ? parseFloat(m[1]) * 16 : parseFloat(m[1]);
}

function lengthOf(value) {
  if (value === "auto") return "auto";
  if (typeof value === "string" && value.trim().endsWith("%")) return value.trim();
  return px(value);
}

function box(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  const parts = value.trim().split(/\s+/).map(px);
  if (parts.some((p) => p === undefined)) return undefined;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2 || parts.length === 4) return parts;
  if (parts.length === 3) return [parts[0], parts[1], parts[2], parts[1]];
  return undefined;
}

function side(name, index, value) {
  return (current) => {
    const out = Array.isArray(current) ? current.slice() : [0, 0, 0, 0];
    out[index] = px(value) ?? 0;
    return out;
  };
}

function border(value) {
  if (typeof value !== "string") return undefined;
  const width = /(-?[\d.]+)(?:px)?/.exec(value);
  const color = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|\b[a-z]+\b)\s*$/.exec(value.trim());
  if (width === null || color === null) return undefined;
  return [parseFloat(width[1]), color[1]];
}

function duration(value) {
  const m = /([\d.]+)(ms|s)/.exec(String(value));
  if (m === null) return undefined;
  return { duration: m[2] === "ms" ? parseFloat(m[1]) / 1000 : parseFloat(m[1]) };
}

// Converts one CSS property and value into the matching Smear prop. Unsupported or invalid values are reported with a warning.
export function css(name, value) {
  const key = name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const one = (prop, v) => (v === undefined ? bad(name, value) : { [prop]: v });
  switch (key) {
    case "background":
    case "backgroundColor":
    case "backgroundImage": {
      const text = String(value);
      if (text === "none") return {};
      const g = gradient(text);
      if (g !== null) return { background: g };
      return one("background", value);
    }
    case "color":
      return one("color", value);
    case "fontSize":
      return one("size", px(value));
    case "fontWeight": {
      const weight = value === "bold" || value === "bolder" ? 700 : value === "normal" ? 400 : Number(value) || 400;
      return { bold: weight >= 600, weight };
    }
    case "fontFamily": {
      const text = String(value).toLowerCase();
      return { font: /mono|consolas|courier/.test(text) ? "mono" : /(^|[^-])serif|georgia|times/.test(text.replace(/sans-serif/g, "")) ? "serif" : "sans" };
    }
    case "fontStyle":
      return { italic: value === "italic" };
    case "textAlign":
      return one("textAlign", { left: "left", start: "left", center: "center", right: "right", end: "right", justify: "justify" }[value]);
    case "lineHeight": {
      if (value === "normal") return {};
      const text = String(value).trim();
      const size = px(text);
      return one("lineHeight", /^[\d.]+$/.test(text) ? Number(text) : size === undefined ? undefined : -size);
    }
    case "letterSpacing":
      return value === "normal" ? {} : one("letterSpacing", px(value));
    case "whiteSpace":
      return { nowrap: value === "nowrap" || value === "pre" };
    case "textOverflow":
      return { ellipsis: value === "ellipsis" };
    case "flexWrap":
      return { wrap: value === "wrap" };
    case "zIndex":
      return value === "auto" ? {} : { z: Number(value) };
    case "visibility":
      return value === "hidden" ? { opacity: 0 } : {};
    case "borderTop":
    case "borderRight":
    case "borderBottom":
    case "borderLeft": {
      if (value === "none" || value === "0") return {};
      return one(key, border(value));
    }
    case "padding":
      return one("padding", box(value));
    case "margin":
      return one("margin", box(value));
    case "paddingTop":
    case "marginTop":
      return { [key.slice(0, -3).toLowerCase()]: side(key, 0, value) };
    case "paddingRight":
    case "marginRight":
      return { [key.slice(0, -5).toLowerCase()]: side(key, 1, value) };
    case "paddingBottom":
    case "marginBottom":
      return { [key.slice(0, -6).toLowerCase()]: side(key, 2, value) };
    case "paddingLeft":
    case "marginLeft":
      return { [key.slice(0, -4).toLowerCase()]: side(key, 3, value) };
    case "width":
    case "height":
      return one(key, lengthOf(value));
    case "minWidth":
    case "minHeight":
    case "maxWidth":
    case "maxHeight":
    case "gap":
      return one(key, px(value));
    case "borderRadius":
      return one("radius", px(value));
    case "border":
      if (value === "none" || value === "0") return {};
      return one("border", border(value));
    case "opacity":
      return { opacity: Number(value) };
    case "display":
      if (value === "none") return { height: 0, opacity: 0, clip: true };
      return value === "flex" || value === "block" || value === "inline" || value === "inline-block" ? {} : value === "grid" ? { direction: "grid" } : bad(name, value);
    case "flexDirection":
      return one("direction", DIRECTION[value]);
    case "alignItems":
      return one("alignItems", FLEX[value]);
    case "alignSelf":
      return one("alignSelf", FLEX[value]);
    case "justifyContent":
      return one("justify", FLEX[value]);
    case "flex":
    case "flexGrow":
      return { grow: Number(String(value).split(" ")[0]) || 0 };
    case "flexShrink":
      return { noShrink: Number(value) === 0 };
    case "overflow":
    case "overflowY":
    case "overflowX":
      return value === "hidden" ? { clip: true } : value === "auto" || value === "scroll" ? { scroll: true } : {};
    case "cursor":
      return { pointer: value === "pointer" };
    case "transition":
      return one("transition", duration(value));
    case "boxShadow": {
      if (value === "none") return {};
      for (const layer of splitTop(String(value), ",")) {
        if (/\binset\b/.test(layer)) continue;
        const tint = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/.exec(layer);
        const sizes = layer.replace(tint?.[0] ?? "", "").trim().split(/\s+/).map(px);
        if (tint !== null && sizes.length >= 2) return { shadow: [sizes[2] ?? 0, tint[1]] };
      }
      return {};
    }
    case "gridTemplateColumns":
      return one("columns", String(value).trim().split(/\s+/).length);
    default:
      return bad(name, value);
  }
}

function bad(name, value) {
  warn(`css:${name}`, `CSS "${name}: ${String(value)}" has no Nrl equivalent and is ignored; use Nrl props (padding, background, radius, ...)`);
  return {};
}

function expand(name, value, out) {
  if (typeof value === "function") {
    const keys = Object.keys(untrack(() => css(name, value())));
    for (const k of keys) out[k] = () => css(name, value())[k];
    return;
  }
  const result = css(name, value);
  for (const k of Object.keys(result)) {
    const v = result[k];
    if (typeof v === "function") {
      const current = out[k];
      out[k] = v(typeof current === "function" ? undefined : current);
    } else out[k] = v;
  }
}

export function style(value, out = {}) {
  if (value === null || value === undefined) return out;
  if (typeof value === "string") {
    for (const part of value.split(";")) {
      const at = part.indexOf(":");
      if (at > 0) expand(part.slice(0, at).trim(), part.slice(at + 1).trim(), out);
    }
    return out;
  }
  for (const name of Object.keys(value)) expand(name, value[name], out);
  return out;
}

function shim(value) {
  const target = { value, checked: value };
  return { target, currentTarget: target, value, preventDefault() {}, stopPropagation() {} };
}

function event(fn) {
  return typeof fn === "function" ? (...args) => fn(shim(args[0])) : fn;
}

// Maps an HTML tag and its props to a Smear kind and a props object.
export function translate(tag, props) {
  let kind = "div";
  const out = {};
  if (TEXT.has(tag)) kind = "text";
  else if (tag === "button") kind = "button";
  else if (tag === "textarea") kind = "textarea";
  else if (tag === "img") kind = "image";
  else if (tag === "select") kind = "select";
  else if (tag === "dialog") kind = "dialog";
  else if (tag === "input") {
    const type = props?.type;
    kind = type === "checkbox" ? "checkbox" : type === "radio" ? "radio" : type === "range" ? "slider" : "input";
  } else if (tag === "hr") {
    out.height = 1;
    out.background = "#00000033";
  } else if (tag === "tr") out.direction = "row";
  else if (tag === "table" || tag === "tbody" || tag === "thead" || BLOCK.has(tag) || tag === "td" || tag === "th") out.direction = tag === "td" || tag === "th" ? "row" : "column";
  if (tag === "td" || tag === "th") out.grow = 1;
  if (tag === "ol" || tag === "ul") out.direction = "column";
  if (HEADING[tag] !== undefined) {
    out.size = HEADING[tag];
    out.bold = true;
  }
  if (tag === "strong" || tag === "b" || tag === "th") out.bold = true;
  if (kind === "div" && tag === "li") out.direction = "row";
  if (props === null || props === undefined) return { kind, props: out };
  for (const key of Object.keys(props)) {
    const value = props[key];
    if (DROPPED.has(key)) continue;
    if (key === "style") {
      if (typeof value === "function") {
        out.style = () => style(value());
      // Parses an inline style string and writes the converted props into out.
      } else style(value, out);
    } else if (key === "disabled" || key === "readOnly" || key === "hidden") {
      if (value) warn(`html:${key}`, `"${key}" is not supported by Nrl and is ignored`);
    } else if (key === "children" || key === "ref" || key === "use" || key.startsWith("bind:")) out[key] = value;
    else if (key === "min" || key === "max") out[key] = value;
    else if (key === "src") out.src = value;
    else {
      const name = ALIAS[key] ?? key;
      out[name] = name.startsWith("on") && name !== "on" ? event(value) : value;
    }
  }
  return { kind, props: out };
}
