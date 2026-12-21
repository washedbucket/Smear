// Visits every node of a syntax tree. Visitors are named after node types and run after the node's children, so
// inner nodes are seen before the nodes that contain them.

function visit(node, visitors, ancestors) {
  ancestors.push(node);
  for (const key in node) {
    if (key === "loc") continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) if (item && typeof item.type === "string") visit(item, visitors, ancestors);
    } else if (child && typeof child.type === "string" && !(key === "value" && node.shorthand)) {
      visit(child, visitors, ancestors);
    }
  }
  visitors[node.type]?.(node, undefined, ancestors);
  ancestors.pop();
}

/** Calls the visitor for each node's type. The third argument lists the node and everything that contains it. */
export function ancestor(tree, visitors) {
  visit(tree, visitors, []);
}

export const simple = ancestor;
