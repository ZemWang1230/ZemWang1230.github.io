"use client";

import { useEffect, useState } from "react";
import type { ArticleHeading } from "@/lib/articles";

export function ArticleToc({ headings }: { headings: ArticleHeading[] }) {
  const [activeId, setActiveId] = useState(headings[0]?.id ?? "");

  useEffect(() => {
    if (headings.length === 0) return;

    const root = document.querySelector(".content-shell");
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => element !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const id = visible[0]?.target.id;
        if (id) setActiveId(id);
      },
      {
        root,
        rootMargin: "-88px 0px -55% 0px",
        threshold: 0,
      },
    );

    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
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
              event.currentTarget.closest("details")?.removeAttribute("open");
              setActiveId(heading.id);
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
