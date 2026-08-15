import { ContentShell } from "@/components/ContentShell";
import { ArticleList } from "@/components/ArticleList";
import { listArticles } from "@/lib/articles";

export const metadata = {
  title: "Articles · Zem Wang",
};

export default function ArticlesPage() {
  const articles = listArticles();

  return (
    <ContentShell title="Articles">
      <ArticleList articles={articles} />
    </ContentShell>
  );
}
