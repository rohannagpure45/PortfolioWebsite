/** What the background shader needs to know about the device it runs on. */
export interface ShaderEnv {
  devicePixelRatio: number;
  /** Touch-first device (phone or tablet): `(pointer: coarse)`. */
  coarsePointer: boolean;
  /** The visitor asked for less motion: `(prefers-reduced-motion: reduce)`. */
  reducedMotion: boolean;
}

export interface ShaderSettings {
  /** Canvas pixels per CSS pixel. The scene is all soft gradients, so a lower ratio looks the same and costs far less. */
  pixelRatio: number;
  /** Minimum milliseconds between drawn frames; 0 draws on every animation frame. */
  frameInterval: number;
  /** false: draw one still frame and stop. */
  animate: boolean;
}

/** Phones draw at 30fps: the blobs drift slowly enough that it looks the same, and every frame also re-blurs the glass cards above it. */
export const TOUCH_FRAME_INTERVAL_MS = 1000 / 30;

/** Shader time units per 60fps frame (the speed the scene was designed at). */
const TIME_PER_60FPS_FRAME = 0.003;

/** After a stall longer than this (a backgrounded tab, a long task) the scene resumes instead of jumping ahead. */
const MAX_STEP_MS = 100;

export function shaderSettings(env: ShaderEnv): ShaderSettings {
  const dpr = Number.isFinite(env.devicePixelRatio) && env.devicePixelRatio > 0 ? env.devicePixelRatio : 1;
  const animate = !env.reducedMotion;
  if (env.coarsePointer) {
    return { pixelRatio: Math.min(dpr, 1), frameInterval: TOUCH_FRAME_INTERVAL_MS, animate };
  }
  return { pixelRatio: Math.min(dpr, 2), frameInterval: 0, animate };
}

/** How far to advance shader time after `elapsedMs`, so the motion has the same speed at any frame rate. */
export function shaderTimeStep(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return TIME_PER_60FPS_FRAME * (Math.min(elapsedMs, MAX_STEP_MS) / (1000 / 60));
}
