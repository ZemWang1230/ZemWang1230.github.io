import { listSearchableArticles, listSeries, listTags } from "@/lib/articles";
import { toPlainText, type SearchIndex } from "@/lib/search";

const SAFE_ARTICLE_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export function buildSearchIndex(): SearchIndex {
  return {
    articles: listSearchableArticles()
      .filter((article) => SAFE_ARTICLE_SLUG.test(article.slug))
      .map((article) => ({
        slug: article.slug,
        title: article.title,
        summary: article.summary,
        content: toPlainText(article.content),
        date: article.date,
        tags: article.tags,
        series: article.series,
      })),
    tags: listTags(),
    series: listSeries(),
  };
}
