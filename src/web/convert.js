// Converts an existing web page into Smear source code. A page is loaded in the same headless DOM that the web runner uses, optional clicks are performed to reach other states, and the resulting element tree is written out as a Smear module per screen. A report file summarises the nodes, calls and failures for each screen.
//
// command line:
// Running the file directly takes a config path and an output folder, writes report.json and prints one summary line per screen.

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runWeb } from "./index.js";
import { nodeExecutor } from "./node.js";
import { setDev } from "../ui/dev.js";

const EVENT_PROPS = { click: "onClick", change: "onChange", toggle: "onToggle", select: "onSelect", key: "onKey", hover: "onHover", submit: "onSubmit" };
const COLOR_KEYS = new Set(["background", "hoverBackground", "pressBackground", "color"]);
const EDGE_KEYS = new Set(["padding", "margin", "absolute", "fixed"]);

const hex = (value) => `#${value.toString(16).padStart(8, "0").replace(/ff$/, "")}`;
const ident = (text) => text.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ?? "").toUpperCase()).replace(/^(.)/, (c) => c.toUpperCase()).replace(/^(\d)/, "N$1");

function readable(key, value) {
  if (COLOR_KEYS.has(key)) {
    if (typeof value === "number") return hex(value);
    return { angle: value.angle, stops: value.stops.map(([at, c]) => [at, hex(c)]) };
  }
  if (key === "border" || key === "focusBorder" || key === "shadow") return [value[0], value[1] === undefined ? "#000" : hex(value[1])];
  if (key === "transition") {
    const c = value.curve;
    return { duration: value.duration, delay: value.delay, curve: c.type === "bezier" ? c.points : c.type === "spring" ? { spring: { stiffness: c.stiffness, damping: c.damping } } : c.type };
  }
  if (EDGE_KEYS.has(key)) {
    const [t, r, b, l] = value;
    if (t === r && r === b && b === l) return t;
    return t === b && r === l ? [t, r] : value;
  }
  if (typeof value === "object" && value !== null && typeof value.fr === "number") return `${+(value.fr * 100).toFixed(2)}%`;
  return value;
}

