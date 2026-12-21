// Builds a module graph of the project and works out which files a page needs at load time. The compiler uses it to decide which modules are loaded up front, which are lazy, and which resources should get preload hints in the HTML. It is used by the build step through the compiler entry point.

import { ancestor } from "./walk.js";
import { DEFAULT_RUNTIME, parseModule } from "./parse.js";

const P0 = 0;
const P2 = 2;
const P3 = 3;

const SKIP_URL = /^(?:#|data:|javascript:|vbscript:|mailto:|tel:|about:)/i;

function dirname(path) {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

function normalize(path) {
  const out = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return (path.startsWith("/") ? "/" : "") + out.join("/");
}

function resolveModule(from, specifier, files) {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) return { id: specifier, external: true };
  const base = specifier.startsWith("/") ? specifier : `${dirname(from)}/${specifier}`;
  const path = normalize(base);
  for (const candidate of [path, `${path}.js`, `${path}/index.js`]) {
    if (files.has(candidate)) return { id: candidate, external: false };
  }
  return { id: path, external: true };
}

function literalValue(node) {
  if (node === undefined || node === null) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}

function tagNames(ast, runtime) {
  const names = { view: new Set(), lazy: new Set() };
  for (const node of ast.body) {
    if (node.type !== "ImportDeclaration") continue;
    const source = node.source.value;
    for (const specifier of node.specifiers) {
      if (specifier.type !== "ImportSpecifier") continue;
      const imported = specifier.imported.name ?? specifier.imported.value;
      if (source === runtime.core && (imported === "h" || imported === "image" || imported === "icon")) names.view.add(specifier.local.name);
      if (source === runtime.lazy && imported === "lazy") names.lazy.add(specifier.local.name);
    }
  }
  return names;
}
function analyzeModule(id, code, files, runtime) {
  const ast = parseModule(code);
  const names = tagNames(ast, runtime);
  const info = { id, imports: [], dynamic: [], lazy: [], assets: new Set(), endpoints: new Set(), elements: 0, styles: 0 };

  for (const node of ast.body) {
    if ((node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") && node.source) {
      const target = resolveModule(id, node.source.value, files);
      if (!target.external) info.imports.push(target.id);
    }
  }

  ancestor(ast, {
    ImportExpression(node, _, ancestors) {
      const specifier = literalValue(node.source);
      if (specifier === null) return;
      const target = resolveModule(id, specifier, files);
      if (target.external) return;
      const parentCall = ancestors
        .slice(0, -1)
        .reverse()
        .find((a) => a.type === "CallExpression");
      const inLoadProperty = ancestors.some(
        (a) => a.type === "Property" && !a.computed && (a.key.name === "load" || a.key.value === "load"),
      );
      const isLazy =
        inLoadProperty ||
        (parentCall !== undefined && parentCall.callee.type === "Identifier" && names.lazy.has(parentCall.callee.name));
      (isLazy ? info.lazy : info.dynamic).push(target.id);
    },
    CallExpression(node) {
      const callee = node.callee;
      if (callee.type === "Identifier" && names.view.has(callee.name)) {
        const [first, second] = node.arguments;
        const kind = literalValue(first);
        const props = first?.type === "ObjectExpression" ? first : kind === "image" || kind === "icon" ? second : undefined;
        if (props?.type === "ObjectExpression") {
          for (const property of props.properties) {
            if (property.type !== "Property" || property.computed || (property.key.name ?? property.key.value) !== "src") continue;
            const src = literalValue(property.value);
            if (src !== null && !SKIP_URL.test(src)) info.assets.add(src);
          }
        }
      }
      const isFetch = callee.type === "Identifier" && callee.name === "fetch";
      const isClient =
        callee.type === "MemberExpression" &&
        !callee.computed &&
        (callee.property.name === "request" || callee.property.name === "json");
      if (!isFetch && !isClient) return;
      const url = literalValue(node.arguments[0]);
      if (url !== null) info.endpoints.add(url);
    },
  });

  return {
    ...info,
    assets: [...info.assets],
    endpoints: [...info.endpoints],
  };
}

// Reads a set of source files, resolves their imports and records which modules use the Smear runtime and which use lazy loading. It returns the graph that the other functions in this file work from.
export function analyze(files, { runtime = {} } = {}) {
  const map = files instanceof Map ? files : new Map(Object.entries(files));
  const fullRuntime = { ...DEFAULT_RUNTIME, ...runtime };
  const modules = {};
  const edges = [];
  for (const [id, code] of map) {
    const info = analyzeModule(id, code, map, fullRuntime);
    modules[id] = info;
    for (const to of info.imports) edges.push({ from: id, to, type: "import" });
    for (const to of info.dynamic) edges.push({ from: id, to, type: "dynamic" });
    for (const to of info.lazy) edges.push({ from: id, to, type: "lazy" });
    for (const to of info.assets) edges.push({ from: id, to, type: "asset" });
    for (const to of info.endpoints) edges.push({ from: id, to, type: "data" });
  }
  return { modules, edges };
}

function staticClosure(graph, start, exclude = new Set()) {
  const seen = new Set();
  const order = [];
  const stack = [start];
  while (stack.length > 0) {
    const id = stack.shift();
    if (seen.has(id) || exclude.has(id) || graph.modules[id] === undefined) continue;
    seen.add(id);
    order.push(id);
    for (const next of graph.modules[id].imports) stack.push(next);
  }
  return order;
}

function resourcesOf(graph, modules, priority) {
  const out = [];
  for (const id of modules) out.push({ url: id, type: "module", priority });
  for (const id of modules) {
    for (const url of graph.modules[id].assets) out.push({ url, type: "asset", priority: priority + 1 });
    for (const url of graph.modules[id].endpoints) out.push({ url, type: "data", priority: priority + 1 });
  }
  return out;
}

// Starts from the entry module and computes the static set of modules that must load with the page, plus the priority of each resource.
export function plan(graph, entry) {
  if (graph.modules[entry] === undefined) throw new Error(`Smear: entry ${entry} is not in the graph`);
  const critical = staticClosure(graph, entry);
  const loaded = new Set(critical);
  const initial = resourcesOf(graph, critical, P0);
  const deferred = [];
  const queue = critical.map((id) => ({ id, depth: 0 }));
  const visited = new Set();
  while (queue.length > 0) {
    const { id, depth } = queue.shift();
    const info = graph.modules[id];
    const targets = [...info.lazy.map((to) => ({ to, kind: "lazy" })), ...info.dynamic.map((to) => ({ to, kind: "dynamic" }))];
    for (const { to, kind } of targets) {
      if (visited.has(to) || loaded.has(to)) continue;
      visited.add(to);
      const modules = staticClosure(graph, to, loaded);
      if (modules.length === 0) continue;
      const priority = Math.min(P3, (kind === "lazy" ? P2 : P3) + depth);
      deferred.push({ entry: to, via: id, kind, priority, resources: resourcesOf(graph, modules, priority) });
      for (const m of modules) queue.push({ id: m, depth: depth + 1 });
    }
  }
  return { entry, initial, deferred };
}

function escapeAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Turns the plan into HTML link tags (preload and prefetch hints). The base option sets the URL prefix for the emitted paths.
export function renderHints(result, { base = "/" } = {}) {
  const prefix = base.endsWith("/") ? base.slice(0, -1) : base;
  return result.initial
    .filter((r) => r.type === "module" && r.url !== result.entry)
    .map((r) => {
      const href = r.url.startsWith("/") ? `${prefix}${r.url}` : `${prefix}/${r.url}`;
      return `<link rel="modulepreload" href="${escapeAttr(href)}">`;
    })
    .join("\n");
}
