import { notFound } from "next/navigation";
import { ContentShell } from "@/components/ContentShell";
import { ArticleList } from "@/components/ArticleList";
import {
  decodeTaxonomyParam,
  listArticlesByTag,
  listTags,
} from "@/lib/articles";

type PageProps = {
  params: Promise<{ tag: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return listTags().map((item) => ({
    tag: item.name,
  }));
}

export async function generateMetadata({ params }: PageProps) {
  const { tag: raw } = await params;
  const name = decodeTaxonomyParam(raw);
  return { title: `${name} · Tags · Zem Wang` };
}

export default async function TagDetailPage({ params }: PageProps) {
  const { tag: raw } = await params;
  const name = decodeTaxonomyParam(raw);
  const articles = listArticlesByTag(name);
  if (articles.length === 0) notFound();

  return (
    <ContentShell title={`Tag: ${name}`}>
      <ArticleList articles={articles} />
    </ContentShell>
  );
}
