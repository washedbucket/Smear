import { describe, expect, it, vi } from "./harness.js";
import {
  awaitBlock,
  bind,
  button,
  checkbox,
  column,
  createContext,
  createRoot,
  div,
  dump,
  each,
  errorBoundary,
  h,
  manualClock,
  match,
  mergeProps,
  mount,
  onDestroy,
  onMount,
  onWarn,
  portal,
  provide,
  renderSnapshot,
  row,
  setClock,
  signal,
  slot,
  splitProps,
  suspense,
  text,
  tick,
  transition,
  useContext,
  watch,
  when,
  resource,
  connectNrl,
} from "../src/index.js";

const start = (app, options) => mount(app, { record: true, ...options });
const kinds = (host) => [...host.nodes.values()].filter((n) => n.kind !== "root");
const find = (host, kind) => kinds(host).find((n) => n.kind === kind);
const contents = (host) => {
  const out = [];
  const walk = (n) => {
    if (n.kind === "text") out.push(n.props.content);
    n.children.forEach(walk);
  };
  walk(host.snapshot());
  return out;
};
const sets = (view, from) => view.host.ops.slice(from);

describe("elements", () => {
  it("maps props onto Nrl wire values", () => {
    const view = start(() => column({ padding: [8, 12], gap: 4, background: "#ff0000", size: [10, 20], width: "50%", radius: 6, border: [1, "#000"] }));
    const node = find(view.host, "div");
    expect(node.props).toMatchObject({ direction: "column", padding: [8, 12, 8, 12], gap: 4, background: 0xff0000ff, width: { fr: 0.5 }, radius: 6, border: [1, 0x000000ff] });
    expect(node.props.height).toBe(20);
    view.dispose();
  });

  it("builds trees with h(), factories and components", () => {
    const Card = (props) => column({ gap: 2 }, text(props.title), props.children);
    const view = start(() => h(Card, { title: "T" }, text("body")));
    expect(contents(view.host)).toEqual(["T", "body"]);
    view.dispose();
  });

  it("patches only the node whose signal changed", () => {
    const n = signal(1);
    const view = start(() => column({}, text("a"), text(() => `n=${n()}`), div({ opacity: () => (n() > 1 ? 0.5 : 1) })));
    const from = view.host.ops.length;
    n.set(2);
    const ops = sets(view, from);
    expect(ops).toHaveLength(2);
    expect(ops.map((o) => o[0])).toEqual(["s", "s"]);
    expect(ops.some((o) => o[2] === "content" && o[3] === "n=2")).toBe(true);
    expect(ops.some((o) => o[2] === "opacity" && o[3] === 0.5)).toBe(true);
    view.dispose();
  });

  it("warns about unknown props and html leftovers once", () => {
    const warn = vi.fn();
    onWarn(warn);
    const view = start(() => div({ class: "x", bogus: 1 }));
    start(() => div({ class: "x", bogus: 2 })).dispose();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/unknown prop "bogus"/);
    onWarn(null);
    view.dispose();
  });

  it("runs events inside a batch", () => {
    const log = [];
    const a = signal(0);
    const view = start(() => column({}, button({ onClick: () => (a.set(1), a.set(2)) }, "go"), text(() => (log.push(a()), "x"))));
    const before = log.length;
    view.host.dispatch(find(view.host, "button").id, "click");
    expect(log.slice(before)).toEqual([2]);
    view.dispose();
  });

  it("binds widgets both ways", () => {
    const name = signal("a");
    const on = signal(false);
    const choice = signal("x");
    const view = start(() =>
      column(
        {},
        h("input", { "bind:value": name }),
        checkbox({ checked: bind(on), caption: "c" }),
        h("radio", { group: bind(choice), value: "y", caption: "y" }),
      ),
    );
    const input = find(view.host, "input");
    expect(input.props.value).toBe("a");
    view.host.dispatch(input.id, "change", "b");
    expect(name()).toBe("b");
    expect(input.props.value).toBe("b");
    name.set("c");
    expect(input.props.value).toBe("c");
    const box = find(view.host, "checkbox");
    view.host.dispatch(box.id, "toggle", true);
    expect(on()).toBe(true);
    const radio = find(view.host, "radio");
    expect(radio.props.selected).toBe(false);
    view.host.dispatch(radio.id, "select");
    expect(choice()).toBe("y");
    expect(radio.props.selected).toBe(true);
    view.dispose();
  });

  it("runs actions, updates them and cleans up", () => {
    const log = [];
    const param = signal(1);
    const action = (node, value) => {
      log.push(`init ${value}`);
      return { update: (v) => log.push(`update ${v}`), destroy: () => log.push("destroy") };
    };
    const view = start(() => div({ use: [action, param] }));
    param.set(2);
    view.dispose();
    expect(log).toEqual(["init 1", "update 2", "destroy"]);
  });

  it("hands the node to ref", () => {
    const ref = signal(null);
    const view = start(() => div({ ref }));
    expect(ref()).toBe(find(view.host, "div"));
    view.dispose();
  });
});

