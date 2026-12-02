"use client";

import { useRef, type ReactNode } from "react";
import Link from "next/link";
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
  const Title = titleAs;

  return (
    <div ref={shellRef} className="content-shell">
      <SiteDrawer />
      <main className="content-main">
        {parent && (
          <Link className="parent-link" href={parent.href}>
            {parent.label}
          </Link>
        )}
        {title && <Title className="reading-title">{title}</Title>}
        {children}
      </main>
      <ScrollToTop targetRef={shellRef} />
    </div>
  );
}
