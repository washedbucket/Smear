// A small query language for picking data out of a parsed JSON value. It supports field paths, filter conditions and projections, and it blocks property names that could change object prototypes.

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

function field(name) {
  if (typeof name !== "string" || FORBIDDEN.has(name)) throw new TypeError(`Smear: invalid field name ${String(name)}`);
  return name;
}

function read(row, path) {
  let value = row;
  for (const key of path) {
    if (value === null || typeof value !== "object" || !hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

// Internal helpers that turn a path string or a condition into a checker function once, so repeated use is cheap.
function compilePath(name) {
  return field(name).split(".").map(field);
}

function compileCondition(name, expected) {
  const path = compilePath(name);
  if (expected === null || typeof expected !== "object" || Array.isArray(expected)) {
    return (row) => Object.is(read(row, path), expected);
  }
  const checks = [];
  for (const [op, value] of Object.entries(expected)) {
    switch (op) {
      case "eq":
        checks.push((v) => Object.is(v, value));
        break;
      case "ne":
        checks.push((v) => !Object.is(v, value));
        break;
      case "gt":
        checks.push((v) => v > value);
        break;
      case "gte":
        checks.push((v) => v >= value);
        break;
      case "lt":
        checks.push((v) => v < value);
        break;
      case "lte":
        checks.push((v) => v <= value);
        break;
      case "in": {
        const set = new Set(value);
        checks.push((v) => set.has(v));
        break;
      }
      case "contains": {
        const needle = String(value).toLowerCase();
        checks.push((v) => (Array.isArray(v) ? v.includes(value) : String(v ?? "").toLowerCase().includes(needle)));
        break;
      }
      default:
        throw new TypeError(`Smear: unknown query operator ${op}`);
    }
  }
  return (row) => {
    const v = read(row, path);
    for (let i = 0; i < checks.length; i++) if (!checks[i](v)) return false;
    return true;
  };
}

// Runs a query against data and returns the selected result. An empty query returns the data unchanged.
export function applyQuery(data, query = {}) {
  let rows = query.from === undefined ? data : read(data, compilePath(query.from));
  if (!Array.isArray(rows)) throw new TypeError("Smear: query source is not an array");
  if (query.where !== undefined) {
    const conditions = Object.entries(query.where).map(([name, expected]) => compileCondition(name, expected));
    rows = rows.filter((row) => conditions.every((test) => test(row)));
  }
  const total = rows.length;
  if (query.sort !== undefined) {
    const sorts = (Array.isArray(query.sort) ? query.sort : [query.sort]).map((s) =>
      typeof s === "string" ? { path: compilePath(s), dir: 1 } : { path: compilePath(s.by), dir: s.desc ? -1 : 1 },
    );
    rows = rows.slice().sort((a, b) => {
      for (const { path, dir } of sorts) {
        const x = read(a, path);
        const y = read(b, path);
        if (x < y) return -dir;
        if (x > y) return dir;
      }
      return 0;
    });
  }
  const offset = Math.max(0, query.offset ?? 0);
  if (offset > 0 || query.limit !== undefined) rows = rows.slice(offset, query.limit === undefined ? undefined : offset + query.limit);
  if (query.select !== undefined) {
    const paths = query.select.map((name) => [name, compilePath(name)]);
    rows = rows.map((row) => {
      const out = {};
      for (const [name, path] of paths) out[name] = read(row, path);
      return out;
    });
  }
  return { items: rows, total };
}
