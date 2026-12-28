import { AppShell } from "@/components/layout/AppShell";
import { MemberPage } from "@/components/pages/MemberPage";

export const metadata = {
  title: "Mon compte | FORTIA HUB",
  description: "Gérez vos formations, certificats, produits achetés et paramètres de compte.",
};

export default async function Page({searchParams}:{searchParams:Promise<{verify?:string|string[]}>}) {
  const {verify}=await searchParams;
  return (
    <AppShell>
      <MemberPage verifyOnArrival={verify==="1"}/>
    </AppShell>
  );
}