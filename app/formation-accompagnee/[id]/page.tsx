import {AppShell} from "@/components/layout/AppShell";
import {ProtectionEnrollmentDetailPage} from "@/components/protection/ProtectionEnrollment";
export const metadata={title:"Mon parcours accompagné | FORTIA HUB"};
export const dynamic="force-dynamic";
export default async function Page({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <AppShell><ProtectionEnrollmentDetailPage id={id}/></AppShell>;
}
