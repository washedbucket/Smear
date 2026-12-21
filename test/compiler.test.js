import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "./harness.js";
import { analyze, compile, plan, renderHints, smear } from "../src/compiler/index.js";
import { dump, mount } from "../src/index.js";

const source = `import { h, row, text, signal } from "smearjs";
export function View() {
  const n = signal(1);
  return h("column", { padding: [8, 12], gap: 4, background: "#ff0000", onClick: () => n.set(2) },
    row({ fill: true, gap: 2 }, text("Hello"), text(() => \`n=\${n()}\`)),
    h("button", { opacity: 0.5 }, "go"));
}`;
const output = compile(source, { filename: "app.js" });

describe("compile", () => {
  it("turns element calls into precompiled calls with normalized static props", () => {
    expect(output.elements).toBe(5);
    expect(output.code).toContain('import { elementCompiled as __smear_el } from "smearjs";');
    expect(output.code).toContain('"padding":[8,12,8,12]');
    expect(output.code).toContain('"background":4278190335');
    expect(output.code).toContain('"width":{"fr":1}');
    expect(output.code).toMatch(/const __smear_p\d+ = Object\.freeze\(/);
  });

  it("keeps events and expressions dynamic", () => {
    expect(output.code).toContain('"onClick": () => n.set(2)');
    expect(output.code).toContain("`n=${n()}`");
  });

  it("folds literal text children into content", () => {
    const result = compile(`import { text } from "smearjs";\nexport const a = text("Hello ", "world");`);
    expect(result.code).toContain('"content":"Hello world"');
    expect(result.code).not.toContain("text(");
  });

  it("shares identical static prop objects", () => {
    const result = compile(`import { div } from "smearjs";\nexport const a = [div({ gap: 4 }), div({ gap: 4 })];`);
    expect(result.code.match(/const __smear_p\d+ =/g)).toHaveLength(1);
  });

  it("flattens literal style objects", () => {
    const result = compile(`import { div } from "smearjs";\nexport const a = div({ style: { gap: 4, padding: 2 } });`);
    expect(result.code).toContain('"gap":4');
    expect(result.code).toContain('"padding":[2,2,2,2]');
  });

  it("leaves spreads, unknown elements and other libraries alone", () => {
    const code = `import { h, div } from "smearjs";\nimport { h as lit } from "lit";\nexport const a = h("div", { ...rest });\nexport const b = h("blink", {});\nexport const c = lit("div", {});\nexport const d = div(props);`;
    const result = compile(code);
    expect(result.elements).toBe(0);
    expect(result.code).toBe(code);
  });

  it("reports unknown props and bad values with the source location", () => {
    const result = compile(`import { div } from "smearjs";\nexport const a = div({ bogus: 1, background: "not-a-color" });`, { filename: "v.js" });
    expect(result.warnings.some((w) => /^v\.js:2:\d+: unknown prop "bogus" on <div>/.test(w))).toBe(true);
    expect(result.warnings.some((w) => /unknown color/.test(w))).toBe(true);
    expect(result.code).toContain('"background": "not-a-color"');
  });

  it("compiles the jsx runtime form", () => {
    const code = `import { jsx as _jsx, jsxs as _jsxs } from "smearjs/jsx-runtime";\nexport const a = _jsxs("column", { gap: 2, children: [_jsx("text", { children: "hi" }), _jsx("button", { onClick: go, children: "x" })] });`;
    const result = compile(code);
    expect(result.elements).toBe(3);
    expect(result.code).toContain('"content":"hi"');
    expect(result.code).toContain('"onClick": go');
  });

  it("produces a source map back to the original file", () => {
    expect(output.map.sources).toEqual(["app.js"]);
    expect(output.map.sourcesContent[0]).toBe(source);
  });

  it("leaves modules without Nrl elements untouched", () => {
    const code = `export const x = 1;`;
    expect(compile(code)).toEqual({ code, map: null, elements: 0, warnings: [] });
  });

  it("runs the same tree as the uncompiled source", async () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
    mkdirSync(dir, { recursive: true });
    const runtime = { core: "../../src/index.js", jsx: "../../src/jsx-runtime.js", lazy: "../../src/lazy/index.js", hmr: "../../src/hmr/index.js" };
    const code = `import { h, row, text, signal } from "../../src/index.js";\nexport const n = signal(1);\nexport const View = () => h("column", { padding: [8, 12], gap: 4 }, row({ gap: 2 }, text("Hello"), text(() => "n=" + n())), h("button", { opacity: 0.5 }, "go"));`;
    const plain = join(dir, "plain.compiled.js");
    const compiled = join(dir, "compiled.compiled.js");
    writeFileSync(plain, code);
    writeFileSync(compiled, compile(code, { filename: "x.js", runtime }).code);
    const a = await import(pathToFileURL(plain).href);
    const b = await import(pathToFileURL(compiled).href);
    const ma = mount(a.View, { record: true });
    const mb = mount(b.View, { record: true });
    const strip = (text) => text.replace(/#\d+/g, "#");
    expect(strip(dump(mb.host))).toBe(strip(dump(ma.host)));
    a.n.set(2);
    b.n.set(2);
    expect(strip(dump(mb.host))).toBe(strip(dump(ma.host)));
    ma.dispose();
    mb.dispose();
  });

  it("works as a rollup or vite plugin", () => {
    const plugin = smear();
    expect(plugin.name).toBe("smear");
    expect(plugin.transform("export const a = 1;", "/src/a.js")).toBeNull();
    const code = 'import { div } from "smearjs"; div({ gap: 1 });';
    expect(plugin.transform(code, "/node_modules/x/a.js")).toBeNull();
    const result = plugin.transform(code, "/src/a.js?v=1");
    expect(result.code).toContain("__smear_el");
    expect(result.map).not.toBeNull();
  });
});

describe("dependency graph", () => {
  const files = {
    "/src/main.js": `
      import { div, image } from "smearjs";
      import { lazy } from "smearjs/lazy";
      import { header } from "./header.js";
      const Settings = lazy(() => import("./settings.js"));
      export const app = () => div({}, image({ src: "/logo.png" }), header(), Settings());
      fetch("/api/user");
    `,
    "/src/header.js": `
      import { h } from "smearjs";
      export const header = () => h("image", { src: "/bg.webp" });
    `,
    "/src/settings.js": `
      import { div } from "smearjs";
      import { form } from "./form.js";
      export default () => div({}, form);
      client.json("/api/settings");
      const report = () => import("./report.js");
    `,
    "/src/form.js": `export const form = "f";`,
    "/src/report.js": `import { header } from "./header.js"; export default 1;`,
  };

  it("connects modules, elements, assets and data", () => {
    const graph = analyze(files);
    const main = graph.modules["/src/main.js"];
    expect(main.imports).toEqual(["/src/header.js"]);
    expect(main.lazy).toEqual(["/src/settings.js"]);
    expect(main.assets).toEqual(["/logo.png"]);
    expect(main.endpoints).toEqual(["/api/user"]);
    expect(graph.modules["/src/header.js"].assets).toEqual(["/bg.webp"]);
    expect(graph.modules["/src/settings.js"].dynamic).toEqual(["/src/report.js"]);
    expect(graph.edges).toContainEqual({ from: "/src/main.js", to: "/src/settings.js", type: "lazy" });
  });

  it("plans critical and deferred resources by priority", () => {
    const result = plan(analyze(files), "/src/main.js");
    expect(result.initial.filter((r) => r.type === "module").map((r) => r.url)).toEqual(["/src/main.js", "/src/header.js"]);
    expect(result.initial).toContainEqual({ url: "/api/user", type: "data", priority: 1 });
    const [settings, report] = result.deferred;
    expect(settings).toMatchObject({ entry: "/src/settings.js", via: "/src/main.js", kind: "lazy", priority: 2 });
    expect(settings.resources.map((r) => r.url)).toEqual(["/src/settings.js", "/src/form.js", "/api/settings"]);
    expect(report).toMatchObject({ entry: "/src/report.js", kind: "dynamic", priority: 3 });
  });

  it("renders escaped modulepreload hints for the critical path", () => {
    const hints = renderHints({ entry: "/a.js", initial: [{ url: "/a.js", type: "module" }, { url: '/b".js', type: "module" }] });
    expect(hints).toBe('<link rel="modulepreload" href="/b&quot;.js">');
  });

  it("treats router load functions as lazy pages", () => {
    const graph = analyze({
      "/app.js": `import { createRouter } from "smearjs/router";\ncreateRouter([{ path: "/a", load: () => import("./a.js") }]);\nconst later = () => import("./b.js");`,
      "/a.js": "export default 1;",
      "/b.js": "export default 2;",
    });
    expect(graph.modules["/app.js"].lazy).toEqual(["/a.js"]);
    expect(graph.modules["/app.js"].dynamic).toEqual(["/b.js"]);
  });

  it("rejects unknown entries", () => {
    expect(() => plan(analyze(files), "/nope.js")).toThrow(/not in the graph/);
  });
});

describe("hot module replacement", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const runtimeHot = { core: "../../src/index.js", hmr: "../../src/hmr/index.js", jsx: "../../src/jsx-runtime.js", lazy: "../../src/lazy/index.js" };
  const component = (label) => `import { text, column } from "../../src/index.js";
export function Greeting(props) { return text("${label} ", props.name); }
export default function Page() { return column({}, Greeting({ name: "Ahmet" })); }`;

  it("only makes modules that export nothing but components hot", () => {
    const mixed = `import { text, signal } from "../../src/index.js";\nexport const shared = signal(0);\nexport function Greeting() { return text("a"); }`;
    expect(compile(mixed, { filename: "/app/g.js", runtime: runtimeHot, hmr: true }).hot).toBe(false);
    const out = compile(component("a"), { filename: "/app/g.js", runtime: runtimeHot, hmr: true });
    expect(out.hot).toBe(true);
    expect(out.code).toContain("import.meta.hot.accept()");
    expect(compile(component("a"), { filename: "/app/g.js", runtime: runtimeHot }).hot).toBe(false);
  });

  it("detects components written with h() or the jsx runtime", () => {
    const withH = `import { h } from "../../src/index.js";\nexport function Card() { return h("div", null); }`;
    const withJsx = `import { jsx as _jsx } from "../../src/jsx-runtime.js";\nexport default function Card() { return _jsx("div", {}); }`;
    expect(compile(withH, { filename: "/app/c.js", runtime: runtimeHot, hmr: true }).hot).toBe(true);
    expect(compile(withJsx, { filename: "/app/c.js", runtime: runtimeHot, hmr: true }).hot).toBe(true);
  });

  it("swaps a mounted component when its module runs again", async () => {
    mkdirSync(join(dir, "fixtures"), { recursive: true });
    const files = ["hot-a.compiled.js", "hot-b.compiled.js"].map((f) => join(dir, "fixtures", f));
    writeFileSync(files[0], compile(component("Hello"), { filename: "/app/g.js", runtime: runtimeHot, hmr: true }).code);
    writeFileSync(files[1], compile(component("Merhaba"), { filename: "/app/g.js", runtime: runtimeHot, hmr: true }).code);
    const first = await import(pathToFileURL(files[0]).href);
    const view = mount(() => first.default(), { record: true });
    expect(dump(view.host)).toContain('content="Hello Ahmet"');
    await import(pathToFileURL(files[1]).href);
    expect(dump(view.host)).toContain('content="Merhaba Ahmet"');
    view.dispose();
  });
});
