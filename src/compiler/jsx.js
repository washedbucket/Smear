// Handles the element calls inside a module. It reads the JSX or factory call, separates static values from dynamic ones, and writes the call in a form the runtime can create directly. Static parts are emitted once and dynamic parts keep their bindings.

import { EVENTS, normalize } from "../ui/props.js";
import { isKnownProp } from "../ui/elements.js";
import { onWarn } from "../ui/dev.js";

const NEVER_STATIC = new Set(["children", "ref", "use", "style", "group", "outro", "on"]);
const CHILD_FIRST = new Set(["Literal", "TemplateLiteral", "ArrayExpression", "ArrowFunctionExpression", "FunctionExpression"]);

// Reads a constant value from a syntax node, such as a string, number or simple object, so it can be emitted as a literal.
export function literal(node) {
  if (node.type === "Literal") {
    if (node.regex !== undefined || typeof node.value === "bigint") return { ok: false };
    return { ok: true, value: node.value };
  }
  if (node.type === "UnaryExpression" && node.operator === "-" && node.argument.type === "Literal" && typeof node.argument.value === "number") {
    return { ok: true, value: -node.argument.value };
  }
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return { ok: true, value: node.quasis[0].value.cooked };
  if (node.type === "ArrayExpression") {
    const value = [];
    for (const element of node.elements) {
      if (element === null || element.type === "SpreadElement") return { ok: false };
      const inner = literal(element);
      if (!inner.ok) return { ok: false };
      value.push(inner.value);
    }
    return { ok: true, value };
  }
  if (node.type === "ObjectExpression") {
    const value = {};
    for (const property of node.properties) {
      if (property.type !== "Property" || property.kind !== "init" || property.method || property.computed) return { ok: false };
      const key = property.key.type === "Identifier" ? property.key.name : property.key.value;
      const inner = literal(property.value);
      if (!inner.ok) return { ok: false };
      value[key] = inner.value;
    }
    return { ok: true, value };
  }
  return { ok: false };
}

// Checks whether a syntax node is a call to one of the known element factories and returns the parsed tag, props and children.
export function readCall(node, factories, kinds) {
  if (node.type !== "CallExpression" || node.callee.type !== "Identifier") return null;
  const form = factories.get(node.callee.name);
  if (form === undefined) return null;
  const args = node.arguments;
  if (args.some((a, i) => a.type === "SpreadElement" && i < 2 && form !== "factory")) return null;
  let kind;
  let propsNode = null;
  let children;
  if (form === "factory") {
    kind = factories.kinds.get(node.callee.name);
    const first = args[0];
    if (first === undefined) children = [];
    else if (first.type === "ObjectExpression") {
      propsNode = first;
      children = args.slice(1);
    } else if (CHILD_FIRST.has(first.type) || (first.type === "CallExpression" && first.callee.type === "Identifier" && factories.has(first.callee.name))) {
      children = args;
    } else return null;
  } else {
    const type = args[0];
    if (type === undefined || type.type !== "Literal" || typeof type.value !== "string" || !kinds.has(type.value)) return null;
    kind = type.value;
    const second = args[1];
    if (second !== undefined && second.type === "ObjectExpression") propsNode = second;
    else if (second !== undefined && !(second.type === "Literal" && second.value === null)) return null;
    children = form === "h" ? args.slice(2) : [];
  }
  const props = [];
  if (propsNode !== null) {
    for (const property of propsNode.properties) {
      if (property.type !== "Property" || property.kind !== "init" || property.method || property.computed) return null;
      const key = property.key.type === "Identifier" ? property.key.name : String(property.key.value);
      if (key === "children") {
        const value = property.value;
        children = value.type === "ArrayExpression" ? value.elements.filter(Boolean) : [value];
      } else props.push({ key, value: property.value, shorthand: property.shorthand });
    }
  }
  return { node, kind, props, children };
}

function build(key, value, warn) {
  const messages = [];
  onWarn((message) => messages.push(message));
  let out;
  try {
    out = normalize(key, value);
  } finally {
    onWarn(null);
  }
  if (messages.length > 0) {
    for (const message of messages) warn(message);
    return { ok: false };
  }
  return { ok: out !== undefined, value: out };
}

function classify(entries, wire, dynamic, slice, warn, kind) {
  for (const { key, value, shorthand } of entries) {
    if (key === "style" && value.type === "ObjectExpression" && value.properties.every((p) => p.type === "Property" && p.kind === "init" && !p.method && !p.computed)) {
      const inner = value.properties.map((p) => ({ key: p.key.type === "Identifier" ? p.key.name : String(p.key.value), value: p.value, shorthand: p.shorthand }));
      classify(inner, wire, dynamic, slice, warn, kind);
      continue;
    }
    if (!isKnownProp(key)) warn(`unknown prop "${key}" on <${kind}>`);
    const evaluated = literal(value);
    if (evaluated.ok && !NEVER_STATIC.has(key) && !(key in EVENTS) && key !== "fill" && isKnownProp(key) && !(key === "size" && Array.isArray(evaluated.value))) {
      const built = build(key, evaluated.value, warn);
      if (built.ok) {
        wire[key] = built.value;
        continue;
      }
    }
    if (key === "size" && evaluated.ok && Array.isArray(evaluated.value)) {
      const w = build("width", evaluated.value[0], warn);
      const h = build("height", evaluated.value[1], warn);
      if (w.ok && h.ok) {
        wire.width = w.value;
        wire.height = h.value;
        continue;
      }
    }
    if (key === "fill" && evaluated.ok && typeof evaluated.value === "boolean") {
      if (evaluated.value) {
        wire.width = { fr: 1 };
        wire.height = { fr: 1 };
      }
      continue;
    }
    dynamic.push(`${JSON.stringify(key)}: ${shorthand ? key : slice(value)}`);
  }
}

// Writes the optimised code for one element. It fills in image sizes when they are known and warns about patterns it cannot optimise.
export function emitElement(call, slice, warn, imageSize) {
  const wire = {};
  const dynamic = [];
  classify(call.props, wire, dynamic, slice, warn, call.kind);
  let children = call.children;
  if (call.kind === "text" && children.length > 0 && wire.content === undefined) {
    const parts = children.map((c) => (c.type === "SpreadElement" ? { ok: false } : literal(c)));
    if (parts.every((p) => p.ok && (typeof p.value === "string" || typeof p.value === "number"))) {
      wire.content = parts.map((p) => String(p.value)).join("");
      children = [];
    }
  }
  if (call.kind === "image" && imageSize !== undefined && wire.width === undefined && wire.height === undefined && typeof call.props.find((p) => p.key === "src")?.value?.value === "string") {
    const size = imageSize(call.props.find((p) => p.key === "src").value.value);
    if (size !== null) {
      wire.width = size.width;
      wire.height = size.height;
    }
  }
  return { wire, dynamic, children: children.map((c) => (c.type === "SpreadElement" ? `...${slice(c.argument)}` : slice(c))) };
}
