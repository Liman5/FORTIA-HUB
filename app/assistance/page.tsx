import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { FortiaAssistance } from "@/components/assistance/FortiaAssistance";
export const metadata={title:"Fortia Assistance | FORTIA HUB",description:"Service clientèle, demandes privées et suivi des litiges."};
export default function Page(){
  return <AppShell><Suspense fallback={<p role="status" style={{padding:24}}>Chargement de l'assistance…</p>}><FortiaAssistance /></Suspense></AppShell>;
}