describe("control flow", () => {
  it("when switches branches and disposes the old one", () => {
    const show = signal(true);
    const cleanups = [];
    const view = start(() => column({}, when(show, () => (onDestroy(() => cleanups.push("a")), text("A")), () => text("B"))));
    expect(contents(view.host)).toEqual(["A"]);
    show.set(false);
    expect(contents(view.host)).toEqual(["B"]);
    expect(cleanups).toEqual(["a"]);
    view.dispose();
  });

  it("match picks one case and only rerenders when it changes", () => {
    const tab = signal("a");
    const renders = [];
    const view = start(() => column({}, match(tab, { a: () => (renders.push("a"), text("A")), b: () => (renders.push("b"), text("B")) }, () => text("none"))));
    tab.set("b");
    tab.set("zzz");
    expect(contents(view.host)).toEqual(["none"]);
    expect(renders).toEqual(["a", "b"]);
    view.dispose();
  });

  it("each reuses nodes by key and reorders without recreating", () => {
    const items = signal([{ id: 1, t: "a" }, { id: 2, t: "b" }, { id: 3, t: "c" }]);
    const view = start(() => column({}, each(items, (i) => i.id, (item, index) => text(() => `${index()}${item().t}`), () => text("empty"))));
    const created = () => view.host.ops.filter((o) => o[0] === "c").length;
    const before = created();
    items.set([{ id: 3, t: "c" }, { id: 1, t: "a" }, { id: 2, t: "B" }]);
    expect(created()).toBe(before);
    expect(contents(view.host)).toEqual(["0c", "1a", "2B"]);
    items.set([]);
    expect(contents(view.host)).toEqual(["empty"]);
    view.dispose();
  });

  it("each warns about duplicate keys", () => {
    const warn = vi.fn();
    onWarn(warn);
    const view = start(() => column({}, each([{ id: 1 }, { id: 1 }], (i) => i.id, () => text("x"))));
    expect(warn).toHaveBeenCalled();
    onWarn(null);
    view.dispose();
  });

  it("awaitBlock shows pending, value and error", async () => {
    let resolve;
    const p = new Promise((r) => (resolve = r));
    const view = start(() => column({}, awaitBlock(p, { pending: () => text("wait"), then: (v) => text(`got ${v}`) })));
    expect(contents(view.host)).toEqual(["wait"]);
    resolve(7);
    await tick();
    await tick();
    expect(contents(view.host)).toEqual(["got 7"]);
    view.dispose();
  });

  it("errorBoundary shows the fallback and can retry", () => {
    let fail = true;
    const view = start(() =>
      column({}, errorBoundary(() => {
        if (fail) throw new Error("boom");
        return text("ok");
      }, (error, retry) => button({ onClick: retry }, error.message))),
    );
    expect(contents(view.host)).toEqual(["boom"]);
    fail = false;
    view.host.dispatch(find(view.host, "button").id, "click");
    expect(contents(view.host)).toEqual(["ok"]);
    view.dispose();
  });

  it("errorBoundary catches errors from later effects", () => {
    const n = signal(0);
    const view = start(() =>
      column({}, errorBoundary(() => text(() => {
        if (n() > 0) throw new Error("late");
        return "fine";
      }), (e) => text(e.message))),
    );
    n.set(1);
    expect(contents(view.host)).toEqual(["late"]);
    view.dispose();
  });

  it("suspense shows the fallback while a resource loads", async () => {
    let resolve;
    const view = start(() =>
      column({}, suspense(() => {
        const data = resource(() => new Promise((r) => (resolve = r)));
        return text(() => `v=${data()}`);
      }, () => text("loading"))),
    );
    expect(contents(view.host)).toContain("loading");
    resolve(3);
    await tick();
    await tick();
    expect(contents(view.host)).not.toContain("loading");
    expect(contents(view.host)).toContain("v=3");
    view.dispose();
  });

  it("portal paints on its own layer and transition sets animation props", () => {
    const view = start(() => column({}, portal(() => text("menu")), transition(() => div({}))));
    const layer = kinds(view.host).find((n) => n.props.layer === true);
    expect(layer).toBeDefined();
    const animated = kinds(view.host).find((n) => n.props.appear === true);
    expect(animated.props.transition.duration).toBe(0.2);
    view.dispose();
  });

  it("transition keeps a leaving node until its outro ends", () => {
    const clock = manualClock();
    setClock(clock);
    const show = signal(true);
    const view = start(() => column({}, when(show, () => transition(() => div({ width: 5 })))));
    expect(kinds(view.host).filter((n) => n.kind === "div")).toHaveLength(2);
    show.set(false);
    const leaving = kinds(view.host).find((n) => n.props.width === 5);
    expect(leaving.props.opacity).toBe(0);
    clock.advance(0.3);
    expect(kinds(view.host).find((n) => n.props.width === 5)).toBeUndefined();
    setClock(null);
    view.dispose();
  });
});

