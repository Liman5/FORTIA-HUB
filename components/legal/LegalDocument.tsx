import Link from "next/link";

import {LEGAL_TERMS_URL,LEGAL_PRIVACY_URL,type LegalBundle} from "@/lib/data/legal";
import styles from "./LegalDocument.module.css";
export function LegalDocument({kind,bundle}:{kind:"terms"|"privacy";bundle:LegalBundle|null}) {
  if(!bundle){
    return <main className={styles.shell}><article className={styles.card}><h1>Document indisponible</h1><p>Veuillez réessayer ultérieurement.</p><Link href="/">Retour à l’accueil</Link></article></main>;
  }
  const title=kind==="terms"?"Conditions générales d’utilisation":"Politique de confidentialité";
  const content=kind==="terms"?bundle.terms:bundle.privacy;
  return <main className={styles.shell}><article className={styles.card}>
    <p className={styles.brand}>FORTIA HUB · DOCUMENTS JURIDIQUES</p>
    <h1>{title}</h1>
    {bundle.internalTest&&<p className={styles.notice}>Version de test interne, à valider avant l’ouverture publique.</p>}
    <p className={styles.meta}>Version : {bundle.version}{bundle.publishedAt&&<> · Publiée le {new Date(bundle.publishedAt).toLocaleDateString("fr-FR",{timeZone:"UTC"})}</>}</p>
    <div className={styles.text}>{content.split(/\r?\n/).map((line,index)=>{
      if(!line.trim())return null;
      if(line.startsWith("# "))return null; // The page already has the document title.
      if(line.startsWith("## "))return <h2 key={index}>{line.slice(3)}</h2>;
      return <p key={index}>{line}</p>;
    })}</div>
    <nav className={styles.links}><Link href={kind==="terms"?LEGAL_PRIVACY_URL:LEGAL_TERMS_URL}>{kind==="terms"?"Politique de confidentialité":"Conditions générales d’utilisation"}</Link><Link href="/">Accueil</Link></nav>
  </article></main>;
}
