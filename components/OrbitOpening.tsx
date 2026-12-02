"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { OpeningSettings } from "@/lib/orbit-config";
import { icons } from "@/lib/site-icons";
import { OrbitPicture } from "./OrbitPicture";
import { SiteIcon } from "./SiteIcon";
import { SocialLinks } from "./SocialLinks";

function between(value: number, start: number, end: number) {
  const p = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return p * p * (3 - 2 * p);
}

export function OrbitOpening({ settings }: { settings: OpeningSettings }) {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const ready = useRef({ middle: false, wide: false });
  const schedule = useRef<() => void>(() => {});
  const [approaching, setApproaching] = useState(false);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const root = section.current!;
    const frame = stage.current!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    // A rotated handset keeps the two-beat camera path while using the wide painting.
    const phone = matchMedia(
      "(max-width: 700px), (pointer: coarse) and (hover: none) and (max-height: 500px)",
    );
    let raf = 0;
    function paint() {
      raf = 0;
      if (reduce.matches) return;
      const rect = root.getBoundingClientRect();
      const travel = rect.height - frame.clientHeight;
      const progress = Math.max(0, Math.min(1, -rect.top / Math.max(1, travel)));
      if (progress > 0.015 && rect.bottom > 0) setApproaching(true);
      const middle = !phone.matches && ready.current.middle ? between(progress, 0.09, 0.43) : 0;
      const far = ready.current.wide ? between(progress, phone.matches ? 0.15 : 0.32, 0.91) : 0;
      frame.style.setProperty("--near-alpha", String(1 - Math.max(middle, far)));
      frame.style.setProperty("--mid-alpha", String(middle * (1 - far)));
      frame.style.setProperty("--near-scale", String(1.24 - 0.24 * between(progress, 0, 0.48)));
      frame.style.setProperty("--mid-scale", String(1.6 - 0.6 * between(progress, 0.06, 0.79)));
      frame.style.setProperty("--wide-scale", String(1.85 - 0.85 * between(progress, 0.27, 1)));
      frame.style.setProperty("--title-alpha", String(1 - between(progress, 0.08, 0.55)));
      frame.style.setProperty("--title-rise", `${-38 * between(progress, 0, 0.6)}px`);
      frame.style.setProperty("--progress", String(progress));
    }
    const request = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const screenChanged = () => {
      setDesktop(!phone.matches);
      request();
    };
    schedule.current = request;
    const observer = new ResizeObserver(request);
    observer.observe(root);
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("pageshow", request);
    reduce.addEventListener("change", request);
    phone.addEventListener("change", screenChanged);
    screenChanged();
    paint();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", request);
      window.removeEventListener("pageshow", request);
      reduce.removeEventListener("change", request);
      phone.removeEventListener("change", screenChanged);
      cancelAnimationFrame(raf);
      schedule.current = () => {};
    };
  }, []);

  function decoded(layer: "middle" | "wide") {
    ready.current[layer] = true;
    schedule.current();
  }

  return (
    <section
      className="orbit-opening"
      ref={section}
      aria-label="Orbital ring"
      style={
        {
          "--desktop-travel": `${settings.desktopTravel * 100}svh`,
          "--phone-travel": `${settings.mobileTravel * 100}svh`,
        } as CSSProperties
      }
    >
      <div className="opening-frame" ref={stage}>
        {approaching && (
          <>
            <OrbitPicture
              scene="ring"
              portrait="ring-portrait"
              className="opening-wide"
              onLoad={() => decoded("wide")}
            />
            {desktop && (
              <OrbitPicture
                scene="luxrwa-port"
                className="opening-mid"
                onLoad={() => decoded("middle")}
              />
            )}
          </>
        )}
        <OrbitPicture
          scene="hull"
          portrait="hull-portrait"
          reducedScene="ring"
          className="opening-near"
          priority
        />
        <div className="opening-scrim" />
        <div className="opening-identity">
          <h1>Zem Wang</h1>
          <p>Developer</p>
        </div>
        <div className="opening-foot">
          <a className="scroll-cue" href="#current-role">
            <SiteIcon icon={icons.down} size={18} /> Scroll to explore
          </a>
          <SocialLinks />
        </div>
        <div className="opening-progress" aria-hidden="true" />
      </div>
    </section>
  );
}
