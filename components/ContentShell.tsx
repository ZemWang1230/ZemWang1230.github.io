"use client";

import { useRef, type ReactNode } from "react";
import { ScrollToTop } from "@/components/ScrollToTop";
import { SiteDrawer } from "@/components/SiteDrawer";

export function ContentShell({
  title,
  titleAs = "h1",
  parent,
  children,
}: {
  title?: string;
  titleAs?: "h1" | "p";
  parent?: { label: string; href: string };
  children: ReactNode;
}) {
  const shellRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={shellRef} className="content-shell">
      <SiteDrawer title={title} titleAs={titleAs} parent={parent} floating />
      <main className="content-main">
        {children}
      </main>
      <ScrollToTop targetRef={shellRef} />
    </div>
  );
}
