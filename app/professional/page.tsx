import { AppShell } from "@/components/layout/AppShell";
import { Professional } from "@/components/professional/Professional";
export const metadata = { title: "Mon espace professionnel | FORTIA HUB" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; store?: string }>;
}) {
  const { tab, store } = await searchParams;
  return (
    <AppShell>
      <Professional key={String(tab) + ":" + String(store)} tab={tab || "home"} storeId={store} />
    </AppShell>
  );
}
