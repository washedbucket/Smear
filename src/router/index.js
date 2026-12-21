// A small client-side router. It matches the current path against a list of routes, keeps a history stack, and exposes the active route as a reactive value.

import { computed, signal, untrack } from "../reactivity/core.js";
import { lazy } from "../lazy/core.js";

function compile(path) {
  if (path === "*") return { regex: /^.*$/, keys: [] };
  const keys = [];
  const pattern = path
    .split("/")
    .map((part) => {
      if (part === "*") {
        keys.push("rest");
        return "(.*)";
      }
      if (part.startsWith(":")) {
        keys.push(part.slice(1));
        return "([^/]+)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { regex: new RegExp(`^${pattern}/?$`), keys };
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function split(target) {
  const hash = target.indexOf("#");
  const beforeHash = hash === -1 ? target : target.slice(0, hash);
  const q = beforeHash.indexOf("?");
  const path = q === -1 ? beforeHash : beforeHash.slice(0, q);
  return { path: path === "" ? "/" : path, search: q === -1 ? "" : beforeHash.slice(q), hash: hash === -1 ? "" : target.slice(hash) };
}

// Builds a router from route objects with a path and either a component or a load function. Paths can contain :name parameters and a * wildcard. Routes with load are wrapped in lazy(). The options set the initial path and the component to show when nothing matches. The returned router exposes the current location, the match, and back and forward history.
export function createRouter(routes, { initial = "/", notFound = null } = {}) {
  const table = routes.map((route) => ({
    ...route,
    ...compile(route.path),
    component: route.load ? lazy(route.load, { fallback: route.fallback, error: route.error }) : route.component,
  }));
  const stack = [split(initial)];
  let index = 0;
  const location = signal(stack[0]);
  const history = signal({ back: false, forward: false });
  const sync = () => {
    location.set(() => stack[index]);
    history.set(() => ({ back: index > 0, forward: index < stack.length - 1 }));
  };
  const match = computed(() => {
    const { path, search } = location();
    for (const route of table) {
      const found = route.regex.exec(path);
      if (found === null) continue;
      const params = {};
      route.keys.forEach((key, i) => (params[key] = decode(found[i + 1] ?? "")));
      return { route, params, query: new URLSearchParams(search) };
    }
    return null;
  });
  const view = () => {
    const current = match();
    if (current === null) return notFound === null ? null : untrack(() => (typeof notFound === "function" ? notFound() : notFound));
    const { route, params, query } = current;
    return untrack(() => route.component({ params, query }));
  };
  const navigate = (target, { replace = false } = {}) => {
    const next = split(target);
    if (replace) stack[index] = next;
    else {
      stack.length = index + 1;
      stack.push(next);
      index++;
    }
    sync();
  };
  return {
    view,
    navigate,
    back() {
      if (index > 0) {
        index--;
        sync();
      }
    },
    forward() {
      if (index < stack.length - 1) {
        index++;
        sync();
      }
    },
    canGoBack: () => history().back,
    canGoForward: () => history().forward,
    link: (target, options) => ({ onClick: () => navigate(target, options) }),
    path: () => location().path,
    params: () => match()?.params ?? {},
    query: () => match()?.query ?? new URLSearchParams(),
    isActive: (path, { exact = false } = {}) => () => {
      const current = location().path;
      return exact ? current === path : current === path || current.startsWith(path.endsWith("/") ? path : `${path}/`);
    },
    ready: () => {
      const current = untrack(match);
      const load = current?.route.component?.preload;
      return typeof load === "function" ? load().then(() => {}, () => {}) : Promise.resolve();
    },
  };
}
