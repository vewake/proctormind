import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SavedView } from "@/components/saved/saved-view";
import { getCurrentUser } from "@/server/auth";
import { SavedFiltersSchema, latestFinishedInterviewId, listSaved } from "@/server/saved";
import type { SavedFilters } from "@/lib/saved";

export const metadata: Metadata = { title: "Saved questions" };

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim() ? s : null;
}

/** Filters from the address bar (?kind=&topic=&label=&q=); anything invalid is ignored. */
function filtersFrom(sp: SearchParams): SavedFilters {
  const parsed = SavedFiltersSchema.safeParse({
    kind: first(sp.kind),
    topic: first(sp.topic),
    label: first(sp.label),
    q: first(sp.q),
  });
  return parsed.success ? parsed.data : {};
}

export default async function SavedPage(props: { searchParams: Promise<SearchParams> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/saved");
  const { items } = listSaved(user.id);
  return (
    <SavedView
      initial={items}
      initialFilters={filtersFrom(await props.searchParams)}
      latestReportId={items.length ? null : latestFinishedInterviewId(user.id)}
    />
  );
}
