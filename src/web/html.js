// A small HTML parser for the web runner. It turns a source string into a tree of elements and text, decodes entities, and provides escaping for output. It handles void elements and keeps the content of raw text elements such as script and style as text.

// The list of void elements that never have children.
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title"]);
const KEEP = new Set(["pre", "textarea"]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", hellip: "…", mdash: "—", ndash: "–" };

// Decodes HTML character references such as named entities and numeric codes.
export function decode(text) {
  if (text.indexOf("&") === -1) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[name.toLowerCase()] ?? match;
  });
}

// Reads the attributes of a start tag into a map of names and values.
export function parseAttributes(source) {
  const attrs = {};
  const re = /([^\s=\/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(source)) !== null) attrs[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return attrs;
}

// Parses a whole document into a tree of nodes. Unknown or unclosed tags are handled leniently.
export function parseHtml(source) {
  const root = { tag: "#root", attrs: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const pushText = (raw, verbatim) => {
    if (raw === "") return;
    const text = decode(raw);
    if (verbatim) top().children.push(text);
    else if (text.trim() !== "") top().children.push(text.replace(/\s+/g, " "));
  };
  const open = /^<([a-zA-Z][^\s\/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/;
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf("<", i);
    if (lt === -1) {
      pushText(source.slice(i), stack.some((n) => KEEP.has(n.tag)));
      break;
    }
    if (lt > i) pushText(source.slice(i, lt), stack.some((n) => KEEP.has(n.tag)));
    i = lt;
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source[i + 1] === "!" || source[i + 1] === "?") {
      const end = source.indexOf(">", i);
      i = end === -1 ? source.length : end + 1;
      continue;
    }
    if (source[i + 1] === "/") {
      const end = source.indexOf(">", i);
      const name = source.slice(i + 2, end === -1 ? source.length : end).trim().toLowerCase();
      i = end === -1 ? source.length : end + 1;
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const m = open.exec(source.slice(i));
    if (m === null) {
      pushText("<", true);
      i++;
      continue;
    }
    const tag = m[1].toLowerCase();
    let attrSource = m[2];
    const selfClose = attrSource.endsWith("/");
    if (selfClose) attrSource = attrSource.slice(0, -1);
    const node = { tag, attrs: parseAttributes(attrSource), children: [] };
    top().children.push(node);
    i += m[0].length;
    if (VOID.has(tag) || selfClose) continue;
    if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, "i").exec(source.slice(i));
      const body = close === null ? source.slice(i) : source.slice(i, i + close.index);
      if (body !== "") node.children.push(tag === "script" || tag === "style" ? body : decode(body));
      i = close === null ? source.length : i + close.index + close[0].length;
      continue;
    }
    stack.push(node);
  }
  return root;
}

// Escape text and attribute values for safe output.
export function escapeText(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeAttr(text) {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

export { VOID };
