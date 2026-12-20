import { AppShell } from "@/components/layout/AppShell";
import { MemberPage } from "@/components/pages/MemberPage";

export const metadata = {
  title: "Paramètres du compte | FORTIA HUB",
  description: "Gérez vos informations personnelles, préférences et paramètres de sécurité.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ modifier?: string | string[] }> }) {
  const { modifier } = await searchParams;
  return (
    <AppShell>
      <MemberPage view="settings" editProfile={modifier === "1"} />
    </AppShell>
  );
}
