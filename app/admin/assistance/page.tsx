import { Suspense } from "react";
import { FortiaAssistance } from "@/components/assistance/FortiaAssistance";
export const metadata={title:"Fortia Assistance | Administration"};
export default function Page(){
  return <div className="admin-page-shell"><Suspense fallback={<p role="status" style={{padding:24}}>Chargement des dossiers…</p>}><FortiaAssistance staff /></Suspense></div>;
}
