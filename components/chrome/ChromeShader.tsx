"use client";

import { useEffect, useRef } from "react";
import { shaderSettings, shaderTimeStep, type ShaderSettings } from "@/components/chrome/shaderSettings";

interface ChromeShaderProps {
  intensity?: number;
}

/** rAF timestamps jitter by a few ms; without this slack a 30fps cap on a 60Hz screen would land on 20fps. */
const FRAME_SLACK_MS = 4;

export default function ChromeShader({ intensity = 1.0 }: ChromeShaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const coarsePointerQuery = window.matchMedia?.("(pointer: coarse)");
    const readSettings = (): ShaderSettings =>
      shaderSettings({
        devicePixelRatio: window.devicePixelRatio,
        coarsePointer: Boolean(coarsePointerQuery?.matches),
        reducedMotion: Boolean(reducedMotionQuery?.matches),
      });

    let settings = readSettings();
    let raf: number | null = null;
    let lastFrameAt: number | null = null;

    function paint() {
      if (!canvas || !ctx) return;
      const W = canvas.width;
      const H = canvas.height;
      const t = tRef.current;

      ctx.fillStyle = "#070706";
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      const blobs = [
        { bx: 0.25 + 0.22 * Math.sin(t * 0.33), by: 0.35 + 0.22 * Math.cos(t * 0.27), r: 0.55, a: 0.16 * intensity },
        { bx: 0.72 + 0.16 * Math.cos(t * 0.37), by: 0.55 + 0.18 * Math.sin(t * 0.31), r: 0.5, a: 0.13 * intensity },
        { bx: 0.5 + 0.26 * Math.sin(t * 0.42 + 1), by: 0.22 + 0.26 * Math.cos(t * 0.36 + 1), r: 0.42, a: 0.11 * intensity },
        { bx: 0.12 + 0.1 * Math.cos(t * 0.28), by: 0.7 + 0.18 * Math.sin(t * 0.33), r: 0.38, a: 0.09 * intensity },
        { bx: 0.87 + 0.1 * Math.sin(t * 0.45 + 2), by: 0.42 + 0.2 * Math.cos(t * 0.37 + 2), r: 0.34, a: 0.09 * intensity },
      ];
      blobs.forEach((b) => {
        const x = b.bx * W;
        const y = b.by * H;
        const r = b.r * Math.min(W, H);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(225,220,210,${b.a})`);
        g.addColorStop(0.35, `rgba(185,180,170,${b.a * 0.38})`);
        g.addColorStop(1, "transparent");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });

      const ax = 0.6 + 0.22 * Math.cos(t * 0.3 + 0.5);
      const ay = 0.72 + 0.14 * Math.sin(t * 0.35 + 0.5);
      const ag = ctx.createRadialGradient(ax * W, ay * H, 0, ax * W, ay * H, 0.38 * Math.min(W, H));
      ag.addColorStop(0, `rgba(217,119,87,${0.075 * intensity})`);
      ag.addColorStop(1, "transparent");
      ctx.fillStyle = ag;
      ctx.fillRect(0, 0, W, H);

      [
        { bx: 0.38 + 0.3 * Math.sin(t * 0.5), by: 0.3 + 0.28 * Math.cos(t * 0.44), r: 0.1, a: 0.42 },
        { bx: 0.64 + 0.22 * Math.cos(t * 0.54 + 1), by: 0.58 + 0.2 * Math.sin(t * 0.48 + 1), r: 0.07, a: 0.3 },
        { bx: 0.2 + 0.15 * Math.sin(t * 0.41 + 2), by: 0.48 + 0.28 * Math.cos(t * 0.37 + 2), r: 0.055, a: 0.2 },
      ].forEach((s) => {
        const x = s.bx * W;
        const y = s.by * H;
        const r = s.r * Math.min(W, H);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,255,${s.a * intensity})`);
        g.addColorStop(0.35, `rgba(255,255,255,${s.a * 0.1 * intensity})`);
        g.addColorStop(1, "transparent");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });

      ctx.restore();

      const v = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.72);
      v.addColorStop(0, "transparent");
      v.addColorStop(1, "rgba(0,0,0,.58)");
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, W, H);
    }

    // Setting a canvas size clears it, so only touch it when the size really changed, then repaint
    // straight away (with reduced motion there is no next frame to do it).
    function resize() {
      if (!canvas) return;
      const width = Math.max(1, Math.round(canvas.offsetWidth * settings.pixelRatio));
      const height = Math.max(1, Math.round(canvas.offsetHeight * settings.pixelRatio));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      paint();
    }

    function frame(now: number) {
      raf = null;
      const elapsed = lastFrameAt === null ? 0 : now - lastFrameAt;
      if (lastFrameAt === null || elapsed >= settings.frameInterval - FRAME_SLACK_MS) {
        tRef.current += shaderTimeStep(elapsed);
        lastFrameAt = now;
        paint();
      }
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (raf !== null || !settings.animate || document.hidden) return;
      lastFrameAt = null; // resume where it left off rather than jumping over the paused time
      raf = requestAnimationFrame(frame);
    }

    function stop() {
      if (raf === null) return;
      cancelAnimationFrame(raf);
      raf = null;
    }

    function onVisibilityChange() {
      if (document.hidden) stop();
      else start();
    }

    function onPreferenceChange() {
      settings = readSettings();
      stop();
      resize();
      start();
    }

    resize();
    start();

    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    ro?.observe(canvas);
    document.addEventListener("visibilitychange", onVisibilityChange);
    reducedMotionQuery?.addEventListener?.("change", onPreferenceChange);
    coarsePointerQuery?.addEventListener?.("change", onPreferenceChange);

    return () => {
      stop();
      ro?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      reducedMotionQuery?.removeEventListener?.("change", onPreferenceChange);
      coarsePointerQuery?.removeEventListener?.("change", onPreferenceChange);
    };
  }, [intensity]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
        zIndex: 0,
        pointerEvents: "none",
      }}
    />
  );
}
