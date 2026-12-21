// Normalises prop values before they reach the host. It converts colours, paints, lengths, edge spacing, curves and transitions into the form the native renderer expects, and it lists which props and events are valid.

import { warn } from "./dev.js";

const NAMED = {
  transparent: 0x00000000,
  black: 0x000000ff,
  white: 0xffffffff,
  red: 0xff0000ff,
  green: 0x008000ff,
  blue: 0x0000ffff,
  gray: 0x808080ff,
  grey: 0x808080ff,
};

const pack = (r, g, b, a) => (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;

// Convert a colour text or number into the numeric colour value. paint also accepts gradients.
export function color(value) {
  if (typeof value === "number") return pack((value >> 16) & 255, (value >> 8) & 255, value & 255, 255);
  if (Array.isArray(value)) return pack(value[0], value[1], value[2], value.length > 3 ? Math.round(value[3] * 255) : 255);
  if (typeof value === "string") {
    const s = value.trim().toLowerCase();
    if (s in NAMED) return NAMED[s];
    let m = /^#([0-9a-f]{3,4})$/.exec(s);
    if (m) {
      const [r, g, b, a = "f"] = m[1];
      return pack(parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16), parseInt(a + a, 16));
    }
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
    if (m) return pack(parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4), 16), m[2] === undefined ? 255 : parseInt(m[2], 16));
    m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
    if (m) return pack(+m[1], +m[2], +m[3], m[4] === undefined ? 255 : Math.round(+m[4] * 255));
  }
  warn(`color:${String(value)}`, `unknown color ${JSON.stringify(value)}; use "#rrggbb", "#rrggbbaa", rgb(), a number 0xRRGGBB or [r, g, b, a?]`);
  return undefined;
}

export function paint(value) {
  if (value !== null && typeof value === "object" && !Array.isArray(value) && value.stops !== undefined) {
    return { angle: value.angle ?? 0, stops: value.stops.map(([at, c]) => [at, color(c)]) };
  }
  return color(value);
}

// Converts a number, pixel text or percentage into the length form the renderer expects.
export function length(value) {
  if (typeof value === "number") return value;
  if (value === "auto") return "auto";
  if (typeof value === "string" && /^-?[\d.]+%$/.test(value)) return { fr: parseFloat(value) / 100 };
  if (value !== null && typeof value === "object" && typeof value.fr === "number") return { fr: value.fr };
  warn(`length:${String(value)}`, `unknown length ${JSON.stringify(value)}; use a number (px), "50%" or "auto"`);
  return undefined;
}

// Expands a one, two, three or four value edge spacing into top, right, bottom and left.
export function edges(value) {
  if (typeof value === "number") return [value, value, value, value];
  if (Array.isArray(value)) {
    if (value.length === 2) return [value[0], value[1], value[0], value[1]];
    if (value.length === 4) return value.slice();
  } else if (value !== null && typeof value === "object") {
    const { top, right, bottom, left, x, y } = value;
    return [top ?? y ?? 0, right ?? x ?? 0, bottom ?? y ?? 0, left ?? x ?? 0];
  }
  warn(`edges:${JSON.stringify(value)}`, `edges must be a number, [vertical, horizontal], [top, right, bottom, left] or {top,right,bottom,left,x,y}`);
  return undefined;
}

const CURVES = ["linear", "easeIn", "easeOut", "easeInOut", "back"];

// Convert easing names and transition settings.
export function curve(value) {
  if (value === undefined) return { type: "easeOut" };
  if (typeof value === "string" && CURVES.includes(value)) return { type: value };
  if (Array.isArray(value) && value.length === 4) return { type: "bezier", points: value.slice() };
  if (value !== null && typeof value === "object") {
    if (Array.isArray(value.bezier)) return { type: "bezier", points: value.bezier.slice() };
    if (value.spring !== undefined) return { type: "spring", stiffness: value.spring.stiffness ?? 170, damping: value.spring.damping ?? 1 };
  }
  warn(`curve:${JSON.stringify(value)}`, `unknown curve; use ${CURVES.join(", ")}, [x1,y1,x2,y2] or {spring:{stiffness,damping}}`);
  return { type: "easeOut" };
}

