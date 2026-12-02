"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SiteIcon, type SiteIconData } from "@/components/SiteIcon";
import { icons } from "@/lib/site-icons";
import {
  SEARCH_QUERY_MAX_LENGTH,
  flattenSearchResults,
  searchSite,
  type SearchIndex,
  type SearchHitKind,
  type SearchResults,
} from "@/lib/search";

const kindIcons: Record<SearchHitKind, SiteIconData> = {
  article: icons.article,
  tag: icons.tag,
  series: icons.series,
};

const emptyResults: SearchResults = { articles: [], tags: [], series: [] };

let indexPromise: Promise<SearchIndex> | null = null;

function loadSearchIndex(): Promise<SearchIndex> {
  if (!indexPromise) {
    indexPromise = fetch("/search-index.json", { signal: AbortSignal.timeout(10000) })
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return asSearchIndex(await response.json());
      })
      .catch((error) => {
        indexPromise = null;
        throw error;
      });
  }
  return indexPromise;
}

function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

function asSearchIndex(value: unknown): SearchIndex {
  if (!value || typeof value !== "object") throw new Error("invalid");
  const data = value as SearchIndex;
  if (!Array.isArray(data.articles) || !Array.isArray(data.tags) || !Array.isArray(data.series)) {
    throw new Error("invalid");
  }
  if (
    !data.articles.every(isArticleDoc) ||
    !data.tags.every(isTaxonomyDoc) ||
    !data.series.every(isTaxonomyDoc)
  ) {
    throw new Error("invalid");
  }
  return data;
}

function isArticleDoc(value: unknown): value is SearchIndex["articles"][number] {
  if (!value || typeof value !== "object") return false;
  const item = value as SearchIndex["articles"][number];
  return (
    typeof item.slug === "string" &&
    typeof item.title === "string" &&
    typeof item.summary === "string" &&
    typeof item.content === "string" &&
    Array.isArray(item.tags) &&
    Array.isArray(item.series) &&
    item.tags.every((name) => typeof name === "string") &&
    item.series.every((name) => typeof name === "string")
  );
}

function isTaxonomyDoc(value: unknown): value is SearchIndex["tags"][number] {
  if (!value || typeof value !== "object") return false;
  const item = value as SearchIndex["tags"][number];
  return typeof item.name === "string" && typeof item.count === "number";
}

