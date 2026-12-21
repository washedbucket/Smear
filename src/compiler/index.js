// This is the public entry point of the compiler. It turns JSX-style or Smear template modules into plain JavaScript calls for the runtime, adds hot-module-replacement wiring in development, and exposes the analysis helpers. Bundler plugins call into this file.
//
// re-exports:
// The file also re-exports analyze, plan and renderHints from graph.js, DEFAULT_RUNTIME from parse.js, precompress from precompress.js and imageSize from images.js.

import { simple } from "./walk.js";
import { SourceEditor } from "./edit.js";
import { DEFAULT_RUNTIME, parseModule } from "./parse.js";
import { imageDimensions } from "./images.js";
import { emitElement, readCall } from "./jsx.js";
import { KINDS } from "../ui/elements.js";

const KIND_NAMES = new Set(Object.keys(KINDS));
const FACTORY_NAMES = { div: "div", row: "row", column: "column", stack: "stack", grid: "grid", text: "text", button: "button", input: "input", textarea: "textarea", image: "image", icon: "icon", checkbox: "checkbox", switch_: "switch", slider: "slider", radio: "radio", select: "select", tabs: "tabs", dialog: "dialog", list: "list", deferred: "deferred" };
const JSX_NAMES = new Set(["jsx", "jsxs", "jsxDEV"]);

function location(filename, node) {
  return `${filename}:${node.loc.start.line}:${node.loc.start.column + 1}`;
}

function isJsxRuntime(source, runtime) {
  const jsx = runtime.jsx ?? DEFAULT_RUNTIME.jsx;
  return source === jsx || source === jsx.replace(/jsx-runtime$/, "jsx-dev-runtime");
}

function collectFactories(ast, runtime) {
  const factories = new Map();
  factories.kinds = new Map();
  for (const node of ast.body) {
    if (node.type !== "ImportDeclaration") continue;
    const source = node.source.value;
    const core = source === runtime.core;
    const jsx = !core && isJsxRuntime(source, runtime);
    if (!core && !jsx) continue;
    for (const specifier of node.specifiers) {
      if (specifier.type !== "ImportSpecifier") continue;
      const imported = specifier.imported.name ?? specifier.imported.value;
      const local = specifier.local.name;
      if (core && imported === "h") factories.set(local, "h");
      else if (core && FACTORY_NAMES[imported] !== undefined) {
        factories.set(local, "factory");
        factories.kinds.set(local, FACTORY_NAMES[imported]);
      } else if (jsx && JSX_NAMES.has(imported)) factories.set(local, "jsx");
    }
  }
  return factories;
}

function containsElement(node, factories, kinds) {
  let found = false;
  simple(node, {
    CallExpression(inner) {
      if (readCall(inner, factories, kinds) !== null) found = true;
    },
  });
  return found;
}

function hotComponents(ast, factories) {
  const components = [];
  for (const node of ast.body) {
    if (node.type !== "ExportNamedDeclaration" && node.type !== "ExportDefaultDeclaration") continue;
    const decl = node.declaration;
    if (decl === null || decl === undefined) return null;
    if (decl.type !== "FunctionDeclaration" || decl.id === null || decl.async || decl.generator) return null;
    if (!/^[A-Z]/.test(decl.id.name) || !containsElement(decl, factories, KIND_NAMES)) return null;
    components.push({ node, decl, isDefault: node.type === "ExportDefaultDeclaration" });
  }
  return components.length > 0 ? components : null;
}

function applyHmr(s, ast, factories, filename, runtime) {
  const components = hotComponents(ast, factories);
  if (components === null) return false;
  const footer = [];
  for (const { node, decl, isDefault } of components) {
    const name = decl.id.name;
    const impl = `${name}$$impl`;
    const id = JSON.stringify(`${filename}#${name}`);
    s.overwrite(node.start, decl.id.end, `function ${impl}`);
    footer.push(
      `${isDefault ? "export default " : "export "}function ${name}(...args) { return __smear_hmrRender(${id}, ${impl}, args); }`,
      `__smear_hmrRegister(${id}, ${impl});`,
    );
  }
  footer.push("if (import.meta.hot) import.meta.hot.accept();");
  s.append(`\n${footer.join("\n")}\n`);
  s.prepend(`import { hmrRegister as __smear_hmrRegister, hmrRender as __smear_hmrRender } from ${JSON.stringify(runtime.hmr ?? DEFAULT_RUNTIME.hmr)};\n`);
  return true;
}

