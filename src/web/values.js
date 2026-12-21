// Evaluates the CSS value syntax the web runner supports: var(), color-mix(), a small arithmetic and min or max subset, and linear gradients. The style code uses these helpers to turn authored values into concrete ones.

import { color } from "../ui/props.js";
import { splitTop, readBalanced } from "./selector.js";

function replaceCall(value, name, fn) {
  let out = value;
  for (let guard = 0; guard < 20; guard++) {
    const at = out.lastIndexOf(`${name}(`);
    if (at === -1) return out;
    const end = readBalanced(out, at + name.length, "(", ")");
    const result = fn(out.slice(at + name.length + 1, end));
    if (result === null) return out;
    out = out.slice(0, at) + result + out.slice(end + 1);
  }
  return out;
}

const hex8 = (n) => `#${n.toString(16).padStart(8, "0")}`;

function mixColors(body) {
  const parts = splitTop(body, ",").map((p) => p.trim());
  if (parts.length !== 3) return null;
  const read = (part) => {
    const m = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(part);
    const text = m[1].trim();
    if (!/^(#|rgba?\(|transparent$|white$|black$|red$|green$|blue$|gr[ae]y$)/.test(text)) return null;
    const value = color(text);
    return value === undefined ? null : { value, share: m[2] === undefined ? null : parseFloat(m[2]) / 100 };
  };
  const a = read(parts[1]);
  const b = read(parts[2]);
  if (a === null || b === null) return null;
  const pa = a.share ?? (b.share === null ? 0.5 : 1 - b.share);
  const pb = b.share ?? 1 - pa;
  const sum = pa + pb || 1;
  const channels = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const [ar, ag, ab, aa] = channels(a.value);
  const [br, bg, bb, ba] = channels(b.value);
  const wa = (pa / sum) * (aa / 255);
  const wb = (pb / sum) * (ba / 255);
  const alpha = wa + wb;
  const blend = (x, y) => (alpha === 0 ? 0 : Math.round((x * wa + y * wb) / alpha));
  const packed = ((blend(ar, br) << 24) | (blend(ag, bg) << 16) | (blend(ab, bb) << 8) | Math.round(alpha * Math.min(1, sum) * 255)) >>> 0;
  return hex8(packed);
}

function arithmetic(source) {
  const tokens = source.match(/-?\d*\.?\d+(?:px|rem|em|%)?|[()+*/-]/g);
  if (tokens === null) return null;
  let i = 0;
  const primary = () => {
    const t = tokens[i++];
    if (t === "(") {
      const v = sum();
      i++;
      return v;
    }
    if (t === "-") return -primary();
    if (t === undefined || t.endsWith("%")) return NaN;
    const n = parseFloat(t);
    return t.endsWith("rem") || t.endsWith("em") ? n * 16 : n;
  };
  const product = () => {
    let v = primary();
    while (tokens[i] === "*" || tokens[i] === "/") v = tokens[i++] === "*" ? v * primary() : v / primary();
    return v;
  };
  const sum = () => {
    let v = product();
    while (i < tokens.length && tokens[i] !== ")") {
      const t = tokens[i];
      if (t === "+" || t === "-") {
        i++;
        v = t === "+" ? v + product() : v - product();
      } else if (t.startsWith("-")) v += product();
      else return NaN;
    }
    return v;
  };
  const result = sum();
  return Number.isFinite(result) ? result : null;
}

// Resolves a value against an environment of custom properties, computing supported functions such as color-mix and arithmetic.
export function resolveValue(value, env) {
  let out = value.replace(/(-?[\d.]+)(vw|vh|dvh|dvw|svh|lvh)\b/g, (_, n, u) => `${(parseFloat(n) * (u.endsWith("w") ? env.width : env.height)) / 100}px`);
  if (out.indexOf("(") === -1) return out;
  out = out.replace(/env\([^()]*\)/g, "0px");
  const math = (body) => {
    const v = arithmetic(body);
    return v === null ? null : `${+v.toFixed(2)}px`;
  };
  out = replaceCall(out, "calc", math);
  for (const name of ["min", "max"]) {
    out = replaceCall(out, name, (body) => {
      const values = splitTop(body, ",").map((p) => arithmetic(p));
      return values.some((v) => v === null) ? null : `${Math[name](...values)}px`;
    });
  }
  out = replaceCall(out, "clamp", (body) => {
    const v = splitTop(body, ",").map((p) => arithmetic(p));
    return v.length !== 3 || v.some((x) => x === null) ? null : `${Math.min(v[2], Math.max(v[0], v[1]))}px`;
  });
  return replaceCall(out, "color-mix", mixColors);
}

const SIDES = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to bottom right": 135, "to bottom left": 225, "to top left": 315 };

// Parses a linear-gradient into an angle and a list of colour stops with positions. Returns null when the text is not a gradient with at least two stops.
export function gradient(value) {
  const at = value.indexOf("linear-gradient(");
  if (at === -1) return null;
  const parts = splitTop(value.slice(at + 16, readBalanced(value, at + 15, "(", ")")), ",").map((p) => p.trim());
  let angle = 180;
  const turn = /^(-?[\d.]+)deg$/.exec(parts[0]);
  if (turn !== null) {
    angle = parseFloat(turn[1]);
    parts.shift();
  } else if (parts[0] in SIDES) angle = SIDES[parts.shift()];
  const stops = parts.map((p, i) => {
    const m = /^(.*?)(?:\s+(-?[\d.]+)%)?$/.exec(p);
    return [m[2] === undefined ? i / Math.max(1, parts.length - 1) : parseFloat(m[2]) / 100, m[1].trim()];
  });
  return stops.length < 2 ? null : { angle, stops };
}

// Reads a min() expression that compares a pixel value with 100 percent and returns the pixel value. Returns null for other input.
export function minPercent(value) {
  const m = /^min\(\s*([\d.]+)px\s*,\s*100%\s*\)$|^min\(\s*100%\s*,\s*([\d.]+)px\s*\)$/.exec(value.trim());
  return m === null ? null : parseFloat(m[1] ?? m[2]);
}
