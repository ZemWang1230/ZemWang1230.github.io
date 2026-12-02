"use client";

import { useEffect, useState, type RefObject } from "react";
import { SiteIcon } from "@/components/SiteIcon";
import { icons } from "@/lib/site-icons";

export function ScrollToTop({ targetRef }: { targetRef: RefObject<HTMLElement | null> }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;

    const onScroll = () => {
      setVisible(target.scrollTop > 240);
    };

    onScroll();
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, [targetRef]);

  return (
    <button
      type="button"
      className={`scroll-top${visible ? " is-visible" : ""}`}
      aria-label="Scroll to top"
      tabIndex={visible ? 0 : -1}
      onClick={() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
        targetRef.current?.querySelector<HTMLElement>(".reading-title")?.focus({ preventScroll: true });
        const scroller = targetRef.current;
        if (scroller) scroller.scrollTo({ top: 0, behavior: reduced || scroller.scrollTop > scroller.clientHeight * 2 ? "instant" : "smooth" });
      }}
    >
      <SiteIcon icon={icons.scrollTop} size={22} />
    </button>
  );
}
