import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import matter from "gray-matter";
import { renderMarkdown, type ArticleHeading } from "@/lib/markdown";

const articlesDir = path.join(process.cwd(), "content/articles");

export type { ArticleHeading };

export type ArticleMeta = {
  slug: string;
  title: string;
  date: string;
  summary: string;
  author: string[];
  tags: string[];
  series: string[];
};

export type Article = ArticleMeta & {
  contentHtml: string;
  headings: ArticleHeading[];
};

export type TaxonomyItem = {
  name: string;
  count: number;
};

type ArticleFrontmatter = {
  title?: string;
  date?: string | Date;
  summary?: string;
  author?: string[] | string;
  tags?: string[] | string;
  series?: string[] | string;
};

function asStringList(value: string[] | string | undefined): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((item) => item.trim()).filter(Boolean);
}

function formatDate(value: string | Date | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function parseArticleFile(slug: string): { meta: ArticleMeta; content: string } | null {
  const filePath = path.join(articlesDir, slug, "index.md");
  if (!fs.existsSync(filePath)) return null;

  const raw = fs.readFileSync(filePath, "utf8");
  const { data, content } = matter(raw);
  const frontmatter = data as ArticleFrontmatter;

  return {
    meta: {
      slug,
      title: frontmatter.title?.trim() || slug,
      date: formatDate(frontmatter.date),
      summary: frontmatter.summary?.trim() || "",
      author: asStringList(frontmatter.author),
      tags: asStringList(frontmatter.tags),
      series: asStringList(frontmatter.series),
    },
    content,
  };
}

export function listArticleSlugs(): string[] {
  if (!fs.existsSync(articlesDir)) return [];
  return fs
    .readdirSync(articlesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((slug) => fs.existsSync(path.join(articlesDir, slug, "index.md")))
    .sort();
}

export function listArticles(): ArticleMeta[] {
  return listArticleSlugs()
    .map((slug) => parseArticleFile(slug)?.meta ?? null)
    .filter((article): article is ArticleMeta => article !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export type SearchableArticle = ArticleMeta & {
  content: string;
};

export function listSearchableArticles(): SearchableArticle[] {
  return listArticleSlugs()
    .map((slug) => {
      const parsed = parseArticleFile(slug);
      if (!parsed) return null;
      return { ...parsed.meta, content: parsed.content };
    })
    .filter((article): article is SearchableArticle => article !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export const getArticleBySlug = cache(async (slug: string): Promise<Article | null> => {
  const parsed = parseArticleFile(slug);
  if (!parsed) return null;

  const rendered = await renderMarkdown(slug, parsed.content);

  return {
    ...parsed.meta,
    contentHtml: rendered.html,
    headings: rendered.headings,
  };
});

function collectTaxonomy(kind: "tags" | "series"): TaxonomyItem[] {
  const counts = new Map<string, number>();
  for (const article of listArticles()) {
    for (const name of article[kind]) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh"));
}

export function listTags(): TaxonomyItem[] {
  return collectTaxonomy("tags");
}

export function listSeries(): TaxonomyItem[] {
  return collectTaxonomy("series");
}

export function listArticlesByTag(tag: string): ArticleMeta[] {
  return listArticles().filter((article) => article.tags.includes(tag));
}

export function listArticlesBySeries(series: string): ArticleMeta[] {
  return listArticles().filter((article) => article.series.includes(series));
}

export function encodeTaxonomyParam(name: string): string {
  return encodeURIComponent(name);
}

export function decodeTaxonomyParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function publicationDay(date: string): Date | null {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  // Keep the author's calendar day when a Pages build runs in another time zone.
  const day = /^(\d{4}-\d{2}-\d{2})(?=T|\s|$)/.exec(date)?.[1];
  return day ? new Date(day + "T00:00:00Z") : parsed;
}

export function formatDisplayDate(date: string): string {
  const parsed = publicationDay(date);
  if (!parsed) return date;
  return parsed.toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function groupArticlesByYear(articles: ArticleMeta[]): Array<{ year: string; articles: ArticleMeta[] }> {
  const groups = new Map<string, ArticleMeta[]>();
  for (const article of articles) {
    const year = publicationDay(article.date)?.getUTCFullYear().toString() ?? "Unknown";
    const list = groups.get(year) ?? [];
    list.push(article);
    groups.set(year, list);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, yearArticles]) => ({ year, articles: yearArticles }));
}
