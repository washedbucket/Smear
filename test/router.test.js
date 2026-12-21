import { describe, expect, it } from "./harness.js";
import { column, mount, text } from "../src/index.js";
import { createRouter } from "../src/router/index.js";

const contents = (host) => {
  const out = [];
  const walk = (n) => {
    if (n.kind === "text") out.push(n.props.content);
    n.children.forEach(walk);
  };
  walk(host.snapshot());
  return out;
};

describe("router", () => {
  const routes = [
    { path: "/", component: () => text("home") },
    { path: "/users/:id", component: ({ params, query }) => text(`user ${params.id} ${query.get("tab") ?? ""}`) },
    { path: "/files/*", component: ({ params }) => text(`file ${params.rest}`) },
  ];

  it("renders the matching route and updates on navigate", () => {
    const router = createRouter(routes, { notFound: () => text("404") });
    const view = mount(() => column({}, router.view));
    expect(contents(view.host)).toEqual(["home"]);
    router.navigate("/users/7?tab=posts");
    expect(contents(view.host)).toEqual(["user 7 posts"]);
    expect(router.params()).toEqual({ id: "7" });
    router.navigate("/files/a/b.txt");
    expect(contents(view.host)).toEqual(["file a/b.txt"]);
    router.navigate("/nope");
    expect(contents(view.host)).toEqual(["404"]);
    view.dispose();
  });

  it("keeps a history stack", () => {
    const router = createRouter(routes);
    router.navigate("/users/1");
    router.navigate("/users/2");
    expect(router.canGoBack()).toBe(true);
    router.back();
    expect(router.params().id).toBe("1");
    expect(router.canGoForward()).toBe(true);
    router.forward();
    expect(router.path()).toBe("/users/2");
    router.navigate("/", { replace: true });
    expect(router.path()).toBe("/");
    router.back();
    expect(router.path()).toBe("/users/1");
  });

  it("tells whether a path is active and builds link handlers", () => {
    const router = createRouter(routes, { initial: "/users/3" });
    expect(router.isActive("/users")()).toBe(true);
    expect(router.isActive("/users", { exact: true })()).toBe(false);
    router.link("/files/x").onClick();
    expect(router.path()).toBe("/files/x");
  });

  it("decodes params", () => {
    const router = createRouter(routes, { initial: "/users/a%20b" });
    expect(router.params().id).toBe("a b");
  });
});
