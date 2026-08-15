"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { SiteIcon } from "@/components/SiteIcon";
import { SiteSearch } from "@/components/SiteSearch";
import { icons } from "@/lib/site-icons";

const drawerLinks = [
  { href: "/", icon: icons.root, label: "Root", match: "exact" as const },
  { href: "/experience", icon: icons.experience, label: "Experience", match: "prefix" as const },
  { href: "/articles", icon: icons.article, label: "Article", match: "prefix" as const },
  { href: "/archives", icon: icons.archive, label: "Archive", match: "prefix" as const },
  { href: "/series", icon: icons.series, label: "Series", match: "prefix" as const },
  { href: "/tags", icon: icons.tag, label: "Tag", match: "prefix" as const },
] as const;

function isActive(pathname: string, href: string, match: "exact" | "prefix"): boolean {
  if (match === "exact") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteDrawer({
  title,
  titleAs = "h1",
  parent,
  floating = false,
}: {
  title?: string;
  titleAs?: "h1" | "p";
  parent?: { label: string; href: string };
  floating?: boolean;
} = {}) {
  const pathname = usePathname();
  const TitleTag = titleAs;
  const [open, setOpen] = useState(false);
  const [backdropMounted, setBackdropMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setBackdropMounted(true);
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }

    setVisible(false);
    const timer = window.setTimeout(() => setBackdropMounted(false), 225);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      <header className={floating ? "top-bar is-floating" : "top-bar"}>
        <button
          type="button"
          className="menu-button"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <SiteIcon icon={icons.menu} size={24} />
        </button>
        {parent ? (
          <Link href={parent.href} className="top-bar-parent">
            {parent.label}
          </Link>
        ) : null}
        {title ? (
          <TitleTag className={parent ? "top-bar-title is-page-title" : "top-bar-title"}>
            {title}
          </TitleTag>
        ) : parent ? null : (
          <span className="top-bar-spacer" />
        )}
        <SiteSearch onOpen={() => setOpen(false)} />
      </header>

      <div
        className={`backdrop${visible ? " is-open" : ""}`}
        hidden={!backdropMounted}
        onClick={() => setOpen(false)}
      />

      <aside
        className={`drawer${visible ? " is-open" : ""}`}
        aria-label="Main navigation"
        aria-hidden={!open}
      >
        <nav>
          <h2 className="drawer-heading">Navigate</h2>
          {drawerLinks.map((link) => {
            const active = isActive(pathname, link.href, link.match);
            return (
              <Link
                key={link.label}
                href={link.href}
                className={active ? "is-active" : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                <span className="drawer-mark">
                  <SiteIcon icon={link.icon} size={20} />
                </span>
                {link.label}
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
