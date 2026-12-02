"use client";

import { useLayoutEffect } from "react";
import { icons } from "@/lib/site-icons";
import { SiteIcon } from "./SiteIcon";

export function HomePosition() {
  useLayoutEffect(() => {
    let frame = 0;
    function restore() {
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
      });
    }
    restore();
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}

export function StationEntry({ id, title }: { id: string; title: string }) {
  return (
    <a
      className="station-entry"
      href={`/experience/#${id}`}
      aria-label={`Enter ${title} station`}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        const stop = document.getElementById(`project-${id}`);
        if (stop)
          history.replaceState(
            { ...history.state, orbitalHome: { id, offset: -stop.getBoundingClientRect().top } },
            "",
            `#project-${id}`,
          );
      }}
    >
      Enter station <SiteIcon icon={icons.enter} size={17} />
    </a>
  );
}
