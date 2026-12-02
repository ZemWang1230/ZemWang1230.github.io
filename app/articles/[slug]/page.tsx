import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleBody } from "@/components/ArticleBody";
import { ArticleToc } from "@/components/ArticleToc";
import { ContentShell } from "@/components/ContentShell";
import {
  encodeTaxonomyParam,
  formatDisplayDate,
  getArticleBySlug,
  listArticleSlugs,
} from "@/lib/articles";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export const dynamicParams = false;

export async function generateStaticParams() {
  return listArticleSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);
  if (!article) return { title: "Article · Zem Wang" };
  return {
    title: `${article.title} · Zem Wang`,
    description: article.summary || undefined,
  };
}

export default async function ArticleDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const article = await getArticleBySlug(slug);
  if (!article) notFound();

  return (
    <ContentShell
      title={article.title}
      parent={{ label: "Articles", href: "/articles/" }}
    >
      <article className="article-detail">
        <div className="article-meta">
          {article.date ? (
            <time dateTime={article.date}>{formatDisplayDate(article.date)}</time>
          ) : null}
          {article.series.length > 0 ? (
            <span className="article-meta-item">
              Series:{" "}
              {article.series.map((name, index) => (
                <span key={name}>
                  {index > 0 ? ", " : null}
                  <Link href={`/series/${encodeTaxonomyParam(name)}`}>{name}</Link>
                </span>
              ))}
            </span>
          ) : null}
          {article.tags.length > 0 ? (
            <span className="article-meta-item">
              Tags:{" "}
              {article.tags.map((name, index) => (
                <span key={name}>
                  {index > 0 ? ", " : null}
                  <Link href={`/tags/${encodeTaxonomyParam(name)}`}>{name}</Link>
                </span>
              ))}
            </span>
          ) : null}
        </div>
        {article.summary && <p className="article-deck">{article.summary}</p>}
        <ArticleToc headings={article.headings} />
        <ArticleBody html={article.contentHtml} />
      </article>
    </ContentShell>
  );
}
