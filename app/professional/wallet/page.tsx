import { AppShell } from "@/components/layout/AppShell";
import { Professional } from "@/components/professional/Professional";
export const metadata = { title: "FORTIA WALLET | FORTIA HUB" };
export default async function Page({searchParams}: {searchParams: Promise<{withdraw?:string;store?:string}>}) {
  const { withdraw, store } = await searchParams;
  return (
    <AppShell>
      <Professional tab={withdraw === "1" ? "withdraw" : "wallet"} storeId={store} />
    </AppShell>
  );
}
