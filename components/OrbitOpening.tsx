"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { OpeningSettings } from "@/lib/orbit-config";
import {
  cameraPlanes,
  cameraShot,
  openingPortraitMedia,
  planetPose,
  subjectMattes,
  clamp,
  ease,
  type CameraLayer,
  type CameraPlane,
} from "@/lib/opening-camera";
import { artUrl, artSet } from "@/lib/orbit-art";
import detailFrames from "@/public/opening/detail-frames.json";
import { icons } from "@/lib/site-icons";
import { OpeningPlate } from "./OpeningPlate";
import { SiteIcon } from "./SiteIcon";
import { SocialLinks } from "./SocialLinks";

const mattes = new Map<string, Promise<boolean>>();
function decodeMatte(key: string) {
  let result = mattes.get(key);
  if (!result) {
    const bitmap = new Image();
    bitmap.src = artUrl("/opening/masks/" + key + ".png");
    result = bitmap.decode().then(
      () => true,
      () => false,
    );
    mattes.set(key, result);
  }
  return result;
}

type Scenery = "sky" | "rear" | "detail";
type LoadStatus = "waiting" | "ready" | "failed";

function positionLayer(
  element: HTMLElement,
  plane: Pick<CameraPlane, "width" | "height">,
  pose: { x: number; y: number; scale: number },
) {
  const width = plane.width + "px",
    height = plane.height + "px";
  if (element.style.width !== width) element.style.width = width;
  if (element.style.height !== height) element.style.height = height;
  element.style.transform = "translate3d(" + pose.x + "px," + pose.y + "px,0) scale(" + pose.scale + ")";
}

function positionCrop(
  element: HTMLElement,
  plane: CameraPlane,
  pose: { x: number; y: number; scale: number },
  crop: { nativeFrame: number[]; bbox: number[] },
) {
  const [left, top, width, height] = crop.bbox;
  const px = plane.width / crop.nativeFrame[0],
    py = plane.height / crop.nativeFrame[1];
  positionLayer(
    element,
    { width: width * px, height: height * py },
    { x: pose.x + left * px * pose.scale, y: pose.y + top * py * pose.scale, scale: pose.scale },
  );
}
function detailSet(key: keyof typeof detailFrames) {
  return artSet(
    "/opening/" + key + "-",
    detailFrames[key].widths.map((w) => [w + ".webp", w]),
  );
}

