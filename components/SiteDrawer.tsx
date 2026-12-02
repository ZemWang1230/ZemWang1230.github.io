"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { icons } from "@/lib/site-icons";
import { SiteIcon } from "./SiteIcon";
import { SiteSearch } from "./SiteSearch";

const links = [
  ["/", "Home"],
  ["/experience/", "Experience"],
  ["/articles/", "Articles"],
  ["/archives/", "Archive"],
  ["/series/", "Series"],
  ["/tags/", "Tags"],
] as const;

export function SiteDrawer({ immersive = false }: { immersive?: boolean }) {
  const pathname = usePathname() ?? "/";
  const drawer = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/" ? pathname === "/" : (pathname + "/").startsWith(href));
  const close = () => drawer.current?.close();

  return (
    <>
      <header className={`site-mast${immersive ? " mast-space" : ""}`}>
        <Link className="site-wordmark" href="/" prefetch={false} aria-label="Zem Wang, home">
          <span className="orbit-mark" aria-hidden="true" /> Zem Wang
        </Link>
        <nav className="mast-links" aria-label="Primary">
          {links.slice(1, 3).map(([href, label]) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={active(href) ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="mast-tools">
          <SiteSearch onOpen={close} />
          <button
            type="button"
            className="menu-button"
            aria-label="Open navigation"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => {
              drawer.current?.showModal();
              setOpen(true);
            }}
          >
            <SiteIcon icon={icons.menu} />
          </button>
        </div>
      </header>
      <dialog
        ref={drawer}
        className={`site-drawer${immersive ? " drawer-space" : ""}`}
        aria-label="Site navigation"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
          )
            close();
        }}
      >
        <div className="drawer-top">
          <span>Zem Wang</span>
          <button type="button" className="menu-button" aria-label="Close navigation" onClick={close}>
            <SiteIcon icon={icons.close} />
          </button>
        </div>
        <nav>
          {links.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              onClick={close}
              aria-current={active(href) ? "page" : undefined}
            >
              {label}
              <SiteIcon icon={icons.next} size={19} />
            </Link>
          ))}
        </nav>
      </dialog>
    </>
  );
}