export function transition(value) {
  if (value === true) return { duration: 0.2, delay: 0, curve: curve() };
  if (value === false || value === null || value === undefined) return undefined;
  return { duration: value.duration ?? 0.2, delay: value.delay ?? 0, curve: curve(value.curve) };
}

const pair = (value) => (Array.isArray(value) ? [value[0], color(value[1])] : [value.width ?? value.blur, color(value.color)]);

function oneOf(name, allowed) {
  return (value) => {
    if (allowed.includes(value)) return value;
    warn(`${name}:${String(value)}`, `${name} must be one of ${allowed.join(", ")}; got ${JSON.stringify(value)}`);
    return undefined;
  };
}

const num = (value) => (typeof value === "number" ? value : Number(value));
const flag = (value) => value === true || value === 1 || value === "";
const str = (value) => (value === null || value === undefined ? undefined : String(value));
const same = (value) => value;

// Table of every supported prop with its normaliser.
export const PROPS = {
  direction: oneOf("direction", ["row", "column", "stack", "grid"]),
  columns: num,
  span: num,
  padding: edges,
  margin: edges,
  gap: num,
  grow: (v) => (v === true ? 1 : v === false ? 0 : num(v)),
  noShrink: flag,
  width: length,
  height: length,
  minWidth: num,
  minHeight: num,
  maxWidth: num,
  maxHeight: num,
  alignItems: oneOf("alignItems", ["start", "center", "end", "stretch"]),
  alignSelf: oneOf("alignSelf", ["start", "center", "end", "stretch"]),
  justify: oneOf("justify", ["start", "center", "end", "between", "around", "evenly"]),
  absolute: edges,
  fixed: edges,
  background: paint,
  hoverBackground: paint,
  pressBackground: paint,
  radius: num,
  border: pair,
  focusBorder: pair,
  shadow: pair,
  opacity: num,
  clip: flag,
  scroll: flag,
  pointer: flag,
  layer: flag,
  transition,
  appear: flag,
  role: str,
  checked: flag,
  selected: same,
  label: str,
  tooltip: str,
  modal: flag,
  focusable: flag,
  key: str,
  content: str,
  size: same,
  color,
  bold: flag,
  value: same,
  placeholder: str,
  rows: num,
  look: (v) => ({
    background: v.background === undefined ? undefined : color(v.background),
    text: v.text === undefined ? undefined : color(v.text),
    placeholder: v.placeholder === undefined ? undefined : color(v.placeholder),
    border: v.border === undefined ? undefined : color(v.border),
    focus: v.focus === undefined ? undefined : color(v.focus),
    radius: v.radius,
  }),
  caption: str,
  title: str,
  titles: (v) => Array.from(v, String),
  options: (v) => Array.from(v, String),
  min: num,
  max: num,
  count: num,
  rowHeight: num,
  src: same,
  path: str,
  stroke: num,
  viewbox: num,
  z: num,
  font: oneOf("font", ["sans", "serif", "mono"]),
  weight: num,
  italic: flag,
  textAlign: oneOf("textAlign", ["left", "center", "right", "justify"]),
  lineHeight: num,
  letterSpacing: num,
  nowrap: flag,
  ellipsis: flag,
  wrap: flag,
  borderTop: pair,
  borderRight: pair,
  borderBottom: pair,
  borderLeft: pair,
};

// Applies the normaliser for one prop.
export function normalize(prop, value) {
  if (value === undefined || value === null) return undefined;
  const fn = PROPS[prop];
  return fn === undefined ? value : fn(value);
}

// Table of supported event names.
export const EVENTS = {
  onClick: "click",
  onHover: "hover",
  onDrag: "drag",
  onKey: "key",
  onPinch: "pinch",
  onValue: "value",
  onChange: "change",
  onSubmit: "submit",
  onToggle: "toggle",
  onSelect: "select",
  onDismiss: "dismiss",
  onFocus: "focus",
  onBlur: "blur",
  onScroll: "scroll",
  onWheel: "wheel",
  onPointer: "pointer",
  onDblClick: "dblclick",
  onContextMenu: "contextmenu",
};
