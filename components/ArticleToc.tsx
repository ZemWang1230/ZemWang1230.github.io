"use client";

import { useEffect, useState } from "react";
import type { ArticleHeading } from "@/lib/articles";

export function ArticleToc({ headings }: { headings: ArticleHeading[] }) {
  const [activeId, setActiveId] = useState(headings[0]?.id ?? "");

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".content-shell");
    const headingsInView = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => !!el);
    if (!shell || !headingsInView.length) return;
    const root = shell,
      mast = document.querySelector(".site-mast"),
      article = document.querySelector(".article-detail");
    let offsets: number[] = [],
      line = 0,
      frame = 0,
      disposed = false,
      dirty = true,
      current = "";
    function update() {
      frame = 0;
      if (dirty) {
        dirty = false;
        const origin = root.scrollTop - root.getBoundingClientRect().top;
        offsets = headingsInView.map((el) => el.getBoundingClientRect().top + origin);
        line = (mast?.getBoundingClientRect().height ?? 64) + 24;
      }
      const readingLine = root.scrollTop + line + 1;
      let low = 0,
        high = offsets.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (offsets[middle] <= readingLine) low = middle + 1;
        else high = middle;
      }
      const bottom = root.scrollHeight - root.clientHeight - root.scrollTop <= 1;
      const id = headingsInView[bottom ? headingsInView.length - 1 : Math.max(0, low - 1)].id;
      if (id !== current) {
        current = id;
        setActiveId(id);
      }
    }
    const request = () => {
      if (!disposed && !frame) frame = requestAnimationFrame(update);
    };
    const measure = () => {
      dirty = true;
      request();
    };
    const size = new ResizeObserver(measure);
    size.observe(root);
    if (mast) size.observe(mast);
    if (article) size.observe(article);
    root.addEventListener("scroll", request, { passive: true });
    root.addEventListener("load", measure, true);
    document.fonts.ready.then(() => {
      if (!disposed) measure();
    });
    update();
    return () => {
      disposed = true;
      size.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener("scroll", request);
      root.removeEventListener("load", measure, true);
    };
  }, [headings]);

  if (headings.length === 0) return null;

  const list = (
    <ol>
      {headings.map((heading) => (
        <li
          key={heading.id}
          className={`is-h${heading.level}${activeId === heading.id ? " is-active" : ""}`}
        >
          <a
            href={`#${encodeURIComponent(heading.id)}`}
            onClick={(event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
                return;
              event.currentTarget.closest("details")?.removeAttribute("open");
              setActiveId(heading.id);
              const target = document.getElementById(heading.id);
              if (target) {
                target.tabIndex = -1;
                target.focus({ preventScroll: true });
              }
            }}
            aria-current={activeId === heading.id ? "location" : undefined}
          >
            {heading.text}
          </a>
        </li>
      ))}
    </ol>
  );
  return (
    <>
      <nav className="article-toc" aria-label="On this page">
        <p className="article-toc-label">On this page</p>
        {list}
      </nav>
      <details className="mobile-toc">
        <summary>On this page</summary>
        <nav aria-label="Article sections">{list}</nav>
      </details>
    </>
  );
}
