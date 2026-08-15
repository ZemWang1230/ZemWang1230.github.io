import { notFound } from "next/navigation";
import { ContentShell } from "@/components/ContentShell";
import { ArticleList } from "@/components/ArticleList";
import {
  decodeTaxonomyParam,
  listArticlesBySeries,
  listSeries,
} from "@/lib/articles";

type PageProps = {
  params: Promise<{ series: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return listSeries().map((item) => ({
    series: item.name,
  }));
}

export async function generateMetadata({ params }: PageProps) {
  const { series: raw } = await params;
  const name = decodeTaxonomyParam(raw);
  return { title: `${name} · Series · Zem Wang` };
}

export default async function SeriesDetailPage({ params }: PageProps) {
  const { series: raw } = await params;
  const name = decodeTaxonomyParam(raw);
  const articles = listArticlesBySeries(name);
  if (articles.length === 0) notFound();

  return (
    <ContentShell title={`Series: ${name}`}>
      <ArticleList articles={articles} />
    </ContentShell>
  );
}
