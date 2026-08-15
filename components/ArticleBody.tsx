"use client";

import { useEffect, useRef } from "react";

export function ArticleBody({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const timers = new Map<HTMLButtonElement, number>();

    const onClick = async (event: MouseEvent) => {
      const button = (event.target as HTMLElement | null)?.closest(".code-block-copy");
      if (!(button instanceof HTMLButtonElement) || !root.contains(button)) return;
      const text = button.closest(".code-block")?.querySelector("pre")?.textContent ?? "";
      const previous = timers.get(button);
      if (previous) window.clearTimeout(previous);
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "已复制";
      } catch {
        button.textContent = "复制失败";
      }
      timers.set(
        button,
        window.setTimeout(() => {
          button.textContent = "复制";
          timers.delete(button);
        }, 1500),
      );
    };

    root.addEventListener("click", onClick);
    return () => {
      root.removeEventListener("click", onClick);
      for (const id of timers.values()) window.clearTimeout(id);
    };
  }, [html]);

  return <div ref={ref} className="article-body" dangerouslySetInnerHTML={{ __html: html }} />;
}