function SceneryPicture({
  name,
  element,
  onResult,
}: {
  name: Scenery;
  element: RefObject<HTMLPictureElement | null>;
  onResult: (name: Scenery, status: LoadStatus, src: string) => void;
}) {
  const classes = {
    sky: "opening-environment opening-planet",
    rear: "opening-rear",
    detail: "opening-front-detail",
  };
  return (
    <picture className={classes[name]} ref={element} aria-hidden="true">
      {name === "sky" ? (
        <source
          type="image/webp"
          srcSet={artSet("/opening/earth-", [
            ["720.webp", 720],
            ["1280.webp", 1280],
            ["1920.webp", 1920],
            ["3072.webp", 3072],
          ])}
          sizes={`${openingPortraitMedia} 140vw, (max-aspect-ratio: 8/5) 180vh, 116vw`}
        />
      ) : name === "detail" ? (
        <source
          type="image/webp"
          media={openingPortraitMedia}
          srcSet={detailSet("front-phone-detail")}
          sizes="245vw"
        />
      ) : (
        <>
          <source
            type="image/webp"
            media={openingPortraitMedia}
            srcSet={detailSet("rear-phone-detail")}
            sizes="250vw"
          />
          <source type="image/webp" srcSet={detailSet("rear-wide-detail")} sizes="175vw" />
        </>
      )}
      <img
        loading="lazy"
        alt=""
        decoding="async"
        fetchPriority="low"
        onLoad={async (event) => {
          const image = event.currentTarget,
            src = image.currentSrc;
          try {
            await image.decode();
          } catch {
            if (!image.complete || !image.naturalWidth) return;
          }
          if (image.isConnected && image.currentSrc === src) onResult(name, "ready", src);
        }}
        onError={(event) => onResult(name, "failed", event.currentTarget.currentSrc)}
      />
    </picture>
  );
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
  const sky = useRef<HTMLPictureElement>(null),
    rear = useRef<HTMLPictureElement>(null);
  const phoneDetail = useRef<HTMLPictureElement>(null),
    detailDecodedAt = useRef(-Infinity);
  const [requestedDetail, setRequestedDetail] = useState(false);
  const contextPlate = useRef<HTMLDivElement>(null),
    layoutPoster = useRef<HTMLDivElement>(null);
  const urls = useRef<Record<CameraLayer, string>>({ near: "", mid: "", wide: "" });
  const scenery = useRef<Record<Scenery, { status: LoadStatus; src: string }>>({
    sky: { status: "waiting", src: "" },
    rear: { status: "waiting", src: "" },
    detail: { status: "waiting", src: "" },
  });
  const failed = useRef<Record<CameraLayer, string>>({ near: "", mid: "", wide: "" });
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
    const mast = document.querySelector<HTMLElement>(".site-mast");
    const portrait = matchMedia(openingPortraitMedia);
    const measuredPlanes = () =>
      cameraPlanes(
        frame.clientWidth,
        frame.clientHeight,
        portrait.matches,
        settings.landmarks,
        mast?.offsetHeight ?? 0,
      );
    const reduce = matchMedia("(prefers-reduced-motion: reduce)"),
      compact = matchMedia(compactCamera);
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
      }
    ).connection;
    const refs = { near, mid, wide };
    let holding = false,
      previousStill = "";
    let frameId = 0,
      lastTime = 0,
      display = 0,
      top = 0,
      travel = 1,
      requested = 0,
      skipMid = false;
    let midHandoff: number | null = null;
    let visible =
      root.getBoundingClientRect().bottom > 0 && root.getBoundingClientRect().top < innerHeight;
    let landscape = frame.clientWidth > frame.clientHeight;
    let lastPinned: number | null = null;
    let planes = measuredPlanes();
    let idle: ReturnType<typeof setTimeout>, compositionTimer: ReturnType<typeof setTimeout> | undefined;
    let maskMode = "",
      maskVersion = 0,
      maskStatus: LoadStatus = "waiting",
      bypass = false,
      recoverAt: number | null = null;
    function decoded(layer: CameraLayer) {
      return !rejected(layer) && urls.current[layer].includes("/opening/" + planes[layer].art + "-");
    }
    function rejected(layer: CameraLayer) {
      return failed.current[layer].includes("/opening/" + planes[layer].art + "-");
    }
    function endLayoutHold() {
      holding = false;
      frame.classList.remove("holding-layout");
    }
    function prepareMattes() {
      const mode = planes.near.art + (compact.matches ? "2" : "3");
      if (maskMode === mode) return;
      maskMode = mode;
      const layout = planes.wide.art === "phone-orbit" ? "phone" : "wide";
      if (!scenery.current.rear.src.includes("/rear-" + layout + "-"))
        scenery.current.rear = { status: "waiting", src: "" };
      const version = ++maskVersion;
      maskStatus = "waiting";
      if (!CSS.supports("mask-image", "url(/)")) {
        maskStatus = "failed";
        return;
      }
      const keys = [
        subjectMattes[planes.near.art],
        "front-" + planes.near.art,
        subjectMattes[planes.wide.art],
      ];
      if (!compact.matches) keys.push(subjectMattes.approach);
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
    function compositionStatus(): LoadStatus {
      const states = [maskStatus, scenery.current.sky.status, scenery.current.rear.status];
      if (states.includes("failed")) return "failed";
      // Overscan refines a working foreground. Its transfer never changes the
      // depth order or switches the already decoded globe to a flat exposure.
      return states.includes("waiting") ? "waiting" : "ready";
    }
    function boundCompositionWait() {
      if (compositionTimer || bypass || compositionStatus() !== "waiting") return;
      compositionTimer = setTimeout(() => {
        compositionTimer = undefined;
        if (visible && (scrollY - top) / travel > 0.01 && compositionStatus() === "waiting") {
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
        if (planes.near.art === "phone-window" && target < 0.89 && !phoneDetail.current)
          setRequestedDetail(true);
        prepare(target > 0.09 ? 2 : 1);
      }
      if (target < 0.005 && display < 0.01) {
        skipMid = false;
        bypass = false;
      }
      if (skipMid && decoded("mid")) {
        skipMid = false;
        if (!compact.matches && display > 0.001 && display < 0.999) midHandoff = time;
      }
      if (!compact.matches && target > 0.62 && !decoded("mid") && decoded("wide")) skipMid = true;
      const two = compact.matches || rejected("mid") || skipMid;
      const split = cameraShot(planes, 0, two, compact.matches).split;
      if (holding) {
        const wanted = cameraShot(planes, target, two, compact.matches);
        const required = [wanted.detail, wanted.exterior].filter((p) => p.opacity > 0.001);
        const settled = (layer: CameraLayer) => {
          const img = refs[layer].current?.querySelector("img");
          return (
            decoded(layer) &&
            img?.complete &&
            img.naturalWidth > 0 &&
            img.currentSrc === urls.current[layer]
          );
        };
        // A newly selected picture may still display the previous aspect ratio.
        // Keep the old complete exposure contained until the right candidates decode.
        if (required.some((p) => !settled(p.layer) && !rejected(p.layer))) {
          destination(target > 0.96);
          return;
        }
        if (required.some((p) => rejected(p.layer))) {
          const fallback = (["near", "mid", "wide"] as const).find(settled);
          if (!fallback) {
            destination(target > 0.96);
            return;
          }
          display = { near: 0, mid: split, wide: 1 }[fallback];
        }
        endLayoutHold();
      }
      let available = target;
      if (!two && !decoded("mid")) available = 0;
      if (!decoded("wide")) available = Math.min(available, two ? 0 : split);
      if (rejected("near")) {
        if (!two && decoded("mid")) available = Math.max(split, available);
        else if (decoded("wide")) available = 1;
      }
      const status = compositionStatus();
      const composited = status === "ready";
      if (composited && bypass) {
        bypass = false;
        if (display > 0.001 && display < 0.999) recoverAt = time;
      }
      if (!bypass && status === "waiting") {
        // Waiting for the actual photograph never spends the time reserved for its optional layers.
        if (available > display + 0.001) boundCompositionWait();
        available = Math.min(target, display);
      }
      const coverage = recoverAt === null ? 0 : 1 - ease(time - recoverAt, 0, 180);
      frame.classList.toggle("recovering-composition", coverage > 0);
      if (coverage > 0) frame.style.setProperty("--flat-coverage", String(coverage));
      else if (recoverAt !== null) {
        recoverAt = null;
        frame.style.removeProperty("--flat-coverage");
      }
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
      const shot = cameraShot(planes, display, two, compact.matches);
      const levelMix = midHandoff === null ? 1 : ease(time - midHandoff, 0, 180);
      if (levelMix === 1) midHandoff = null;
      const previousLevels =
        midHandoff === null ? null : cameraShot(planes, display, true, compact.matches);
      const nearest = shot.t < 0.5 ? shot.detail.layer : shot.exterior.layer;
      if (decoded(nearest)) previousStill = urls.current[nearest];
      // The first and last stops use the actual opaque painting, including the edge of the hull.
      const inTransit = composited && display > 0.001 && display < 0.999;
      // Real depth order: the complete rear span, the photographed globe, then the
      // foreground structure. The black space outside the photograph stays still.
      if (sky.current && rear.current) {
        sky.current.style.opacity = rear.current.style.opacity = inTransit ? "1" : "0";
        if (inTransit) {
          const disk = planetPose(planes, settings.planet, shot);
          const rearCrop =
            detailFrames[planes.wide.art === "phone-orbit" ? "rear-phone-detail" : "rear-wide-detail"];
          positionCrop(rear.current, planes.wide, shot.ring, rearCrop);
          positionLayer(sky.current, { width: disk.diameter, height: disk.diameter }, disk);
        }
      }
      // This registered overscan supplies the cheeks, sockets and sides of the
      // inhabited station outside the narrow opening photograph, at optical resolution.
      const showDetail =
        inTransit &&
        planes.near.art === "phone-window" &&
        shot.detail.layer === "near" &&
        scenery.current.detail.status === "ready";
      const detailMix = showDetail ? ease(time - detailDecodedAt.current, 0, 180) : 0;
      if (phoneDetail.current) {
        phoneDetail.current.style.opacity = String(shot.detail.opacity * detailMix);
        if (showDetail)
          positionCrop(
            phoneDetail.current,
            planes.near,
            shot.detail,
            detailFrames["front-phone-detail"],
          );
      }
      // Cover the feathered edges of the close exposure as it leaves the viewport.
      // Only metal is carried here; the moving globe always comes from one photograph.
      const plate = contextPlate.current;
      if (plate) {
        const alpha = inTransit && shot.detail.layer === "near" ? 1 - ease(display, 0.001, 0.12) : 0;
        plate.style.opacity = String(alpha);
        const src = urls.current.near;
        if (alpha > 0 && src) {
          const image = 'url("' + src + '")';
          if (plate.style.backgroundImage !== image) plate.style.backgroundImage = image;
          const matte = "front-" + planes.near.art;
          if (plate.dataset.matte !== matte) {
            plate.style.maskImage = 'url("' + artUrl("/opening/masks/" + matte + ".png") + '")';
            plate.dataset.matte = matte;
          }
          positionLayer(plate, planes.near, shot.detail);
        }
      }
      for (const name of ["wide", "mid", "near"] as const) {
        const el = refs[name].current;
        if (!el) continue;
        const current =
          name === shot.detail.layer ? shot.detail : name === shot.exterior.layer ? shot.exterior : null;
        const prior =
          previousLevels &&
          (name === previousLevels.detail.layer
            ? previousLevels.detail
            : name === previousLevels.exterior.layer
              ? previousLevels.exterior
              : null);
        const pose = current ?? prior;
        const weight = previousLevels
          ? (prior?.opacity ?? 0) * (1 - levelMix) + (current?.opacity ?? 0) * levelMix
          : (current?.opacity ?? 0);
        const alpha = !rejected(name) && (name === "near" || decoded(name)) ? weight : 0;
        el.style.opacity = String(alpha);
        if (!pose || alpha === 0) continue;
        const plane = planes[name];
        positionLayer(el, plane, pose);
        el.classList.toggle(
          "camera-detail",
          name === shot.detail.layer && shot.t > 0.004 && shot.t < 0.96,
        );
        el.classList.toggle("camera-cutout", inTransit);
        if (inTransit) {
          const matte = subjectMattes[plane.art];
          if (el.dataset.matte !== matte) {
            el.style.setProperty(
              "--subject-matte",
              'url("' + artUrl("/opening/masks/" + matte + ".png") + '")',
            );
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
      destination(target > 0.96);
      if (
        Math.abs(available - display) > 0.0001 ||
        coverage > 0 ||
        midHandoff !== null ||
        (showDetail && detailMix < 1)
      ) {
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
      const nextPlanes = measuredPlanes();
      const changingArt = planes.wide.art !== nextPlanes.wide.art;
      const preserve =
        (newLandscape !== landscape || changingArt) && visible && lastPinned !== null && !reduce.matches;
      landscape = newLandscape;
      top = root.getBoundingClientRect().top + scrollY;
      travel = Math.max(1, root.offsetHeight - frame.clientHeight);
      if (preserve) window.scrollTo(0, top + travel * lastPinned!);
      if (
        changingArt &&
        previousStill &&
        !reduce.matches &&
        layoutPoster.current
      ) {
        holding = true;
        layoutPoster.current.style.backgroundImage = 'url("' + previousStill + '")';
        frame.classList.add("holding-layout");
        skipMid = false;
        midHandoff = null;
      }
      planes = nextPlanes;
      setDesktop(!compact.matches);
      setInteractive(!reduce.matches);
      if (requested) prepareMattes();
      if (reduce.matches) {
        endLayoutHold();
        destination(true);
        display = 0;
      } else request();
    }
    function ahead() {
      if (
        requested ||
        !connection ||
        connection?.saveData ||
        /^(slow-)?2g$/.test(connection?.effectiveType || "") ||
        (typeof connection?.downlink === "number" && connection.downlink < 2.5)
      )
        return;
      clearTimeout(idle);
      idle = setTimeout(() => prepare(), 380);
    }
    const intent = () => {
      if (planes.near.art === "phone-window" && !reduce.matches && (scrollY - top) / travel < 0.89)
        setRequestedDetail(true);
      prepare();
    };
    wake.current = request;
    prime.current = intent;
    const size = new ResizeObserver(measure);
    size.observe(root);
    size.observe(frame);
    if (mast) size.observe(mast);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        measure();
        if (decoded("near")) ahead();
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
    failed.current[layer] = "";
    wake.current();
  };
  const broken = (layer: CameraLayer, src: string) => {
    failed.current[layer] = src;
    prime.current();
    wake.current();
  };
  const sceneryResult = (name: Scenery, status: LoadStatus, src: string) => {
    const layer = name === "sky" ? sky.current : name === "rear" ? rear.current : phoneDetail.current;
    const variant = matchMedia(openingPortraitMedia).matches ? "phone" : "wide";
    if (name === "rear" && src && !src.includes("/rear-" + variant + "-")) return;
    if (status === "failed" && scenery.current[name].status === "ready") return;
    if (status === "ready" && layer) layer.style.backgroundImage = 'url("' + src + '")';
    if (name === "detail" && status === "ready" && scenery.current.detail.status !== "ready")
      detailDecodedAt.current = performance.now();
    scenery.current[name] = { status, src };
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
          <>
            <SceneryPicture name="rear" element={rear} onResult={sceneryResult} />
            <SceneryPicture name="sky" element={sky} onResult={sceneryResult} />
          </>
        )}
        <div ref={contextPlate} className="opening-bookend" aria-hidden="true" />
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
        {requestedDetail && (
          <SceneryPicture name="detail" element={phoneDetail} onResult={sceneryResult} />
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
        <div
          ref={layoutPoster}
          className="opening-layout-poster"
          aria-hidden="true"
          onTransitionEnd={(event) => {
            if (!stage.current?.classList.contains("holding-layout"))
              event.currentTarget.style.backgroundImage = "";
          }}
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
