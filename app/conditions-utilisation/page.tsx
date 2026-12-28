import {LegalDocument} from "@/components/legal/LegalDocument";
import {getPublishedLegalBundle} from "@/lib/server/legal";
export const metadata={title:"Conditions générales d’utilisation | Fortia Hub"};
export const dynamic="force-dynamic";
export default async function Page(){const bundle=await getPublishedLegalBundle().catch(()=>null);return <LegalDocument kind="terms" bundle={bundle}/>;}
