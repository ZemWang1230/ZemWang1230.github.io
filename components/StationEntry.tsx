"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { icons } from "@/lib/site-icons";
import { SiteIcon } from "./SiteIcon";

const handoffKey = "zem-home-station";
export function takeHomeOrigin(station: string) {
  try {
    const handoff = sessionStorage.getItem(handoffKey);
    sessionStorage.removeItem(handoffKey);
    if (!handoff) return null;
    const [id, stamp] = handoff.split("|");
    const age = Date.now() - Number(stamp);
    return id === station && age >= 0 && age < 120000 ? id : null;
  } catch {
    // Browsers with storage disabled can still use the same-origin referrer and native Back.
    return null;
  }
}
function warmMapRoute() {
  if (
    document.getElementById("orbital-map-document") ||
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  )
    return;
  const hint = document.createElement("link");
  hint.id = "orbital-map-document";
  hint.rel = "prefetch";
  hint.href = "/experience/";
  document.head.append(hint);
}

export function HomePosition() {
  useLayoutEffect(() => {
    let frame = 0;
    function consumeDeparture() {
      const state = { ...history.state };
      delete state.orbitalHome;
      delete state.orbitalHomeLink;
      history.replaceState(state, "");
    }
    function restore() {
      const departure = history.state?.orbitalHomeLink;
      if (
        departure &&
        departure.hash === location.hash &&
        typeof departure.href === "string" &&
        Number.isFinite(departure.inset)
      ) {
        const anchor = Array.from(
          document.querySelectorAll<HTMLAnchorElement>(".home-articles a, .role-detail a"),
        ).find((a) => a.href === departure.href);
        if (anchor) {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            window.scrollTo(0, scrollY + anchor.getBoundingClientRect().top - departure.inset);
            anchor.focus({ preventScroll: true });
            consumeDeparture();
          });
          return;
        }
      }
      const saved = history.state?.orbitalHome;
      if (
        !saved ||
        typeof saved.offset !== "number" ||
        !Number.isFinite(saved.offset) ||
        location.hash !== `#project-${saved.id}`
      )
        return;
      const stop = document.getElementById(`project-${saved.id}`);
      if (!stop) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const offset = Math.max(-innerHeight * 0.8, Math.min(stop.offsetHeight - 44, saved.offset));
        window.scrollTo(0, stop.getBoundingClientRect().top + scrollY + offset);
        stop.querySelector<HTMLElement>(".station-entry")?.focus({ preventScroll: true });
        consumeDeparture();
      });
    }
    const rememberLink = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const anchor =
        event.target instanceof Element &&
        event.target.closest<HTMLAnchorElement>(
          ".home-articles .article-item, .writing-head a, .role-detail a",
        );
      if (anchor)
        history.replaceState(
          {
            ...history.state,
            orbitalHomeLink: {
              href: anchor.href,
              inset: anchor.getBoundingClientRect().top,
              hash: location.hash,
            },
          },
          "",
        );
    };
    const resumeNativeScroll = () => {
      if (scrollY > 2 && history.scrollRestoration === "manual") history.scrollRestoration = "auto";
    };
    restore();
    window.addEventListener("scroll", resumeNativeScroll, { passive: true });
    document.addEventListener("click", rememberLink, true);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("scroll", resumeNativeScroll);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("click", rememberLink, true);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}

export function StationEntry({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <a
      onPointerEnter={warmMapRoute}
      onFocus={warmMapRoute}
      className={children ? "station-image-entry" : "station-entry"}
      href={`/experience/#${id}`}
      tabIndex={children ? -1 : undefined}
      aria-label={children ? `Explore ${title} from the port` : `Enter ${title} station`}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        const stop = document.getElementById(`project-${id}`);
        try {
          sessionStorage.setItem(handoffKey, id + "|" + Date.now());
        } catch {
          /* Native history and referrer remain available. */
        }
        if (stop)
          history.replaceState(
            {
              ...history.state,
              orbitalHomeLink: null,
              orbitalHome: { id, offset: -stop.getBoundingClientRect().top },
            },
            "",
            `#project-${id}`,
          );
      }}
    >
      {children ?? (
        <>
          Enter station <SiteIcon icon={icons.enter} size={17} />
        </>
      )}
    </a>
  );
}