describe("components, context and lifecycle", () => {
  it("passes children and snippets as slots", () => {
    const Panel = (props) => column({}, slot(props.header, "H"), slot(props.children));
    const view = start(() => h(Panel, { header: (t) => text(t) }, text("kid")));
    expect(contents(view.host)).toEqual(["H", "kid"]);
    view.dispose();
  });

  it("merges and splits props lazily", () => {
    const n = signal(1);
    const merged = mergeProps({ a: 1, b: 2 }, { get b() { return n(); } });
    expect(merged.b).toBe(1);
    n.set(5);
    expect(merged.b).toBe(5);
    const [picked, rest] = splitProps({ a: 1, b: 2, c: 3 }, ["a"]);
    expect(picked.a).toBe(1);
    expect(Object.keys(rest)).toEqual(["b", "c"]);
  });

  it("provides context to nested components", () => {
    const Theme = createContext("light");
    const Leaf = () => text(useContext(Theme));
    const view = start(() => provide(Theme, "dark", () => column({}, h(Leaf, {}))));
    expect(contents(view.host)).toEqual(["dark"]);
    view.dispose();
  });

  it("runs onMount after the tree exists and cleans up on dispose", async () => {
    const log = [];
    const Comp = () => {
      onMount(() => {
        log.push("mount");
        return () => log.push("unmount");
      });
      return text("x");
    };
    const view = start(() => h(Comp, {}));
    expect(log).toEqual(["mount"]);
    view.dispose();
    expect(log).toEqual(["mount", "unmount"]);
  });

  it("watch re-runs with cleanup", () => {
    const n = signal(0);
    const log = [];
    createRoot((dispose) => {
      watch(() => {
        const v = n();
        log.push(`run ${v}`);
        return () => log.push(`clean ${v}`);
      });
      n.set(1);
      dispose();
    });
    expect(log).toEqual(["run 0", "clean 0", "run 1", "clean 1"]);
  });
});

describe("backend", () => {
  it("snapshots the tree and dumps it", () => {
    const snap = renderSnapshot(() => column({ gap: 1 }, text("hi"), button({ onClick: () => {} }, "go")));
    expect(snap.tree.children[0].kind).toBe("div");
    expect(snap.tree.children[0].children[1].events).toEqual(["click"]);
    expect(dump(snap.host)).toContain('text#');
    snap.dispose();
  });

  it("sends op batches to the Nrl bridge and routes events back", async () => {
    const batches = [];
    let emit;
    const bridge = { apply: (json) => batches.push(JSON.parse(json)), onEvent: (fn) => (emit = fn) };
    const host = connectNrl(bridge);
    const clicks = [];
    const view = mount(() => button({ onClick: () => clicks.push(1) }, "go"), { host });
    await tick();
    const ops = batches.flat();
    expect(ops.some((o) => o[0] === "c" && o[2] === "button")).toBe(true);
    emit(ops.find((o) => o[0] === "l")[1], "click");
    expect(clicks).toEqual([1]);
    view.dispose();
  });

  it("names the missing Nrl API when the bridge is incomplete", () => {
    expect(() => connectNrl({})).toThrow(/nrl_ui_apply/);
  });
});