const literal = (value) => JSON.stringify(value).replace(/,(?=["\d{\[-])/g, ", ");

const hidden = (node) => node.props.opacity === 0 && node.props.height === 0 && node.props.clip === true;

function actionKey(node) {
  const el = node._dom;
  if (el === undefined || el.nodeType !== 1) return node.kind;
  if (el.id !== "") return `#${el.id}`;
  for (const [name, value] of el.attrs) if (name.startsWith("data-") && name !== "data-i") return value === "" ? name : `${name}=${value}`;
  const first = el.classList.item(0);
  const label = el.textContent.trim().slice(0, 24);
  return `${first === null ? el.localName : `.${first}`}${label === "" ? "" : `:${label}`}`;
}

// Writes the element tree of one screen as a Smear module. It imports only the element factories it uses, collects SVG icon paths into an ICONS table, and exports a default function that takes an on helper for events.
export function toSmear(root, { name = "Screen" } = {}) {
  const used = new Set();
  const icons = new Map();
  const components = [];
  const names = new Set([name]);
  const pad = (depth) => "  ".repeat(depth);
  const emit = (node, depth, ownsComponent = false) => {
    const el = node._dom;
    if (!ownsComponent && el?.nodeType === 1 && el.id !== "" && node.first !== null) {
      let base = ident(el.id);
      let unique = base;
      for (let i = 2; names.has(unique); i++) unique = `${base}${i}`;
      names.add(unique);
      components.push(`function ${unique}({ on }) {\n  return ${emit(node, 1, true)};\n}`);
      return `${unique}({ on })`;
    }
    const props = { ...node.props };
    let factory = node.kind;
    if (node.kind === "div" && (props.direction === "row" || props.direction === "column" || props.direction === "stack" || props.direction === "grid")) {
      factory = props.direction;
      delete props.direction;
    }
    if (factory === "switch") factory = "switch_";
    used.add(factory);
    const entries = [];
    let content = null;
    if (node.kind === "text") {
      content = props.content ?? "";
      delete props.content;
    }
    for (const [key, value] of Object.entries(props)) {
      if (key === "path") {
        if (!icons.has(value)) {
          const title = el?.parentNode?.getAttribute?.("data-i") ?? `icon${icons.size + 1}`;
          let unique = ident(title);
          for (let i = 2; [...icons.values()].includes(unique); i++) unique = `${ident(title)}${i}`;
          icons.set(value, unique);
        }
        entries.push(`path: ICONS.${icons.get(value)}`);
      } else entries.push(`${key}: ${literal(readable(key, value))}`);
    }
    for (const event of node.handlers?.keys() ?? []) {
      const prop = EVENT_PROPS[event];
      if (prop !== undefined) entries.push(`${prop}: on(${literal(actionKey(node))}, "${event}")`);
    }
    const children = node.children.filter((c) => !c.virtual && !hidden(c)).map((c) => emit(c, depth + 1));
    if (content !== null) children.push(literal(content));
    const head = entries.length === 0 ? "null" : `{ ${entries.join(", ")} }`;
    if (children.length === 0) return `${factory}(${head === "null" ? "{}" : head})`;
    const oneLine = `${factory}(${head === "null" ? "{}" : head}, ${children.join(", ")})`;
    if (oneLine.length <= 120 && !oneLine.includes("\n")) return oneLine;
    return `${factory}(${head === "null" ? "{}" : head},\n${children.map((c) => `${pad(depth + 1)}${c}`).join(",\n")},\n${pad(depth)})`;
  };
  const top = root.children.filter((c) => !c.virtual && !hidden(c)).map((c) => emit(c, 1));
  const body = top.length === 1 ? top[0] : `[\n${top.map((t) => `    ${t}`).join(",\n")},\n  ]`;
  const imports = [...used].sort();
  const parts = [`import { ${imports.join(", ")} } from "smearjs";`];
  if (icons.size > 0) parts.push(`const ICONS = {\n${[...icons].map(([path, key]) => `  ${key}: ${JSON.stringify(path)},`).join("\n")}\n};`);
  parts.push(...components);
  parts.push(`export default function ${name}({ on = () => () => {} } = {}) {\n  return ${body};\n}`);
  return `${parts.join("\n\n")}\n`;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Runs every screen in the config, performs the listed clicks, waits for the page to settle, and writes one file per screen. It returns the report entries. The config supplies the HTML, the file reader, the invoke stubs and the viewport.
export async function convert(config, outDir) {
  mkdirSync(outDir, { recursive: true });
  setDev(false);
  const report = [];
  for (const screen of config.screens) {
    const calls = [];
    const failures = [];
    const onError = (error) => failures.push(String(error?.message ?? error));
    process.on("uncaughtException", onError);
    process.on("unhandledRejection", onError);
    const globals = config.globals(calls);
    const app = runWeb({ html: config.html(), readFile: config.readFile, execute: nodeExecutor(), globals, viewport: config.viewport });
    for (const { name, error } of app.errors) failures.push(`${name}: ${error?.message ?? error}`);
    await wait(config.settle ?? 600);
    for (const selector of screen.click ?? []) {
      const target = app.document.querySelector(selector);
      if (target === null) failures.push(`selector not found: ${selector}`);
      else target.click();
      await wait(config.settle ?? 600);
    }
    app.flush();
    const title = ident(screen.name);
    writeFileSync(resolve(outDir, `${screen.name}.js`), toSmear(app.host.root, { name: title }));
    report.push({ screen: screen.name, nodes: app.host.nodes.size, calls: [...new Set(calls)], failures: [...new Set(failures)] });
    process.off("uncaughtException", onError);
    process.off("unhandledRejection", onError);
    process.on("uncaughtException", () => {});
    process.on("unhandledRejection", () => {});
  }
  return report;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, out] = process.argv.slice(2);
  if (file === undefined || out === undefined) {
    process.stderr.write("usage: node src/web/convert.js <config.mjs> <outDir>\n");
    process.exit(2);
  }
  const config = (await import(pathToFileURL(resolve(file)).href)).default;
  const report = await convert(config, resolve(out));
  writeFileSync(resolve(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  for (const r of report) process.stdout.write(`${r.screen}: ${r.nodes} nodes, ${r.calls.length} invokes, ${r.failures.length} failures ${r.failures.slice(0, 3).join(" | ")}\n`);
  process.exit(0);
}
