"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { OpeningSettings } from "@/lib/orbit-config";
import { icons } from "@/lib/site-icons";
import { OpeningPlate, type CameraLayer } from "./OpeningPlate";
import { SiteIcon } from "./SiteIcon";
import { SocialLinks } from "./SocialLinks";

const clamp = (number: number, min = 0, max = 1) => Math.min(max, Math.max(min, number));
function ease(value: number, start: number, end: number) {
  const p = clamp((value - start) / (end - start));
  return p * p * (3 - 2 * p);
}
const compactCamera = "(max-width: 700px), (pointer: coarse) and (hover: none) and (max-height: 500px)";

export function OrbitOpening({ settings }: { settings: OpeningSettings }) {
  const section = useRef<HTMLElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const near = useRef<HTMLPictureElement>(null),
    mid = useRef<HTMLPictureElement>(null),
    wide = useRef<HTMLPictureElement>(null);
  const title = useRef<HTMLDivElement>(null),
    rail = useRef<HTMLDivElement>(null);
  const ready = useRef<Record<CameraLayer, boolean>>({ near: false, mid: false, wide: false });
  const failed = useRef<Record<CameraLayer, boolean>>({ near: false, mid: false, wide: false });
  const wake = useRef<() => void>(() => {});
  const prime = useRef<() => void>(() => {});
  const [prepared, setPrepared] = useState(false),
    [desktop, setDesktop] = useState(false);
  const [end, setEnd] = useState(false);
  const atEnd = useRef(false);

  useEffect(() => {
    const root = section.current!,
      frame = stage.current!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)"),
      compact = matchMedia(compactCamera);
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    let requested = false,
      visible = true,
      frameId = 0,
      lastTime = 0,
      display = 0,
      top = 0,
      travel = 1;
    let idle: ReturnType<typeof setTimeout>;
    function prepare() {
      if (requested || reduce.matches || !visible) return;
      requested = true;
      setPrepared(true);
    }
    function setDestination(isEnd: boolean) {
      if (atEnd.current !== isEnd) {
        atEnd.current = isEnd;
        setEnd(isEnd);
      }
    }
    function paint(time: number) {
      frameId = 0;
      if (!visible || reduce.matches || document.hidden) {
        lastTime = 0;
        return;
      }
      const target = clamp((scrollY - top) / travel);
      if (target > 0.005) prepare();
      const two = compact.matches || failed.current.mid;
      const first = two ? 0.32 : 0.22,
        second = 0.64;
      let available = target;
      if (!two && !ready.current.mid) available = Math.min(available, first);
      if (!ready.current.wide) available = Math.min(available, two ? first : second);
      if (failed.current.near && ready.current.wide) available = 1;
      const dt = lastTime ? Math.min(35, time - lastTime) : 16.7;
      lastTime = time;
      // Follow ordinary scroll directly. Catch up across decoded frames instead of flashing on a late load.
      const step = Math.min(0.025, dt * 0.0017);
      display += clamp(available - display, -step, step);
      const n = 1 - ease(display, first, two ? 0.72 : 0.46);
      const m = two ? 0 : 1 - ease(display, second, 0.9);
      if (near.current) {
        near.current.style.opacity = String(failed.current.near ? 0 : n);
        near.current.style.transform =
          "scale(" + (1.035 - 0.035 * ease(display, 0, two ? 0.72 : 0.46)) + ")";
      }
      if (mid.current) {
        mid.current.style.opacity = String(ready.current.mid ? m : 0);
        mid.current.style.transform = "scale(" + (1.1 - 0.1 * ease(display, 0.16, 0.9)) + ")";
      }
      if (wide.current) {
        wide.current.style.opacity = ready.current.wide ? "1" : "0";
        wide.current.style.transform =
          "scale(" + (1.11 - 0.11 * ease(display, two ? 0.3 : 0.56, 1)) + ")";
      }
      if (title.current) {
        const fade = ease(display, 0.08, 0.51);
        title.current.style.opacity = String(1 - fade);
        title.current.style.transform = "translateY(" + -25 * fade + "px)";
      }
      if (rail.current) rail.current.style.transform = "scaleX(" + display + ")";
      setDestination(target > 0.95);
      if (Math.abs(available - display) > 0.0001) frameId = requestAnimationFrame(paint);
      else lastTime = 0;
    }
    function request() {
      if (!frameId && visible && !document.hidden) frameId = requestAnimationFrame(paint);
    }
    function measure() {
      top = root.getBoundingClientRect().top + scrollY;
      travel = Math.max(1, root.offsetHeight - frame.clientHeight);
      setDesktop(!compact.matches);
      setDestination(reduce.matches || (scrollY - top) / travel > 0.95);
      request();
    }
    wake.current = request;
    prime.current = prepare;
    const size = new ResizeObserver(measure);
    size.observe(root);
    size.observe(frame);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        measure();
        if (ready.current.near) planAhead();
      } else {
        cancelAnimationFrame(frameId);
        frameId = 0;
        lastTime = 0;
      }
    });
    visibility.observe(root);
    function planAhead() {
      if (requested || connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType || ""))
        return;
      clearTimeout(idle);
      idle = setTimeout(prepare, 220);
    }
    const currentNear = near.current?.querySelector("img");
    if (currentNear?.complete && currentNear.naturalWidth) planAhead();
    currentNear?.addEventListener("load", planAhead);
    window.addEventListener("scroll", request, { passive: true });
    root.addEventListener("touchstart", prepare, { passive: true });
    root.addEventListener("wheel", prepare, { passive: true });
    window.addEventListener("pageshow", measure);
    document.addEventListener("visibilitychange", measure);
    compact.addEventListener("change", measure);
    reduce.addEventListener("change", measure);
    measure();
    return () => {
      clearTimeout(idle);
      cancelAnimationFrame(frameId);
      size.disconnect();
      visibility.disconnect();
      currentNear?.removeEventListener("load", planAhead);
      window.removeEventListener("scroll", request);
      root.removeEventListener("wheel", prepare);
      root.removeEventListener("touchstart", prepare);
      window.removeEventListener("pageshow", measure);
      document.removeEventListener("visibilitychange", measure);
      compact.removeEventListener("change", measure);
      reduce.removeEventListener("change", measure);
      wake.current = () => {};
      prime.current = () => {};
    };
  }, []);

  const loaded = (layer: CameraLayer) => {
    ready.current[layer] = true;
    failed.current[layer] = false;
    wake.current();
  };
  const broken = (layer: CameraLayer) => {
    failed.current[layer] = true;
    ready.current[layer] = false;
    prime.current();
    wake.current();
  };
  return (
    <section
      className="orbit-opening"
      ref={section}
      aria-label="Orbital ring"
      style={
        {
          "--desktop-travel": settings.desktopTravel * 100 + "svh",
          "--phone-travel": settings.mobileTravel * 100 + "svh",
        } as CSSProperties
      }
    >
      <span id="ring-reveal" className="reveal-destination" aria-hidden="true" />
      <div className="opening-frame" ref={stage}>
        {prepared && (
          <>
            <OpeningPlate
              layer="wide"
              element={wide}
              scene="orbit"
              portrait="phone-orbit"
              onReady={loaded}
              onFailed={broken}
            />
            {desktop && (
              <OpeningPlate
                layer="mid"
                element={mid}
                scene="approach"
                onReady={loaded}
                onFailed={broken}
              />
            )}
          </>
        )}
        <OpeningPlate
          layer="near"
          element={near}
          scene="window"
          portrait="phone-window"
          priority
          onReady={loaded}
          onFailed={broken}
        />
        <div className="opening-scrim" />
        <div ref={title} className="opening-identity">
          <h1>Zem Wang</h1>
          <p>Developer</p>
        </div>
        <div className="opening-foot">
          <a
            className="scroll-cue"
            href={end ? "#current-role" : "#ring-reveal"}
            onClick={(event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return;
              const destination = document.getElementById(end ? "current-role" : "ring-reveal");
              if (!destination) return;
              event.preventDefault();
              prime.current();
              destination.scrollIntoView({
                block: "start",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
              });
            }}
          >
            <SiteIcon icon={icons.down} size={18} />
            {end ? "Continue to experience" : "Explore the ring"}
          </a>
          <SocialLinks />
        </div>
        <div ref={rail} className="opening-progress" aria-hidden="true" />
      </div>
    </section>
  );
}
