import Link from "next/link";
import { ContentShell } from "@/components/ContentShell";
import { formatDisplayDate, groupArticlesByYear, listArticles } from "@/lib/articles";

export const metadata = {
  title: "Archive · Zem Wang",
};

export default function ArchivesPage() {
  const groups = groupArticlesByYear(listArticles());

  return (
    <ContentShell title="Archive">
      {groups.length === 0 ? (
        <p className="content-empty">No articles yet.</p>
      ) : (
        <div className="archive-groups">
          {groups.map((group) => (
            <section key={group.year} className="archive-year">
              <h2>{group.year}</h2>
              <ul>
                {group.articles.map((article) => (
                  <li key={article.slug}>
                    <Link aria-label={article.title} href={`/articles/${article.slug}/`}>
                      <time dateTime={article.date}>{formatDisplayDate(article.date)}</time>
                      <span>{article.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </ContentShell>
  );
}
