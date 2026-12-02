import Link from "next/link";
import { ContentShell } from "@/components/ContentShell";
import { encodeTaxonomyParam, listTags } from "@/lib/articles";

export const metadata = {
  title: "Tags · Zem Wang",
};

export default function TagsIndexPage() {
  const tags = listTags();

  return (
    <ContentShell title="Tags">
      {tags.length === 0 ? (
        <p className="content-empty">No tags yet.</p>
      ) : (
        <ul className="taxonomy-list">
          {tags.map((item) => (
            <li key={item.name}>
              <Link href={`/tags/${encodeTaxonomyParam(item.name)}/`}>
                {item.name}
                <span>{item.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ContentShell>
  );
}
