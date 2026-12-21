import { describe, expect, it } from "./harness.js";
import { column, createRoot, each, effect, mount, store, text, unwrap } from "../src/index.js";

const runs = (fn) => {
  let count = 0;
  createRoot(() => effect(() => (fn(), count++)));
  return () => count;
};

describe("store", () => {
  it("updates only effects that read the changed field", () => {
    const state = store({ user: { name: "a", age: 1 }, other: 0 });
    const name = runs(() => state.user.name);
    const age = runs(() => state.user.age);
    state.user.name = "b";
    expect(name()).toBe(2);
    expect(age()).toBe(1);
    state.user.name = "b";
    expect(name()).toBe(2);
    state.user = { name: "c", age: 1 };
    expect(name()).toBe(3);
    expect(age()).toBe(2);
  });

  it("tracks added and deleted keys", () => {
    const state = store({});
    let keys;
    runs(() => (keys = Object.keys(state)));
    let has;
    runs(() => (has = "x" in state));
    state.x = 1;
    expect(keys).toEqual(["x"]);
    expect(has).toBe(true);
    delete state.x;
    expect(keys).toEqual([]);
    expect(has).toBe(false);
  });

  it("batches array mutators and notifies length and indices", () => {
    const list = store([1, 2, 3]);
    const length = runs(() => list.length);
    let last;
    runs(() => (last = list[2]));
    list.push(4, 5);
    expect(length()).toBe(2);
    list.length = 1;
    expect(last).toBe(undefined);
    list.splice(0, 1, 9);
    expect(unwrap(list)).toEqual([9]);
  });

  it("keeps proxy identity and finds raw or proxied items", () => {
    const item = { id: 1 };
    const state = store({ items: [item] });
    expect(state.items[0]).toBe(state.items[0]);
    expect(state.items.includes(state.items[0])).toBe(true);
    expect(state.items.indexOf(item)).toBe(0);
    state.items[0] = state.items[0];
    expect(unwrap(state.items)[0]).toBe(item);
  });

  it("drives each() when the array changes in place", () => {
    const state = store({ todos: [{ id: 1, text: "a" }] });
    const view = mount(() => column({}, each(() => state.todos, (t) => t.id, (t) => text(() => t().text))), { record: true });
    const texts = () => view.host.snapshot().children[0].children.map((n) => n.props.content);
    const first = view.host.snapshot().children[0].children[0].id;
    state.todos.push({ id: 2, text: "b" });
    expect(texts()).toEqual(["a", "b"]);
    state.todos[0].text = "A";
    expect(view.host.snapshot().children[0].children[0].id).toBe(first);
    expect(texts()).toEqual(["A", "b"]);
    state.todos[1] = { id: 3, text: "c" };
    expect(texts()).toEqual(["A", "c"]);
    state.todos.reverse();
    expect(texts()).toEqual(["c", "A"]);
    view.dispose();
  });

  it("leaves non-plain objects alone and blocks __proto__", () => {
    const date = new Date(0);
    const state = store({ date, map: new Map() });
    expect(state.date).toBe(date);
    expect(state.map instanceof Map).toBe(true);
    expect(() => {
      state.__proto__ = { polluted: true };
    }).toThrow(/__proto__/);
    expect({}.polluted).toBe(undefined);
    expect(() => store(5)).toThrow();
  });
});

describe("store internals", () => {
  it("keeps its bookkeeping invisible and works with frozen objects", () => {
    const raw = { a: 1, nested: Object.freeze({ b: 2 }) };
    const state = store(raw);
    let seen;
    createRoot(() => effect(() => (seen = state.a + state.nested.b)));
    expect(seen).toBe(3);
    expect(Object.keys(raw)).toEqual(["a", "nested"]);
    expect(JSON.stringify(raw)).toBe('{"a":1,"nested":{"b":2}}');
    expect(Object.keys(state)).toEqual(["a", "nested"]);
    expect(state.nested).toBe(state.nested);
    state.a = 5;
    expect(seen).toBe(7);
  });
});
