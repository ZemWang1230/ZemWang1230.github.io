"use client";

import { useEffect, useRef } from "react";
import { buildConnectedBackgroundMask, classifyPixel, coreAlphaForTier } from "@/lib/pixel-color";

const BACKGROUND = "#fafafa";
const ACCENT = { r: 224, g: 122, b: 122 };
const ACCENT_FILL = `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0.6)`;
const GRID_STROKE = `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0.015)`;
const GLOW_FADE_SECONDS = 1;
/** Glow must expand this far before Developer starts taking accent color. */
const DEVELOPER_TINT_START = 0.42;
const DEVELOPER_TINT_DURATION = 0.55;
/** Cap backing-store resolution; full 2x/3x DPR is the main cost on retina. */
const MAX_DPR = 1.5;
const POINTER_NEAR_SQ = 120 * 120;
const POINTER_GRAB_SQ = 240 * 240;
const SAMPLE_HEIGHT = 220;
const TARGET_LATTICE_PX = 3;
const PARTICLE_SIZE_REF = 420;
const NARROW_WIDTH = 640;
const IDENTITY_CLUSTER = 120;

type Particle = {
  normX: number;
  normY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  tier: number;
  glowAlpha: number;
  coreAlpha: number;
  glowHalf: number;
  glowSize: number;
  coreHalf: number;
  coreSize: number;
  r: number;
  g: number;
  b: number;
};

type Ripple = {
  x: number;
  y: number;
  radius: number;
  force: number;
};

type Mote = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color?: string;
};

function heroImageBox(width: number, height: number) {
  const narrow = width <= NARROW_WIDTH;
  const imageHeight = narrow
    ? Math.min(0.34 * height, 0.62 * width)
    : Math.min(0.48 * height, 0.7 * width);
  const gap = narrow ? 24 : 40;
  const imageTop = narrow
    ? Math.max(56, (height - imageHeight - gap - IDENTITY_CLUSTER) / 2)
    : 0.12 * height;
  return { imageHeight, imageTop, gap };
}

function sampleStepForImage(imageHeight: number): number {
  if (imageHeight <= 0) return 2;
  return Math.min(3, Math.max(1, Math.round((SAMPLE_HEIGHT * TARGET_LATTICE_PX) / imageHeight)));
}

function particleScale(imageHeight: number): number {
  return Math.min(1.1, Math.max(0.7, imageHeight / PARTICLE_SIZE_REF));
}

function sizedParticle(isBright: boolean, tier: number, imageHeight: number) {
  const scale = particleScale(imageHeight);
  const glowSize = (isBright ? 8 : 5) * scale;
  const coreSize = Math.max(1.5, (isBright ? 3 : 2) * scale);
  return {
    glowAlpha: isBright ? 0.1 : tier === 1 ? 0.05 : 0.03,
    coreAlpha: coreAlphaForTier(tier),
    glowHalf: glowSize / 2,
    glowSize,
    coreHalf: coreSize / 2,
    coreSize,
  };
}

