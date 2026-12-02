"use client";

import { useLayoutEffect, type RefObject } from "react";
import { usePathname } from "next/navigation";

// Next restores window scroll. Articles and their indexes scroll inside their own shell.
export function useReadingPosition(ref: RefObject<HTMLDivElement | null>) {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const shell = ref.current;
    if (!shell) return;
    const path = location.pathname + location.search;
    let timer: ReturnType<typeof setTimeout>;
    let frame = 0;
    let link: string | null = null;
    function save() {
      if (!shell || location.pathname + location.search !== path) return;
      const position = { path, hash: location.hash, top: shell.scrollTop, link };
      const previous = history.state?.orbitalReading;
      if (
        previous?.path === path &&
        previous.hash === position.hash &&
        previous.top === position.top &&
        previous.link === link
      )
        return;
      history.replaceState({ ...history.state, orbitalReading: position }, "");
    }
    function restore() {
      const saved = history.state?.orbitalReading;
      if (!shell || saved?.path !== path || saved.hash !== location.hash || !Number.isFinite(saved.top))
        return;
      const apply = () => {
        shell.scrollTop = saved.top;
        if (typeof saved.link === "string" && !document.querySelector("dialog[open]")) {
          Array.from(shell.querySelectorAll<HTMLAnchorElement>(".content-main a[href]"))
            .find((a) => a.href === saved.link)
            ?.focus({ preventScroll: true });
        }
      };
      apply();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    }
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 150);
    };
    const leaving = (event: MouseEvent) => {
      const element =
        event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !element ||
        event.button ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        element.target === "_blank"
      )
        return;
      link = element.href;
      save();
    };
    restore();
    shell.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", leaving, true);
    window.addEventListener("pagehide", save);
    window.addEventListener("pageshow", restore);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      shell.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", leaving, true);
      window.removeEventListener("pagehide", save);
      window.removeEventListener("pageshow", restore);
    };
  }, [ref, pathname]);
}
