import { describe, expect, it, vi } from "./harness.js";
import { column, mount, signal, text, tick } from "../src/index.js";
import { lazy } from "../src/lazy/index.js";
import { loadFeature } from "../src/lazy/features.js";

const contents = (host) => {
  const out = [];
  const walk = (n) => {
    if (n.kind === "text") out.push(n.props.content);
    n.children.forEach(walk);
  };
  walk(host.snapshot());
  return out;
};

describe("lazy", () => {
  it("shows the fallback, then the loaded component", async () => {
    const loader = vi.fn(async () => ({ default: (props) => text(props.name) }));
    const Settings = lazy(loader, { fallback: () => text("loading") });
    const view = mount(() => column({}, Settings({ name: "settings" })));
    expect(contents(view.host)).toEqual(["loading"]);
    await tick();
    await tick();
    expect(contents(view.host)).toEqual(["settings"]);
    expect(loader).toHaveBeenCalledTimes(1);
    view.dispose();
  });

  it("loads once for many uses and on demand through preload", async () => {
    const loader = vi.fn(async () => () => text("x"));
    const Item = lazy(loader);
    const view = mount(() => column({}, Item(), Item()));
    await Item.preload();
    await tick();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(contents(view.host)).toEqual(["x", "x"]);
    view.dispose();
  });

  it("renders the error view when loading fails and retries after", async () => {
    let fail = true;
    const loader = vi.fn(async () => {
      if (fail) throw new Error("offline");
      return () => text("ok");
    });
    const Item = lazy(loader, { error: (e) => text(e.message) });
    const first = mount(() => column({}, Item()));
    await tick();
    await tick();
    expect(contents(first.host)).toEqual(["offline"]);
    fail = false;
    const second = mount(() => column({}, Item()));
    await tick();
    await tick();
    expect(contents(second.host)).toEqual(["ok"]);
    first.dispose();
    second.dispose();
  });

  it("rejects unknown features", async () => {
    await expect(loadFeature("css")).rejects.toThrow(/unknown feature/);
  });
});
