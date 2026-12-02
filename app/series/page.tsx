import Link from "next/link";
import { ContentShell } from "@/components/ContentShell";
import { encodeTaxonomyParam, listSeries } from "@/lib/articles";

export const metadata = {
  title: "Series · Zem Wang",
};

export default function SeriesIndexPage() {
  const series = listSeries();

  return (
    <ContentShell title="Series">
      {series.length === 0 ? (
        <p className="content-empty">No series yet.</p>
      ) : (
        <ul className="taxonomy-list">
          {series.map((item) => (
            <li key={item.name}>
              <Link href={`/series/${encodeTaxonomyParam(item.name)}/`}>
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
