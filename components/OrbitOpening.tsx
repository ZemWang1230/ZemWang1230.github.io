"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { OpeningSettings } from "@/lib/orbit-config";
import {
  cameraPlanes,
  cameraShot,
  planetPose,
  clamp,
  ease,
  type CameraLayer,
} from "@/lib/opening-camera";
import { icons } from "@/lib/site-icons";
import { OpeningPlate } from "./OpeningPlate";
import { SiteIcon } from "./SiteIcon";
import { SocialLinks } from "./SocialLinks";

const mattes = new Map<string, Promise<boolean>>();
function decodeMatte(key: string) {
  let result = mattes.get(key);
  if (!result) {
    const bitmap = new Image();
    bitmap.src = "/opening/masks/" + key + ".png";
    result = bitmap.decode().then(
      () => true,
      () => false,
    );
    mattes.set(key, result);
  }
  return result;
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
  const sky = useRef<HTMLPictureElement>(null);
  const contextPlate = useRef<HTMLDivElement>(null),
    extensions = useRef<HTMLDivElement>(null);
  const urls = useRef<Record<CameraLayer, string>>({ near: "", mid: "", wide: "" });
  const skyState = useRef<"waiting" | "ready" | "failed">("waiting");
  const ready = useRef<Record<CameraLayer, boolean>>({ near: false, mid: false, wide: false });
  const failed = useRef<Record<CameraLayer, boolean>>({ near: false, mid: false, wide: false });
  const wake = useRef<() => void>(() => {}),
    prime = useRef<() => void>(() => {});
  const [level, setLevel] = useState(0),
    [desktop, setDesktop] = useState(false),
    [interactive, setInteractive] = useState(false);
  const [end, setEnd] = useState(false);
  const wasAtEnd = useRef(false);

  useEffect(() => {
    const root = section.current!,
      frame = stage.current!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)"),
      compact = matchMedia(compactCamera);
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
      }
    ).connection;
    const refs = { near, mid, wide };
    let frameId = 0,
      lastTime = 0,
      display = 0,
      top = 0,
      travel = 1,
      requested = 0,
      skipMid = false;
    let visible =
      root.getBoundingClientRect().bottom > 0 && root.getBoundingClientRect().top < innerHeight;
    let landscape = frame.clientWidth > frame.clientHeight;
    let lastPinned: number | null = null;
    let planes = cameraPlanes(
      frame.clientWidth,
      frame.clientHeight,
      innerWidth <= 700,
      settings.landmarks,
    );
    let idle: ReturnType<typeof setTimeout>, compositionTimer: ReturnType<typeof setTimeout> | undefined;
    let maskMode = "",
      maskVersion = 0,
      maskStatus: "waiting" | "ready" | "failed" = "waiting",
      bypass = false;
    function prepareMattes() {
      const mode = planes.near.art + (compact.matches ? "2" : "3");
      if (maskMode === mode) return;
      maskMode = mode;
      const version = ++maskVersion;
      maskStatus = "waiting";
      if (!CSS.supports("mask-image", "url(/)")) {
        maskStatus = "failed";
        return;
      }
      const keys = [planes.near.art + "-edge", planes.wide.art, planes.wide.art + "-arms"];
      if (!compact.matches) keys.push("approach-edge", "approach-arms");
      Promise.all(keys.map(decodeMatte)).then((flags) => {
        if (version === maskVersion) {
          maskStatus = flags.every(Boolean) ? "ready" : "failed";
          request();
        }
      });
    }
    function prepare(next = 1) {
      if (next <= requested || reduce.matches || !visible || document.hidden) return;
      requested = next;
      setLevel(next);
      prepareMattes();
    }
    function boundCompositionWait() {
      if (compositionTimer || bypass || (maskStatus !== "waiting" && skyState.current !== "waiting"))
        return;
      compositionTimer = setTimeout(() => {
        compositionTimer = undefined;
        if (
          visible &&
          (scrollY - top) / travel > 0.01 &&
          (maskStatus === "waiting" || skyState.current === "waiting")
        ) {
          bypass = true;
          request();
        }
      }, 1800);
    }
    function destination(value: boolean) {
      if (value !== wasAtEnd.current) {
        wasAtEnd.current = value;
        setEnd(value);
      }
    }
    function paint(time: number) {
      frameId = 0;
      if (!visible || reduce.matches || document.hidden) {
        lastTime = 0;
        return;
      }
      const target = clamp((scrollY - top) / travel);
      lastPinned = scrollY >= top && scrollY <= top + travel + 1 ? target : null;
      if (target > 0.005) {
        prepare(target > 0.09 ? 2 : 1);
        boundCompositionWait();
      }
      if (target < 0.005 && display < 0.01) {
        skipMid = false;
        bypass = false;
      }
      if (target > 0.62 && !ready.current.mid && ready.current.wide) skipMid = true;
      const two = compact.matches || failed.current.mid || skipMid;
      const split = cameraShot(planes, 0, two).split;
      let available = target;
      if (!two && !ready.current.mid) available = 0;
      if (!ready.current.wide) available = Math.min(available, two ? 0 : split);
      if (failed.current.near) {
        if (!two && ready.current.mid) available = Math.max(split, available);
        else if (ready.current.wide) available = 1;
      }
      const composited = !bypass && maskStatus === "ready" && skyState.current === "ready";
      if (!bypass && maskStatus !== "failed" && skyState.current !== "failed" && !composited)
        available = Math.min(target, display);
      // Changing viewport or image candidate must not rewind the camera on its own.
      if (target >= display) available = Math.max(display, available);
      const dt = lastTime ? Math.min(time - lastTime, 32) : 16.7;
      const delta = available - display;
      // Small native movements are 1:1. Only a jump or a late decode needs a bounded catch-up.
      const limit = Math.min(0.019, dt * 0.00165);
      display += Math.abs(delta) <= limit ? delta : Math.sign(delta) * limit;
      if (target < 0.005 && display < 0.005) {
        skipMid = false;
        bypass = false;
      }
      const shot = cameraShot(planes, display, two);
      // The first and last stops use the actual opaque painting, including the edge of the hull.
      const inTransit = composited && display > 0.001 && display < 0.999;
      if (sky.current) {
        sky.current.style.opacity = inTransit ? "1" : "0";
        if (inTransit) {
          const bg = planetPose(planes, settings.planet, shot);
          sky.current.style.width = planes.wide.width + "px";
          sky.current.style.height = planes.wide.height + "px";
          sky.current.style.transform =
            "translate3d(" + bg.x + "px," + bg.y + "px,0) scale(" + bg.sx + "," + bg.sy + ")";
        }
      }
      // These small strips reuse the selected, already decoded image. Their alpha
      // textures are baked once; a scroll frame only moves or fades compositor layers.
      function extra(
        el: HTMLDivElement | null,
        pose: typeof shot.detail,
        opacity: number,
        mask?: string,
      ) {
        if (!el) return;
        const alpha = inTransit ? opacity : 0;
        el.style.opacity = String(alpha);
        const src = urls.current[pose.layer];
        if (alpha <= 0 || !src) return;
        const background = 'url("' + src + '")';
        if (el.style.backgroundImage !== background) el.style.backgroundImage = background;
        if (mask && el.dataset.matte !== mask) {
          el.style.maskImage = 'url("/opening/masks/' + mask + '.png")';
          el.dataset.matte = mask;
        }
        const plane = planes[pose.layer];
        el.style.width = plane.width + "px";
        el.style.height = plane.height + "px";
        el.style.transform =
          "translate3d(" + pose.x + "px," + pose.y + "px,0) scale(" + pose.scale + ")";
      }
      const start = shot.detail.layer === "near",
        finish = shot.exterior.layer === "wide";
      const nearContext = start ? 1 - ease(display, 0.001, 0.12) : 0;
      const farContext = finish ? ease(display, 0.935, 0.997) : 0;
      extra(
        contextPlate.current,
        nearContext > 0 ? shot.detail : shot.exterior,
        Math.max(nearContext, farContext),
      );
      extra(
        extensions.current,
        shot.exterior,
        ease(shot.t, 0, 0.16) * (1 - shot.handoff),
        planes[shot.exterior.layer].art + "-arms",
      );
      const boundary = frame.clientWidth * (1 - shot.handoff);
      for (const name of ["wide", "mid", "near"] as const) {
        const el = refs[name].current;
        if (!el) continue;
        const pose =
          name === shot.detail.layer ? shot.detail : name === shot.exterior.layer ? shot.exterior : null;
        const alpha =
          pose && !failed.current[name] && (name === "near" || ready.current[name]) ? pose.opacity : 0;
        el.style.opacity = String(alpha);
        if (!pose || alpha === 0) continue;
        const plane = planes[name];
        const width = plane.width + "px",
          height = plane.height + "px";
        if (el.style.width !== width) el.style.width = width;
        if (el.style.height !== height) el.style.height = height;
        el.style.transform =
          "translate3d(" + pose.x + "px," + pose.y + "px,0) scale(" + pose.scale + ")";
        let clip = "none";
        if (inTransit) {
          const local = 100 * clamp((boundary - pose.x) / (plane.width * pose.scale));
          if (name === shot.detail.layer && shot.handoff > 0) {
            clip = shot.handoff === 1 ? "inset(0 100% 0 0)" : "inset(0 " + (100 - local) + "% 0 0)";
          } else if (name === shot.exterior.layer && shot.handoff < 1) {
            clip = shot.handoff === 0 ? "inset(0 0 0 100%)" : "inset(0 0 0 " + local + "%)";
          }
        }
        if (el.style.clipPath !== clip) el.style.clipPath = clip;
        el.classList.toggle(
          "camera-detail",
          name === shot.detail.layer && shot.t > 0.004 && shot.t < 0.96,
        );
        el.classList.toggle("camera-cutout", inTransit);
        if (inTransit) {
          const matte = plane.art + (name === "wide" ? "" : "-edge");
          if (el.dataset.matte !== matte) {
            el.style.setProperty("--subject-matte", 'url("/opening/masks/' + matte + '.png")');
            el.dataset.matte = matte;
          }
        }
      }
      if (title.current) {
        const fade = ease(display, 0.045, 0.36);
        title.current.style.opacity = String(1 - fade);
        title.current.style.transform = "translateY(" + -21 * fade + "px)";
      }
      if (rail.current) rail.current.style.transform = "scaleX(" + display + ")";
      destination(target > 0.96 && (display > 0.94 || failed.current.wide));
      if (Math.abs(available - display) > 0.0001) {
        lastTime = time;
        frameId = requestAnimationFrame(paint);
      } else lastTime = 0;
    }
    function request() {
      if (!frameId && visible && !document.hidden) frameId = requestAnimationFrame(paint);
    }
    function measure() {
      if (!frame.clientWidth || !frame.clientHeight) return;
      const newLandscape = frame.clientWidth > frame.clientHeight;
      const preserve = newLandscape !== landscape && visible && lastPinned !== null && !reduce.matches;
      landscape = newLandscape;
      top = root.getBoundingClientRect().top + scrollY;
      travel = Math.max(1, root.offsetHeight - frame.clientHeight);
      if (preserve) window.scrollTo(0, top + travel * lastPinned!);
      planes = cameraPlanes(
        frame.clientWidth,
        frame.clientHeight,
        innerWidth <= 700,
        settings.landmarks,
      );
      setDesktop(!compact.matches);
      setInteractive(!reduce.matches);
      if (requested) prepareMattes();
      if (reduce.matches) {
        destination(true);
        display = 0;
      } else request();
    }
    function ahead() {
      if (
        requested ||
        connection?.saveData ||
        /^(slow-)?2g$/.test(connection?.effectiveType || "") ||
        (typeof connection?.downlink === "number" && connection.downlink < 2.5)
      )
        return;
      clearTimeout(idle);
      idle = setTimeout(() => prepare(), 380);
    }
    const intent = () => prepare();
    wake.current = request;
    prime.current = intent;
    const size = new ResizeObserver(measure);
    size.observe(root);
    size.observe(frame);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        measure();
        if (ready.current.near) ahead();
      } else {
        cancelAnimationFrame(frameId);
        frameId = 0;
        lastTime = 0;
      }
    });
    visibility.observe(root);
    const image = near.current?.querySelector("img");
    if (image?.complete && image.naturalWidth) {
      // On a cache hit the server-rendered image may finish before React binds onLoad.
      urls.current.near = image.currentSrc;
      ready.current.near = true;
      ahead();
    }
    image?.addEventListener("load", ahead);
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("pageshow", measure);
    root.addEventListener("wheel", intent, { passive: true });
    root.addEventListener("touchstart", intent, { passive: true });
    document.addEventListener("visibilitychange", measure);
    compact.addEventListener("change", measure);
    reduce.addEventListener("change", measure);
    measure();
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(idle);
      clearTimeout(compositionTimer);
      maskVersion++;
      size.disconnect();
      visibility.disconnect();
      image?.removeEventListener("load", ahead);
      window.removeEventListener("scroll", request);
      window.removeEventListener("pageshow", measure);
      root.removeEventListener("wheel", intent);
      root.removeEventListener("touchstart", intent);
      document.removeEventListener("visibilitychange", measure);
      compact.removeEventListener("change", measure);
      reduce.removeEventListener("change", measure);
      wake.current = () => {};
      prime.current = () => {};
    };
  }, [settings]);

  const loaded = (layer: CameraLayer, src: string) => {
    urls.current[layer] = src;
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
        {level > 0 && (
          <picture className="opening-environment" ref={sky} aria-hidden="true">
            <source
              media="(max-width: 700px)"
              srcSet="/opening/sky-phone-720.webp 720w, /opening/sky-phone-full.webp 1344w"
              sizes="100vw"
            />
            <img
              src="/opening/sky-wide-720.webp"
              srcSet="/opening/sky-wide-720.webp 720w, /opening/sky-wide-full.webp 2880w"
              sizes="100vw"
              alt=""
              decoding="async"
              fetchPriority="low"
              onLoad={async (event) => {
                const img = event.currentTarget,
                  src = img.currentSrc;
                try {
                  await img.decode();
                } catch {
                  if (!img.naturalWidth) return;
                }
                if (img.isConnected && src === img.currentSrc) {
                  skyState.current = "ready";
                  wake.current();
                }
              }}
              onError={() => {
                skyState.current = "failed";
                wake.current();
              }}
            />
          </picture>
        )}
        <div ref={contextPlate} className="opening-bookend" aria-hidden="true" />
        <div ref={extensions} className="opening-extensions" aria-hidden="true" />
        {level > 0 && (!desktop || level > 1) && (
          <OpeningPlate
            layer="wide"
            element={wide}
            scene="orbit"
            portrait="phone-orbit"
            onReady={loaded}
            onFailed={broken}
          />
        )}
        {level > 0 && desktop && (
          <OpeningPlate layer="mid" element={mid} scene="approach" onReady={loaded} onFailed={broken} />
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
            href={interactive && !end ? "#ring-reveal" : "#current-role"}
            onClick={(event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return;
              const destination = document.getElementById(
                interactive && !end ? "ring-reveal" : "current-role",
              );
              if (!destination) return;
              event.preventDefault();
              prime.current();
              if (end || !interactive) {
                document.getElementById("experience-title")?.focus({ preventScroll: true });
              }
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
