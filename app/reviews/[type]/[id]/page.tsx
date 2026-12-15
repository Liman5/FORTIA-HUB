import { AppShell } from "@/components/layout/AppShell";
import { ReviewsPage } from "@/components/reviews/ReviewsPage";

export const metadata = {
  title: "Notes et avis | FORTIA HUB",
  description: "Consultez tous les avis vérifiés de cette formation ou de ce produit numérique.",
};

export default async function Page({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  const safeType = type === "product" ? "product" : "course";
  return (
    <AppShell>
      <ReviewsPage type={safeType} targetId={id} />
    </AppShell>
  );
}
