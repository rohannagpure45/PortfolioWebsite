import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import ChromeShader from "@/components/chrome/ChromeShader";

// jsdom has no canvas, rAF clock or media queries, so each test drives them by hand.

type FrameCallback = (now: number) => void;

let frames: Map<number, FrameCallback>;
let nextFrameId: number;
let fillRect: ReturnType<typeof vi.fn>;
let media: { reducedMotion: boolean; coarsePointer: boolean };
let hidden: boolean;

/** Runs the pending animation frame (there is at most one) at time `now`. */
function runFrame(now: number) {
  const pending = [...frames.entries()];
  frames.clear();
  act(() => pending.forEach(([, cb]) => cb(now)));
}

function setHidden(value: boolean) {
  hidden = value;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  frames = new Map();
  nextFrameId = 1;
  fillRect = vi.fn();
  media = { reducedMotion: false, coarsePointer: false };
  hidden = false;

  const gradient = { addColorStop: vi.fn() };
  const ctx = { fillRect, save: vi.fn(), restore: vi.fn(), createRadialGradient: () => gradient };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never); // getContext is overloaded; the stub covers what the 2D path uses
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(375);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(812);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("devicePixelRatio", 3);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") ? media.reducedMotion : query.includes("coarse") ? media.coarsePointer : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const paints = () => fillRect.mock.calls.filter(([x, y]) => x === 0 && y === 0).length;

describe("ChromeShader", () => {
  it("animates at up to 2x resolution with a mouse", () => {
    const { container } = render(<ChromeShader />);
    const canvas = container.querySelector("canvas")!;
    expect(canvas.width).toBe(750);
    expect(canvas.height).toBe(1624);
    expect(frames.size).toBe(1);
  });

  it("renders at 1x on touch devices and draws about every other 60Hz frame", () => {
    media.coarsePointer = true;
    const { container } = render(<ChromeShader />);
    const canvas = container.querySelector("canvas")!;
    expect(canvas.width).toBe(375);
    expect(canvas.height).toBe(812);

    // Mounting paints exactly once, which gives the number of full-canvas fills per paint.
    const fillsPerPaint = paints();
    // Ten 60Hz frames: the first one draws, then one in every two.
    for (let i = 0; i < 10; i++) runFrame(i * (1000 / 60));
    expect((paints() - fillsPerPaint) / fillsPerPaint).toBe(5);
  });

  it("draws one still frame and never schedules animation with reduced motion", () => {
    media.reducedMotion = true;
    render(<ChromeShader />);
    expect(paints()).toBeGreaterThan(0);
    expect(frames.size).toBe(0);
  });

  it("stops while the tab is hidden and picks up again when it is shown", () => {
    render(<ChromeShader />);
    expect(frames.size).toBe(1);

    setHidden(true);
    expect(frames.size).toBe(0);

    setHidden(false);
    expect(frames.size).toBe(1);
  });

  it("does not start while hidden at mount", () => {
    hidden = true;
    render(<ChromeShader />);
    expect(frames.size).toBe(0);
  });

  it("cancels its frame and listeners on unmount", () => {
    const removeListener = vi.spyOn(document, "removeEventListener");
    const { unmount } = render(<ChromeShader />);
    unmount();
    expect(frames.size).toBe(0);
    expect(removeListener).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });
});
