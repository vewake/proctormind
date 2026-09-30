import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReviewView } from "@/components/prep/review-view";
import { getCurrentUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getReviewItem } from "@/server/prep";

export const metadata: Metadata = { title: "Learn from this" };

export default async function ReviewPage(props: PageProps<"/review/[itemId]">) {
  const { itemId } = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/review/${encodeURIComponent(itemId)}`);
  let item;
  try {
    item = getReviewItem(user.id, itemId);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }
  return <ReviewView item={item} />;
}
