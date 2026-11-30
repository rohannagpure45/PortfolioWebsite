import { describe, expect, it } from "vitest";
import { shaderSettings, shaderTimeStep, TOUCH_FRAME_INTERVAL_MS } from "@/components/chrome/shaderSettings";

describe("shaderSettings", () => {
  it("draws every frame at up to 2x resolution with a mouse", () => {
    expect(shaderSettings({ devicePixelRatio: 3, coarsePointer: false, reducedMotion: false })).toEqual({
      pixelRatio: 2,
      frameInterval: 0,
      animate: true,
    });
    expect(shaderSettings({ devicePixelRatio: 1, coarsePointer: false, reducedMotion: false }).pixelRatio).toBe(1);
  });

  it("draws at 1x and 30fps on touch devices, even on a 3x phone screen", () => {
    expect(shaderSettings({ devicePixelRatio: 3, coarsePointer: true, reducedMotion: false })).toEqual({
      pixelRatio: 1,
      frameInterval: TOUCH_FRAME_INTERVAL_MS,
      animate: true,
    });
  });

  it("stops animating when the visitor prefers reduced motion", () => {
    expect(shaderSettings({ devicePixelRatio: 2, coarsePointer: false, reducedMotion: true }).animate).toBe(false);
    expect(shaderSettings({ devicePixelRatio: 3, coarsePointer: true, reducedMotion: true }).animate).toBe(false);
  });

  it("treats a missing or nonsense pixel ratio as 1", () => {
    expect(shaderSettings({ devicePixelRatio: 0, coarsePointer: false, reducedMotion: false }).pixelRatio).toBe(1);
    expect(shaderSettings({ devicePixelRatio: Number.NaN, coarsePointer: false, reducedMotion: false }).pixelRatio).toBe(1);
  });
});

describe("shaderTimeStep", () => {
  it("advances 0.003 per 60fps frame, so 30fps moves twice as far per frame", () => {
    expect(shaderTimeStep(1000 / 60)).toBeCloseTo(0.003);
    expect(shaderTimeStep(1000 / 30)).toBeCloseTo(0.006);
  });

  it("does not jump ahead after a long stall", () => {
    expect(shaderTimeStep(5000)).toBeCloseTo(shaderTimeStep(100));
  });

  it("never moves backwards or on bad input", () => {
    expect(shaderTimeStep(0)).toBe(0);
    expect(shaderTimeStep(-20)).toBe(0);
    expect(shaderTimeStep(Number.NaN)).toBe(0);
  });
});
