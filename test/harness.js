// The small test API the suite uses, on top of Node's own test runner and assert module.

import assert from "node:assert/strict";
import { inspect, isDeepStrictEqual } from "node:util";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

export { describe, it, beforeEach, afterEach };
export const beforeAll = before;
export const afterAll = after;

const ANY = Symbol("matcher");
const stubbed = new Map();

function strip(value, seen = new Map()) {
  if (value?.[ANY]) return value;
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const copy = [];
    seen.set(value, copy);
    for (const item of value) copy.push(strip(item, seen));
    return copy;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const copy = {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) if (value[key] !== undefined) copy[key] = strip(value[key], seen);
  return copy;
}

function equals(actual, expected) {
  if (expected?.[ANY]) return expected.test(actual);
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((item, i) => equals(actual[i], item));
  if (expected && typeof expected === "object" && Object.getPrototypeOf(expected) === Object.prototype) {
    if (!actual || typeof actual !== "object") return false;
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].every((key) => equals(actual[key], expected[key]));
  }
  return isDeepStrictEqual(strip(actual), expected);
}

function matchesObject(actual, expected) {
  if (expected?.[ANY]) return expected.test(actual);
  if (expected && typeof expected === "object") {
    return !!actual && typeof actual === "object" && Object.keys(expected).every((key) => matchesObject(actual[key], expected[key]));
  }
  return Object.is(actual, expected);
}

function thrownMatches(error, expected) {
  if (expected === undefined) return true;
  if (typeof expected === "string") return String(error?.message ?? error).includes(expected);
  if (expected instanceof RegExp) return expected.test(String(error?.message ?? error));
  return error instanceof expected;
}

const MATCHERS = {
  toBe: (actual, expected) => Object.is(actual, expected),
  toEqual: (actual, expected) => equals(strip(actual), strip(expected)),
  toContain: (actual, expected) => (typeof actual === "string" ? actual.includes(expected) : [...actual].includes(expected)),
  toContainEqual: (actual, expected) => [...actual].some((item) => equals(strip(item), strip(expected))),
  toMatch: (actual, expected) => (typeof expected === "string" ? actual.includes(expected) : expected.test(actual)),
  toMatchObject: (actual, expected) => matchesObject(actual, expected),
  toHaveLength: (actual, expected) => actual.length === expected,
  toBeNull: (actual) => actual === null,
  toBeDefined: (actual) => actual !== undefined,
  toBeUndefined: (actual) => actual === undefined,
  toBeTruthy: (actual) => Boolean(actual),
  toBeInstanceOf: (actual, expected) => actual instanceof expected,
  toBeLessThan: (actual, expected) => actual < expected,
  toBeCloseTo: (actual, expected, digits = 2) => Math.abs(actual - expected) < 10 ** -digits / 2,
  toHaveBeenCalled: (actual) => actual.mock.calls.length > 0,
  toHaveBeenCalledTimes: (actual, expected) => actual.mock.calls.length === expected,
  toHaveBeenCalledWith: (actual, ...expected) => actual.mock.calls.some((call) => equals(strip(call), strip(expected))),
};

function show(value) {
  if (value?.mock) return `mock with ${value.mock.calls.length} calls`;
  return inspect(value, { depth: 2, breakLength: Infinity });
}

function matchers(actual, negated) {
  const out = {};
  for (const [name, test] of Object.entries(MATCHERS)) {
    out[name] = (...expected) => {
      if (test(actual, ...expected) === negated) assert.fail(`expected ${show(actual)} ${negated ? "not " : ""}${name} ${show(expected)}`);
    };
  }
  out.toThrow = (expected) => {
    let threw = false;
    let error;
    try {
      actual();
    } catch (caught) {
      threw = true;
      error = caught;
    }
    assert.ok((threw && thrownMatches(error, expected)) !== negated, `expected function ${negated ? "not " : ""}to throw ${expected ?? ""}: ${error}`);
  };
  return out;
}

export function expect(actual) {
  return {
    ...matchers(actual, false),
    not: matchers(actual, true),
    get resolves() {
      return Object.fromEntries(Object.keys(matchers(undefined, false)).map((name) => [name, async (...expected) => matchers(await actual, false)[name](...expected)]));
    },
    get rejects() {
      return Object.fromEntries(
        Object.keys(matchers(undefined, false)).map((name) => [
          name,
          async (...expected) => {
            const error = await actual.then(
              (value) => assert.fail(`expected a rejection, got ${String(value)}`),
              (caught) => caught,
            );
            if (name === "toThrow") assert.ok(thrownMatches(error, expected[0]), `rejected with ${error}`);
            else matchers(error, false)[name](...expected);
          },
        ]),
      );
    },
  };
}

expect.stringMatching = (pattern) => ({ [ANY]: true, test: (value) => typeof value === "string" && new RegExp(pattern).test(value) });

export const vi = {
  fn(implementation) {
    const mock = function (...args) {
      mock.mock.calls.push(args);
      return implementation?.apply(this, args);
    };
    mock.mock = { calls: [] };
    return mock;
  },
  stubGlobal(name, value) {
    if (!stubbed.has(name)) stubbed.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  },
  unstubAllGlobals() {
    for (const [name, descriptor] of stubbed) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    stubbed.clear();
  },
};