export function SiteSearch({ onOpen }: { onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selected, setSelected] = useState(0);
  const [shortcut, setShortcut] = useState("Ctrl+K");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeSearch = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  const results = useMemo(
    () => (index ? searchSite(query, index) : emptyResults),
    [index, query],
  );
  const hits = flattenSearchResults(results);

  useEffect(() => {
    setShortcut(isMac() ? "⌘K" : "Ctrl+K");
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey) {
        return;
      }
      event.preventDefault();
      if (open) closeSearch();
      else setOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closeSearch]);

  useEffect(() => {
    if (!open) return;
    onOpen?.();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSearch();
      if (event.key === "Tab" && dialogRef.current) {
        const targets = dialogRef.current.querySelectorAll<HTMLElement>("input, button, a[href]");
        const first = targets[0], last = targets[targets.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpen, closeSearch]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setQuery("");
      setSelected(0);
    }, 225);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus((current) => (current === "ready" ? current : "loading"));
    loadSearchIndex()
      .then((next) => {
        if (cancelled) return;
        setIndex(next);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open && visible) inputRef.current?.focus();
  }, [open, visible]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    document.getElementById(`search-hit-${selected}`)?.scrollIntoView({ block: "nearest" });
  }, [selected, hits.length]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  function moveSelection(offset: number) {
    if (hits.length === 0) return;
    setSelected((current) => (current + offset + hits.length) % hits.length);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="menu-button"
        aria-label="Search"
        aria-expanded={open}
        aria-controls="site-search-dialog"
        onClick={() => setOpen((value) => !value)}
      >
        <SiteIcon icon={icons.search} size={24} />
      </button>

      {mounted
        ? createPortal(
            <>
              <div
                className={`search-backdrop${visible ? " is-open" : ""}`}
                onClick={closeSearch}
              />
              <div
                ref={dialogRef}
                id="site-search-dialog"
                className={`search-panel${visible ? " is-open" : ""}`}
                role="dialog"
                aria-modal="true"
                aria-label="Search the site"
              >
                <div className="search-bar">
                <label className="search-field">
                  <SiteIcon icon={icons.search} size={22} />
                  <input
                    ref={inputRef}
                    className="search-input"
                    type="search"
                    value={query}
                    maxLength={SEARCH_QUERY_MAX_LENGTH}
                    placeholder="Search the site"
                    aria-label="Search query"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls="site-search-results"
                    aria-autocomplete="list"
                    aria-activedescendant={hits[selected] ? `search-hit-${selected}` : undefined}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        moveSelection(1);
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        moveSelection(-1);
                      } else if (event.key === "Enter" && hits[selected]) {
                        event.preventDefault();
                        closeSearch();
                        router.push(hits[selected].href);
                      }
                    }}
                  />
                </label>
                <button className="menu-button" type="button" onClick={closeSearch} aria-label="Close search">
                  <SiteIcon icon={icons.close} size={18} />
                </button>
                </div>

                <div id="site-search-results" className="search-results" role="listbox">
                  {status === "loading" ? (
                    <div className="search-empty">
                      <p>Gathering pages…</p>
                    </div>
                  ) : null}
                  {status === "error" ? (
                    <div className="search-empty">
                      <p>Search is unavailable</p>
                    </div>
                  ) : null}
                  {status === "ready" && query.trim() === "" ? (
                    <div className="search-empty">
                      <p>Start typing to look through the site</p>
                      <ul className="search-scopes">
                        <li>
                          <SiteIcon icon={icons.article} size={14} />
                          Articles
                        </li>
                        <li>
                          <SiteIcon icon={icons.tag} size={14} />
                          Tags
                        </li>
                        <li>
                          <SiteIcon icon={icons.series} size={14} />
                          Series
                        </li>
                      </ul>
                    </div>
                  ) : null}
                  {status === "ready" && query.trim() !== "" && hits.length === 0 ? (
                    <div className="search-empty">
                      <p>Nothing matches</p>
                      <span>Try a title, tag, or series name</span>
                    </div>
                  ) : null}
                  {status === "ready" ? (
                    <>
                      <ResultGroup
                        label="Articles"
                        hits={results.articles}
                        offset={0}
                        selected={selected}
                        onClose={closeSearch}
                        onHover={setSelected}
                      />
                      <ResultGroup
                        label="Tags"
                        hits={results.tags}
                        offset={results.articles.length}
                        selected={selected}
                        onClose={closeSearch}
                        onHover={setSelected}
                      />
                      <ResultGroup
                        label="Series"
                        hits={results.series}
                        offset={results.articles.length + results.tags.length}
                        selected={selected}
                        onClose={closeSearch}
                        onHover={setSelected}
                      />
                    </>
                  ) : null}
                </div>

                <div className="search-hint">
                  <span>
                    <kbd>↑</kbd>
                    <kbd>↓</kbd>
                    move
                  </span>
                  <span>
                    <kbd>↵</kbd>
                    open
                  </span>
                  <span>
                    <kbd>esc</kbd>
                    close
                  </span>
                  <span className="search-hint-toggle">
                    <kbd>{shortcut}</kbd>
                  </span>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}

function ResultGroup({
  label,
  hits,
  offset,
  selected,
  onClose,
  onHover,
}: {
  label: string;
  hits: SearchResults["articles"];
  offset: number;
  selected: number;
  onClose: () => void;
  onHover: (index: number) => void;
}) {
  if (hits.length === 0) return null;

  return (
    <section className="search-group">
      <h2>{label}</h2>
      {hits.map((hit, index) => {
        const itemIndex = offset + index;
        return (
          <Link
            key={`${hit.kind}-${hit.href}`}
            id={`search-hit-${itemIndex}`}
            href={hit.href}
            role="option"
            aria-selected={selected === itemIndex}
            className={selected === itemIndex ? "is-active" : undefined}
            onClick={onClose}
            onMouseEnter={() => onHover(itemIndex)}
          >
            <span className="search-hit-mark">
              <SiteIcon icon={kindIcons[hit.kind]} size={18} />
            </span>
            <span className="search-hit-copy">
              <span className="search-hit-title">{hit.title}</span>
              {hit.snippet ? <span className="search-hit-snippet">{hit.snippet}</span> : null}
            </span>
          </Link>
        );
      })}
    </section>
  );
}
