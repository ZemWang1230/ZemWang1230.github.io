"use client";
import { useEffect, useRef } from "react";

export function ArticleBody({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const announcement = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const timers = new Map<HTMLButtonElement, number>();
    const copy = async (event: MouseEvent) => {
      const button =
        event.target instanceof Element && event.target.closest<HTMLButtonElement>(".code-block-copy");
      if (!button || !root.contains(button)) return;
      const code = button.closest(".code-block")?.querySelector("pre");
      if (!code) return;
      let message = "已复制";
      try {
        await navigator.clipboard.writeText(code.textContent ?? "");
      } catch {
        if (!root.isConnected) return;
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(code);
          selection.removeAllRanges();
          selection.addRange(range);
          message = "代码已选中，可手动复制";
        } else message = "复制失败，请手动复制";
      }
      if (!root.isConnected) return;
      button.textContent = message;
      if (announcement.current) announcement.current.textContent = message;
      clearTimeout(timers.get(button));
      timers.set(
        button,
        window.setTimeout(() => {
          button.textContent = "复制";
          timers.delete(button);
        }, 1500),
      );
    };
    root.addEventListener("click", copy);
    return () => {
      root.removeEventListener("click", copy);
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, [html]);
  return (
    <>
      <div ref={ref} className="article-body" dangerouslySetInnerHTML={{ __html: html }} />
      <span className="visually-hidden" ref={announcement} role="status" />
    </>
  );
}