// Transforms one module. It finds the factory and JSX calls, rewrites element creation into runtime calls, optionally adds hot-reload markers for components, and returns the new code with an optional source map.
export function compile(code, { filename = "module.js", runtime = DEFAULT_RUNTIME, sourceMap = true, images = {}, hmr = false } = {}) {
  const ast = parseModule(code);
  const factories = collectFactories(ast, runtime);
  const warnings = [];
  if (factories.size === 0) return { code, map: null, elements: 0, warnings };
  const s = new SourceEditor(code);
  const hoisted = [];
  const wires = new Map();
  const candidates = [];
  simple(ast, {
    CallExpression(node) {
      const call = readCall(node, factories, KIND_NAMES);
      if (call !== null) candidates.push(call);
    },
  });
  candidates.sort((a, b) => a.node.end - a.node.start - (b.node.end - b.node.start));
  const sizeOf = images === false ? undefined : (src) => imageDimensions(src, images, (message) => warnings.push(message));
  for (const call of candidates) {
    const warn = (message) => warnings.push(`${location(filename, call.node)}: ${message}`);
    const { wire, dynamic, children } = emitElement(call, (node) => s.slice(node.start, node.end), warn, sizeOf);
    let p = "null";
    if (Object.keys(wire).length > 0) {
      const json = JSON.stringify(wire);
      let id = wires.get(json);
      if (id === undefined) {
        id = `__smear_p${wires.size}`;
        wires.set(json, id);
        hoisted.push(`const ${id} = Object.freeze(${json});`);
      }
      p = id;
    }
    const d = dynamic.length === 0 ? "null" : `{ ${dynamic.join(", ")} }`;
    s.overwrite(call.node.start, call.node.end, `__smear_el(${JSON.stringify(call.kind)}, ${p}, ${d}, [${children.join(", ")}])`);
  }
  const hot = hmr && applyHmr(s, ast, factories, filename, runtime);
  if (candidates.length === 0) {
    if (!hot) return { code, map: null, elements: 0, warnings };
    return { code: s.toString(), map: sourceMap ? s.generateMap({ source: filename, includeContent: true, hires: true }) : null, elements: 0, hot, warnings };
  }
  let lastImportEnd = 0;
  for (const node of ast.body) if (node.type === "ImportDeclaration") lastImportEnd = node.end;
  const header = [`import { elementCompiled as __smear_el } from ${JSON.stringify(runtime.core)};`, ...hoisted].join("\n");
  if (lastImportEnd > 0) s.appendLeft(lastImportEnd, `\n${header}`);
  else s.prepend(`${header}\n`);
  return {
    code: s.toString(),
    map: sourceMap ? s.generateMap({ source: filename, includeContent: true, hires: true }) : null,
    elements: candidates.length,
    hot,
    warnings,
  };
}

// Builds a bundler plugin object. It applies compile() to files that match the include and exclude patterns, skipping node_modules by default.
export function smear({ runtime = DEFAULT_RUNTIME, include = /\.m?jsx?$/, exclude = /node_modules/, images = {}, hmr } = {}) {
  let serving = false;
  return {
    name: "smear",
    configResolved(config) {
      serving = config.command === "serve";
    },
    transform(code, id, options) {
      const file = id.split("?")[0];
      if (!include.test(file) || exclude.test(file)) return null;
      if (!code.includes(runtime.core) && !code.includes(runtime.jsx)) return null;
      const result = compile(code, { filename: file, runtime, images, hmr: (hmr ?? serving) && !options?.ssr });
      for (const warning of result.warnings) this?.warn?.(warning);
      if (result.elements === 0 && !result.hot) return null;
      return { code: result.code, map: result.map };
    },
  };
}

export { analyze, plan, renderHints } from "./graph.js";
export { DEFAULT_RUNTIME } from "./parse.js";
export { precompress } from "./precompress.js";
export { imageSize } from "./images.js";
