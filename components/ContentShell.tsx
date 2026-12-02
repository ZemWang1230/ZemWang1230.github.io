"use client";

import { useRef, type ReactNode } from "react";
import Link from "next/link";
import { ScrollToTop } from "@/components/ScrollToTop";
import { SiteDrawer } from "@/components/SiteDrawer";
import { useReadingPosition } from "./useReadingPosition";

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
  useReadingPosition(shellRef);
  const Title = titleAs;

  return (
    <div ref={shellRef} className="content-shell">
      <SiteDrawer />
      <main id="main-content" className="content-main" tabIndex={-1}>
        {parent && (
          <Link className="parent-link" href={parent.href}>
            {parent.label}
          </Link>
        )}
        {title && <Title className="reading-title" tabIndex={-1}>{title}</Title>}
        {children}
      </main>
      <ScrollToTop targetRef={shellRef} />
    </div>
  );
}
