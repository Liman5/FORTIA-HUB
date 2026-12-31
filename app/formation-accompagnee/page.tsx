import {AppShell} from "@/components/layout/AppShell";
import {ProtectionEnrollmentListPage} from "@/components/protection/ProtectionEnrollment";
export const metadata={title:"Mes formations accompagnées | FORTIA HUB"};
export const dynamic="force-dynamic";
export default function Page(){return <AppShell><ProtectionEnrollmentListPage/></AppShell>;}
