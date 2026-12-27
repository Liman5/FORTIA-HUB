import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Professional } from "@/components/professional/Professional";
export const metadata = { title: "Mon espace professionnel | FORTIA HUB" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; store?: string }>;
}) {
  const { tab, store } = await searchParams;
  if (tab === "wallet" || tab === "withdraw") redirect("/professional/wallet" + (tab === "withdraw" ? "?withdraw=1" + (store ? "&store=" + encodeURIComponent(store) : "") : ""));
  return (
    <AppShell>
      <Professional tab={tab || "home"} storeId={store} />
    </AppShell>
  );
}
