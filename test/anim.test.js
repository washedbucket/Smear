import { describe, expect, it } from "./harness.js";
import { createRoot, curves, manualClock, signal, spring, tween } from "../src/index.js";

describe("animation", () => {
  it("tweens a signal over time", () => {
    const clock = manualClock();
    createRoot((dispose) => {
      const target = signal(0);
      const value = tween(target, { duration: 1, curve: "linear", clock });
      target.set(10);
      clock.advance(0.5);
      expect(value()).toBeCloseTo(5, 1);
      clock.advance(0.6);
      expect(value()).toBe(10);
      dispose();
    });
  });

  it("tweens arrays", () => {
    const clock = manualClock();
    createRoot((dispose) => {
      const target = signal([0, 0]);
      const value = tween(target, { duration: 1, curve: "linear", clock });
      target.set([2, 4]);
      clock.advance(0.5);
      expect(value()[0]).toBeCloseTo(1, 9);
      expect(value()[1]).toBeCloseTo(2, 9);
      dispose();
    });
  });

  it("springs settle on the target", () => {
    const clock = manualClock();
    createRoot((dispose) => {
      const target = signal(0);
      const value = spring(target, { clock });
      target.set(1);
      clock.advance(5);
      expect(value()).toBe(1);
      dispose();
    });
  });

  it("eases between 0 and 1", () => {
    for (const name of Object.keys(curves)) {
      expect(curves[name](0)).toBeCloseTo(0, 1);
      expect(curves[name](1)).toBeCloseTo(1, 1);
    }
  });
});