export function AvatarField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const node = canvasRef.current;
    if (!(node instanceof HTMLCanvasElement)) return;
    const canvasEl: HTMLCanvasElement = node;

    let width = 0;
    let height = 0;
    let dpr = 1;

    function currentDpr() {
      return Math.min(window.devicePixelRatio || 1, MAX_DPR);
    }

    function measureCanvas() {
      dpr = currentDpr();
      const bounds = canvasEl.parentElement?.getBoundingClientRect();
      width = bounds?.width || window.innerWidth;
      height = bounds?.height || window.innerHeight;
      canvasEl.width = Math.max(1, Math.floor(width * dpr));
      canvasEl.height = Math.max(1, Math.floor(height * dpr));
      canvasEl.style.width = `${width}px`;
      canvasEl.style.height = `${height}px`;
    }

    measureCanvas();

    const maybeCtx =
      canvasEl.getContext("2d", { alpha: false }) || canvasEl.getContext("2d");
    if (!maybeCtx) return;
    const ctx: CanvasRenderingContext2D = maybeCtx;

    function paintBackdrop() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, width, height);
    }

    paintBackdrop();

    const rootStyle = document.documentElement.style;
    const pointer = { x: -9999, y: -9999, down: false };

    let frameId = 0;
    let disposed = false;
    let running = false;
    let particles: Particle[] = [];
    let pointerMotes: Mote[] = [];
    let ripples: Ripple[] = [];
    let ambientMotes: Mote[] = [];
    let edgeParticleIndices: number[] = [];
    let startTime = 0;
    let resumeTime = 0;
    let imageAspect = 1;
    let imageLoaded = false;
    let developerTintDone = false;
    let lastDeveloperTint = -1;
    let samplePixels: Uint8ClampedArray | null = null;
    let sampleCols = 0;
    let backgroundMask: Uint8Array | null = null;
    let builtStep = 0;

    let gridCanvas: HTMLCanvasElement | null = null;
    let vignette: CanvasGradient | null = null;
    let vignetteKey = "";
    let glow: CanvasGradient | null = null;
    let glowKey = "";

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function rebuildGrid() {
      const layer = document.createElement("canvas");
      layer.width = Math.max(1, Math.floor(width * dpr));
      layer.height = Math.max(1, Math.floor(height * dpr));
      const layerCtx = layer.getContext("2d");
      if (!layerCtx) {
        gridCanvas = null;
        return;
      }
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layerCtx.strokeStyle = GRID_STROKE;
      layerCtx.lineWidth = 1;
      layerCtx.beginPath();
      for (let x = 0; x < width; x += 50) {
        layerCtx.moveTo(x, 0);
        layerCtx.lineTo(x, height);
      }
      for (let y = 0; y < height; y += 50) {
        layerCtx.moveTo(0, y);
        layerCtx.lineTo(width, y);
      }
      layerCtx.stroke();
      gridCanvas = layer;
    }

    function applyHeroMetrics() {
      const { imageHeight, imageTop, gap } = heroImageBox(width, height);
      rootStyle.setProperty("--hero-top", `${imageTop}px`);
      rootStyle.setProperty("--hero-size", `${imageHeight}px`);
      rootStyle.setProperty("--hero-gap", `${gap}px`);
      return { imageHeight, imageTop, imageWidth: imageHeight * imageAspect };
    }

    function applyParticleSizes(imageHeight: number) {
      for (const particle of particles) {
        const sized = sizedParticle(particle.tier === 2, particle.tier, imageHeight);
        particle.glowHalf = sized.glowHalf;
        particle.glowSize = sized.glowSize;
        particle.coreHalf = sized.coreHalf;
        particle.coreSize = sized.coreSize;
      }
    }

    function rebuildParticles(step: number, settle: boolean) {
      if (!samplePixels || !backgroundMask || sampleCols <= 0) return;
      const { imageHeight, imageTop, imageWidth } = applyHeroMetrics();
      const imageLeft = (width - imageWidth) / 2;
      const next: Particle[] = [];

      for (let y = 0; y < SAMPLE_HEIGHT; y += step) {
        for (let x = 0; x < sampleCols; x += step) {
          const index = (y * sampleCols + x) * 4;
          let r = samplePixels[index];
          let g = samplePixels[index + 1];
          let b = samplePixels[index + 2];
          if (samplePixels[index + 3] < 80) continue;
          if (backgroundMask[y * sampleCols + x]) continue;

          const classified = classifyPixel(r, g, b, false);
          ({ r, g, b } = classified);
          const { tier } = classified;
          const isBright = tier === 2;
          const normX = x / sampleCols;
          const normY = y / SAMPLE_HEIGHT;
          const restX = imageLeft + normX * imageWidth;
          const restY = imageTop + normY * imageHeight;
          const angle = Math.random() * Math.PI * 2;
          const speed = Math.random() * 12 + 4;
          next.push({
            normX,
            normY,
            x: settle ? restX : width / 2,
            y: settle ? restY : height / 2,
            vx: settle || reducedMotion ? 0 : Math.cos(angle) * speed,
            vy: settle || reducedMotion ? 0 : Math.sin(angle) * speed,
            r,
            g,
            b,
            color: `rgb(${r},${g},${b})`,
            tier,
            ...sizedParticle(isBright, tier, imageHeight),
          });
        }
      }

      next.sort((a, b) => a.tier - b.tier || a.r - b.r || a.g - b.g || a.b - b.b);
      particles = next;
      edgeParticleIndices = [];
      for (let i = 0; i < particles.length; i += 1) {
        const particle = particles[i];
        if (particle.tier !== 3 && (Math.abs(particle.normX - 0.5) > 0.35 || particle.normY > 0.8)) {
          edgeParticleIndices.push(i);
        }
      }
      builtStep = step;
    }

    function resize() {
      measureCanvas();
      paintBackdrop();
      rebuildGrid();
      vignette = null;
      vignetteKey = "";
      glow = null;
      glowKey = "";
      const { imageHeight } = applyHeroMetrics();
      if (!samplePixels) return;
      const step = sampleStepForImage(imageHeight);
      if (step !== builtStep) {
        rebuildParticles(step, true);
        return;
      }
      applyParticleSizes(imageHeight);
    }

    function stopLoop() {
      running = false;
      if (frameId) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
    }

    function startLoop() {
      if (disposed || running || !imageLoaded) return;
      if (document.visibilityState === "hidden") return;
      running = true;
      frameId = requestAnimationFrame(render);
    }

    function render(timestamp: number) {
      if (disposed || !running) return;
      frameId = requestAnimationFrame(render);

      const elapsed = (timestamp - startTime) * 0.001;

      const { imageHeight, imageTop } = heroImageBox(width, height);
      const imageWidth = imageHeight * imageAspect;
      const imageLeft = (width - imageWidth) / 2;
      const imageCenterX = imageLeft + imageWidth / 2;
      const imageCenterY = imageTop + imageHeight / 2;
      const introForce = 2 * Math.max(0, 1 - elapsed / 2.5);
      const spring = 0.028 * (1 + introForce);

      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, width, height);

      if (gridCanvas) ctx.drawImage(gridCanvas, 0, 0, width, height);

      const glowProgress = reducedMotion ? 1 : Math.min(elapsed / GLOW_FADE_SECONDS, 1);
      const glowEase = 1 - (1 - glowProgress) ** 2;
      const glowRadius = Math.max(12, 1.15 * imageHeight * glowEase);
      const nextGlowKey = `${imageCenterX | 0},${(imageCenterY + 20) | 0},${glowRadius | 0}`;
      if (!glow || glowKey !== nextGlowKey) {
        glow = ctx.createRadialGradient(
          imageCenterX,
          imageCenterY + 20,
          0,
          imageCenterX,
          imageCenterY + 20,
          glowRadius,
        );
        glow.addColorStop(0, `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0.22)`);
        glow.addColorStop(0.35, `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0.1)`);
        glow.addColorStop(0.7, `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0.035)`);
        glow.addColorStop(1, `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, 0)`);
        glowKey = nextGlowKey;
      }
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      if (!developerTintDone) {
        const developerTint = reducedMotion
          ? 1
          : Math.min(1, Math.max(0, (elapsed - DEVELOPER_TINT_START) / DEVELOPER_TINT_DURATION));
        if (Math.abs(developerTint - lastDeveloperTint) >= 0.01) {
          rootStyle.setProperty("--developer-tint", developerTint.toFixed(4));
          lastDeveloperTint = developerTint;
        }
        if (developerTint >= 1) {
          rootStyle.setProperty("--developer-tint", "1");
          developerTintDone = true;
        }
      }

      let rippleCount = 0;
      for (let i = 0; i < ripples.length; i += 1) {
        const ripple = ripples[i];
        ripple.radius += 14;
        ripple.force *= 0.96;
        if (ripple.radius < 700 && ripple.force > 0.1) {
          ripples[rippleCount++] = ripple;
        }
      }
      ripples.length = rippleCount;

      const activeTime = (timestamp - resumeTime) * 0.001;
      const verticalBob = 3 * Math.sin(0.12 * activeTime);
      const breathing = 1 + 0.012 * Math.sin(0.35 * activeTime);
      const pointerActive = pointer.x > 0 && pointer.y > 0;
      const hasRipples = rippleCount > 0;
      const count = particles.length;

      for (let i = 0; i < count; i += 1) {
        const particle = particles[i];
        const sourceX = imageLeft + particle.normX * imageWidth;
        const sourceY = imageTop + particle.normY * imageHeight;
        const offsetX = sourceX - imageCenterX;
        const offsetY = sourceY - imageCenterY;
        const waveX = 0.9 * Math.sin(1.8 * elapsed + 25 * particle.normX + 18 * particle.normY);
        const waveY = 0.7 * Math.cos(1.5 * elapsed + 22 * particle.normY + 15 * particle.normX);
        const targetX = imageCenterX + offsetX * breathing + waveX;
        const targetY = imageCenterY + offsetY * breathing + verticalBob + waveY;

        particle.vx += (targetX - particle.x) * spring;
        particle.vy += (targetY - particle.y) * spring;

        if (pointerActive) {
          const pointerDX = particle.x - pointer.x;
          const pointerDY = particle.y - pointer.y;
          const pointerDistSq = pointerDX * pointerDX + pointerDY * pointerDY;

          if (pointer.down && pointerDistSq < POINTER_GRAB_SQ) {
            particle.vx += (pointer.x - particle.x) * 0.004;
            particle.vy += (pointer.y - particle.y) * 0.004;
          } else if (pointerDistSq < POINTER_NEAR_SQ && pointerDistSq > 0.01) {
            const pointerDistance = Math.sqrt(pointerDistSq);
            const force = ((120 - pointerDistance) / 120) * 5;
            particle.vx += (pointerDX / pointerDistance) * force * 0.25;
            particle.vy += (pointerDY / pointerDistance) * force * 0.25;
          }
        }

        if (hasRipples) {
          for (let r = 0; r < rippleCount; r += 1) {
            const ripple = ripples[r];
            const dx = particle.x - ripple.x;
            const dy = particle.y - ripple.y;
            const distSq = dx * dx + dy * dy;
            if (distSq <= 0.01) continue;
            const distance = Math.sqrt(distSq);
            const edgeDistance = Math.abs(distance - ripple.radius);
            if (edgeDistance < 40) {
              const force = ((40 - edgeDistance) / 40) * ripple.force;
              particle.vx += (dx / distance) * force;
              particle.vy += (dy / distance) * force;
            }
          }
        }

        particle.vx *= 0.9;
        particle.vy *= 0.9;
        particle.x += particle.vx;
        particle.y += particle.vy;
      }

      if (elapsed > 3 && Math.random() < 0.08 && edgeParticleIndices.length > 0) {
        const particle = particles[edgeParticleIndices[(Math.random() * edgeParticleIndices.length) | 0]];
        ambientMotes.push({
          x: particle.x,
          y: particle.y,
          vx: (particle.x - imageCenterX) * 0.006 + (Math.random() - 0.5) * 0.4,
          vy: -(Math.random() * 0.5) - 0.15,
          life: 1,
          color: `rgba(${particle.r},${particle.g},${particle.b},`,
        });
      }

      if (ambientMotes.length > 25) ambientMotes.splice(0, ambientMotes.length - 25);
      let ambientCount = 0;
      for (let i = 0; i < ambientMotes.length; i += 1) {
        const mote = ambientMotes[i];
        mote.x += mote.vx;
        mote.y += mote.vy;
        mote.vy -= 0.002;
        mote.life -= 0.008;
        if (mote.life <= 0) continue;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, 1.5 * mote.life, 0, Math.PI * 2);
        ctx.fillStyle = `${mote.color}${0.35 * mote.life})`;
        ctx.fill();
        ambientMotes[ambientCount++] = mote;
      }
      ambientMotes.length = ambientCount;

      ctx.globalCompositeOperation = "lighter";
      let lastColor = "";
      let lastGlowAlpha = -1;
      for (let i = 0; i < count; i += 1) {
        const particle = particles[i];
        if (particle.color !== lastColor) {
          ctx.fillStyle = particle.color;
          lastColor = particle.color;
        }
        if (particle.glowAlpha !== lastGlowAlpha) {
          ctx.globalAlpha = particle.glowAlpha;
          lastGlowAlpha = particle.glowAlpha;
        }
        ctx.fillRect(
          particle.x - particle.glowHalf,
          particle.y - particle.glowHalf,
          particle.glowSize,
          particle.glowSize,
        );
      }

      ctx.globalCompositeOperation = "source-over";
      lastColor = "";
      let lastCoreAlpha = -1;
      for (let i = 0; i < count; i += 1) {
        const particle = particles[i];
        if (particle.color !== lastColor) {
          ctx.fillStyle = particle.color;
          lastColor = particle.color;
        }
        if (particle.coreAlpha !== lastCoreAlpha) {
          ctx.globalAlpha = particle.coreAlpha;
          lastCoreAlpha = particle.coreAlpha;
        }
        ctx.fillRect(
          particle.x - particle.coreHalf,
          particle.y - particle.coreHalf,
          particle.coreSize,
          particle.coreSize,
        );
      }

      ctx.globalAlpha = 1;
      if (pointerActive && Math.random() < 0.4) {
        pointerMotes.push({
          x: pointer.x + (Math.random() - 0.5) * 10,
          y: pointer.y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 1.5,
          vy: (Math.random() - 0.5) * 1.5,
          life: 1,
        });
      }
      if (pointerMotes.length > 60) pointerMotes.splice(0, pointerMotes.length - 60);
      let pointerMoteCount = 0;
      for (let i = 0; i < pointerMotes.length; i += 1) {
        const mote = pointerMotes[i];
        mote.x += mote.vx;
        mote.y += mote.vy;
        mote.life -= 0.025;
        if (mote.life <= 0) continue;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, 1.5 * mote.life, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, ${0.35 * mote.life})`;
        ctx.fill();
        pointerMotes[pointerMoteCount++] = mote;
      }
      pointerMotes.length = pointerMoteCount;

      for (let i = 0; i < rippleCount; i += 1) {
        const ripple = ripples[i];
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, ${0.08 * ripple.force})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (pointerActive) {
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = ACCENT_FILL;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, pointer.down ? 48 : 12, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ACCENT.r}, ${ACCENT.g}, ${ACCENT.b}, ${pointer.down ? 0.15 : 0.08})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      const nextVignetteKey = `${width | 0}x${height | 0}`;
      if (!vignette || vignetteKey !== nextVignetteKey) {
        vignette = ctx.createRadialGradient(
          width / 2,
          height / 2,
          0.3 * width,
          width / 2,
          height / 2,
          0.85 * width,
        );
        vignette.addColorStop(0, "rgba(250, 250, 250, 0)");
        vignette.addColorStop(1, "rgba(250, 250, 250, 0.3)");
        vignetteKey = nextVignetteKey;
      }
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    }

    const avatar = new Image();
    avatar.decoding = "async";
    avatar.src = "/avatar.png";
    avatar.onload = () => {
      if (disposed) return;
      const sampleCanvas = document.createElement("canvas");
      const scale = SAMPLE_HEIGHT / avatar.height;
      const sampleWidth = Math.round(avatar.width * scale);
      sampleCanvas.width = sampleWidth;
      sampleCanvas.height = SAMPLE_HEIGHT;
      const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
      if (!sampleContext) return;
      // Nearest-neighbor keeps ink edges from bleeding into mid-gray AA samples.
      sampleContext.imageSmoothingEnabled = false;
      sampleContext.drawImage(avatar, 0, 0, sampleWidth, SAMPLE_HEIGHT);
      samplePixels = sampleContext.getImageData(0, 0, sampleWidth, SAMPLE_HEIGHT).data;
      sampleCols = sampleWidth;
      imageAspect = sampleWidth / SAMPLE_HEIGHT;
      backgroundMask = buildConnectedBackgroundMask(samplePixels, sampleWidth, SAMPLE_HEIGHT);
      const { imageHeight } = applyHeroMetrics();
      rebuildParticles(sampleStepForImage(imageHeight), false);
      imageLoaded = true;
      resumeTime = startTime = performance.now();
      startLoop();
    };

    function onMove(event: MouseEvent) {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }
    function onLeave() {
      pointer.x = -9999;
      pointer.y = -9999;
      pointer.down = false;
    }
    function onDown() {
      pointer.down = true;
    }
    function onUp() {
      pointer.down = false;
    }
    function onClick(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target) return;
      if (
        target.tagName === "A" ||
        target.closest("a") ||
        target.closest("button") ||
        target.closest('[role="dialog"]')
      ) {
        return;
      }
      ripples.push({ x: event.clientX, y: event.clientY, radius: 0, force: 8 });
      if (!matchMedia("(hover: hover)").matches) {
        setTimeout(() => {
          pointer.x = -9999;
          pointer.y = -9999;
        }, 50);
      }
    }
    function onTouchMove(event: TouchEvent) {
      if (event.touches.length) {
        pointer.x = event.touches[0].clientX;
        pointer.y = event.touches[0].clientY;
      }
    }
    function onTouchStart(event: TouchEvent) {
      if (event.touches.length) {
        pointer.x = event.touches[0].clientX;
        pointer.y = event.touches[0].clientY;
        pointer.down = true;
      }
    }
    function onTouchEnd(event: TouchEvent) {
      pointer.down = false;
      pointer.x = -9999;
      pointer.y = -9999;
      if (event.changedTouches.length) {
        const touch = event.changedTouches[0];
        const target = event.target as Element | null;
        if (target && target.tagName !== "A" && !target.closest("a")) {
          ripples.push({ x: touch.clientX, y: touch.clientY, radius: 0, force: 8 });
        }
      }
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        resumeTime = performance.now();
        startLoop();
        return;
      }
      stopLoop();
    }
    function onPageShow() {
      resumeTime = performance.now();
      startLoop();
    }

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseleave", onLeave);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("click", onClick);
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      disposed = true;
      stopLoop();
      rootStyle.removeProperty("--hero-top");
      rootStyle.removeProperty("--hero-size");
      rootStyle.removeProperty("--hero-gap");
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("click", onClick);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" style={{ backgroundColor: BACKGROUND }} />;
}
