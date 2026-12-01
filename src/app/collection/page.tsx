import { redirect } from "next/navigation";
import { serverApi, getCurrentUser } from "@/api/server";
import { CollectionView } from "./collection-view";

export const metadata = { title: "Collection · Deck Genome" };

export default async function CollectionPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/collection");
  const [{ q }, api] = await Promise.all([searchParams, serverApi()]);
  // View, group and sort live in profiles.tag_view (key "collection"), next to the deck editor's settings.
  const { data } = await api.profiles.tagView(user.id);
  return <CollectionView userId={user.id} savedTagView={(data?.tag_view as Record<string, unknown> | null) ?? {}} initialQuery={q ?? ""} />;
}
