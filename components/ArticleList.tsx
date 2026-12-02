import Link from "next/link";
import type { ArticleMeta } from "@/lib/articles";
import { formatDisplayDate } from "@/lib/articles";

export function ArticleList({ articles }: { articles: ArticleMeta[] }) {
  if (articles.length === 0) {
    return <p className="content-empty">No articles yet.</p>;
  }

  return (
    <ul className="article-list">
      {articles.map((article) => (
        <li key={article.slug}>
          <Link className="article-item" aria-label={article.title} href={`/articles/${article.slug}/`}>
            <span className="article-list-title">{article.title}</span>
            {article.date ? (
              <time dateTime={article.date}>{formatDisplayDate(article.date)}</time>
            ) : null}
            {article.summary ? <p className="article-list-summary">{article.summary}</p> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
