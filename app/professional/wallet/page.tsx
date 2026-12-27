import { AppShell } from "@/components/layout/AppShell";
import { Professional } from "@/components/professional/Professional";
export const metadata = { title: "FORTIA WALLET | FORTIA HUB" };
export default function Page() {
  return (
    <AppShell>
      <Professional tab="wallet" />
    </AppShell>
  );
}
