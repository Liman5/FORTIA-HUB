"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {Atelier} from "../Atelier";
import {LibraryTools,CourseActions} from "@/components/learning/LibraryTools";
import Link from "next/link";
import { Headphones,PanelsTopLeft,FileText,AppWindow,ArrowRight, Award, BookOpen, CheckCircle2, Download, Loader2, Lock, Play, Receipt, ShoppingBag, Star } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { courseLearnHref } from "@/lib/data/courseLearnLink";
import { useAuth, useCatalog, useMarketplace } from "@/lib/store/domains/contexts";
import { ContactInstructorButton } from "@/components/messaging/ContactInstructorButton";
import { QrCodeImage } from "@/components/ui/QrCodeImage";
import { downloadOrderReceipt, fetchReceipts, type ReceiptSummary } from "@/lib/services/receiptsClient";
import { MemberArt } from "@/components/member/MemberArt";
import { ProtectionLibraryLink } from "@/components/protection/ProtectionLibraryLink";
import styles from "@/components/member/MemberExperience.module.css";

const tabs = [
  { id: "courses", title: "Formations", heading: "Mes formations", icon: BookOpen, href: "/academy", action: "Voir les formations", empty: "Aucune formation pour le moment", detail: "Les formations que vous rejoignez apparaîtront ici, avec votre progression." },
  { id: "products", title: "Produits numériques", heading: "Mes produits numériques", icon: ShoppingBag, href: "/marketplace", action: "Explorer la boutique", empty: "Aucun produit acheté", detail: "Retrouvez ici vos fichiers et ressources numériques après un achat." },
  { id: "certificates", title: "Attestations", heading: "Mes attestations", icon: Award, href: "/verifier", action: "Vérifier une attestation", empty: "Aucune attestation obtenue", detail: "Une attestation est disponible après validation des étapes requises par la formation." },
  { id: "receipts", title: "Reçus", heading: "Mes reçus", icon: Receipt, href: "/marketplace", action: "Explorer la boutique", empty: "Aucun reçu pour le moment", detail: "Les justificatifs de vos paiements confirmés sont disponibles ici au format PDF." },
] as const;

type Tab = typeof tabs[number]["id"];
type Receipts = { owner: string; data: ReceiptSummary[]; error: string };
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });
const zeroDecimals = new Set(["XOF", "XAF", "JPY"]);

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

function formatAmount(amount: number, currency: string) {
  const code = currency.toUpperCase();
  const digits = zeroDecimals.has(code) ? 0 : 2;
  const value = amount / (digits === 0 ? 1 : 100);
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: code, minimumFractionDigits: digits }).format(value);
  } catch {
    return value.toFixed(digits) + " " + code;
  }
}

function LastLesson({owner,id}:{owner:string;id:string}){
 const [lesson,show]=useState("");
 useEffect(()=>{try{show(localStorage.getItem("fortia_learn_last:"+owner+":"+id+":title")||"")}catch{}},[owner,id]);
 return lesson?<p className={styles.muted}>Dernière leçon · {lesson}</p>:null
}
function Cover({ source, kind,label="" }: { source?: string; kind: "courses" | "products";label?:string }) {
const Icon=/audio|son|music/i.test(label)?Headphones:/template|design/i.test(label)?PanelsTopLeft:/pdf|document/i.test(label)?FileText:/logiciel|application/i.test(label)?AppWindow:BookOpen;
  const [brokenSource, setBrokenSource] = useState<string>();
  return <div className={styles.cover}>
    {source && brokenSource !== source ? <img src={source} alt="" loading="lazy" decoding="async" onError={() => setBrokenSource(source)} /> : kind==="courses"?<MemberArt motif={kind}/>:<Icon strokeWidth={1.2} className="text-amber-600 p-2"/>}
  </div>;
}

export function LibraryPage() {
  const { platformLoaded } = useAppStore();
  const { isUserLoggedIn, userProfile, sessionChecking, myOrders } = useAuth();
  const { courses, ensureCoursesByIds } = useCatalog();
  const { marketplaceProducts } = useMarketplace();
  const [tab, setTab] = useState<Tab>("courses");
  const [receiptState, setReceiptState] = useState<Receipts | null>(null);
  const [receiptRetry, setReceiptRetry] = useState(0);
  const [download, setDownload] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    window.dispatchEvent(new Event("fortia:rights"));
    const params = new URLSearchParams(window.location.search);const initial=params.get("onglet");if(params.get("mode")==="offline")changeMode("Hors connexion");
    if (tabs.some(option => option.id === initial)) setTab(initial as Tab);
  }, []);
  const owner = isUserLoggedIn ? userProfile?.id || "" : "";
  const ids = useMemo(() => Array.from(new Set((userProfile?.enrolledCourseIds ?? []).filter(Boolean))), [userProfile?.enrolledCourseIds]);
  const ensureRef = useRef(ensureCoursesByIds);
  useEffect(() => { ensureRef.current = ensureCoursesByIds; }, [ensureCoursesByIds]);
  useEffect(() => {
    if (owner && ids.length) void ensureRef.current(ids);
  }, [owner, ids]);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    fetchReceipts().then(result => {
      if (live) setReceiptState({ owner, data: result.receipts, error: result.success ? "" : result.error || "Reçus indisponibles." });
    });
    return () => { live = false; };
  }, [owner, receiptRetry]);

  const [mode,changeMode]=useState("En cours"),[states,update]=useState<Record<string,string>>({});
 useEffect(()=>{if(owner)fetch("/api/academy/library",{cache:"no-store"}).then(r=>r.json()).then(v=>{if(v.owner===owner)update(v.states)}).catch(()=>{})},[owner]);
 const enrolled=(courses??[]).filter(c=>ids.includes(c.id)&&states[c.id]!=="hidden"&&(mode==="Archives"?states[c.id]==="archive":mode==="En cours"&&states[c.id]!=="archive"));
  const purchaseIds = new Set((userProfile?.purchasedProductIds ?? []).filter(Boolean));
  const buyerEmail = userProfile?.email?.toLowerCase();
  const paidOrders = (myOrders ?? []).filter(order =>
    order.status === "Payé" && (!order.saleScope || order.saleScope === "digital_product") &&
    (order.buyerUserId && userProfile?.id
      ? order.buyerUserId === userProfile.id
      : !!buyerEmail && order.buyerEmail?.toLowerCase() === buyerEmail)
  );
  const paidByProduct = new Map<string, (typeof paidOrders)[number]>();
  for (const order of paidOrders) {
    if (!order.productId) continue;
    purchaseIds.add(order.productId);
    const existing = paidByProduct.get(order.productId);
    if (!existing || order.createdAt > existing.createdAt) paidByProduct.set(order.productId, order);
  }
  const purchases = (marketplaceProducts ?? []).filter(product => purchaseIds.has(product.id));
  const certificates = userProfile?.earnedCertificates ?? [];
  const pendingReceipts = owner && receiptState?.owner !== owner;
  const receipts = receiptState?.owner === owner ? receiptState.data : [];
  const receiptsError = receiptState?.owner === owner ? receiptState.error : "";
  const counts: Record<Tab, number | null> = {
    courses: ids.length,
    products: purchaseIds.size,
    certificates: certificates.length,
    receipts: pendingReceipts || receiptsError ? null : receipts.length,
  };
  const active = tabs.find(option => option.id === tab) ?? tabs[0];
  const hiddenCourses=ids.filter(id=>!courses.some(c=>c.id===id)).length;
  const hiddenProducts = purchaseIds.size - purchases.length;

  function selectTab(next: Tab) { setTab(next); setActionError(""); }
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else if (event.key === "ArrowRight" || event.key === "ArrowLeft")
      next = (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    else return;
    event.preventDefault();
    selectTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  }

  async function saveReceipt(orderId: string) {
    setActionError(""); setDownload(orderId);
    try {
      const result = await downloadOrderReceipt(orderId);
      if (!result.ok) setActionError(result.error || "Reçu indisponible.");
    } catch {
      setActionError("Le téléchargement a échoué. Réessayez dans un instant.");
    } finally { setDownload(null); }
  }

  function retryReceipts() {
    setReceiptState(null);
    setReceiptRetry(attempts => attempts + 1);
  }

  const empty = <div className={styles.surface + " " + styles.empty}>
    <MemberArt motif={active.id} />
    <h3>{active.empty}</h3>
    <p className={styles.muted}>{active.detail}</p>
    <Link href={active.href} className={styles.cta}>{active.action}<ArrowRight className={styles.icon} /></Link>
  </div>;

  return <div className={styles.scope+" "+styles.library}>
    <div className={styles.wrap}>
      <header className={styles.hero}>
        <div>
          <span className={styles.eyebrow}>Fortia Hub · Espace personnel</span>
          <h1>Ma bibliothèque</h1>
<a href="/offline-library.html" className={styles.secondary}>Supports téléchargés hors connexion</a>
</div><Atelier motif="library" width={88}/>
      </header>
      {!platformLoaded || sessionChecking || (isUserLoggedIn && !userProfile) ? (
        <p className={styles.surface + " " + styles.feedback} role="status"><Loader2 className={styles.icon + " motion-safe:animate-spin"} />Chargement de votre bibliothèque…</p>
      ) : !isUserLoggedIn ? (
        <div className={styles.surface + " " + styles.empty}>
          <MemberArt /><h3>Retrouvez vos contenus</h3>
          <p className={styles.muted}>Connectez-vous pour retrouver vos formations, vos produits achetés, vos attestations et vos reçus.</p>
          <Link href="/login" className={styles.cta}><Lock className={styles.icon} />Se connecter</Link>
        </div>
      ) : <>
        <div className={styles.tabs} role="tablist" aria-label="Contenus de ma bibliothèque">
          {tabs.map(({ id: key, title, icon: Icon }, index) => (
            <button key={key} ref={element => { tabRefs.current[index] = element; }} type="button"
              className={styles.tab} id={id + "-" + key} aria-controls={id + "-panel-" + key}
              role="tab" aria-selected={key === tab} tabIndex={key === tab ? 0 : -1}
              onClick={() => selectTab(key)} onKeyDown={event => moveTab(event, index)}>
              <Icon className={styles.icon} aria-hidden="true" /><span>{title}</span>
              <span className={styles.badge} aria-label={counts[key] === null ? "Nombre indisponible" : undefined}>{counts[key] ?? "—"}</span>
            </button>
          ))}
        </div>
        {tabs.filter(option => option.id !== tab).map(option => <section key={option.id} id={id + "-panel-" + option.id} role="tabpanel" aria-labelledby={id + "-" + option.id} hidden />)}
        <section className={styles.panel} role="tabpanel" tabIndex={0} id={id + "-panel-" + tab} aria-labelledby={id + "-" + tab}>
          <div className={styles.heading}>
            <h2>{active.heading}</h2>
            <Link href={active.href}>{active.action}</Link>
          </div>
          {actionError && <p className={styles.surface + " " + styles.feedback} role="alert">{actionError}</p>}
          {tab==="courses"&&mode==="En cours"&&<ProtectionLibraryLink owner={owner}/>}
          {tab==="courses"&&<LibraryTools owner={owner} mode={mode} change={changeMode}/>}{tab === "courses" && mode!=="Hors connexion" && (!ids.length ? empty : <>
            {hiddenCourses > 0 && <p className={styles.surface + " " + styles.feedback} role="status">Les fiches de certaines formations inscrites sont indisponibles ou en cours de chargement.</p>}
            <div className={styles.cardGrid}>{enrolled.map(course => {
              const progress = Math.min(100, Math.max(0, Math.round(Number(userProfile?.courseProgress?.[course.id]) || 0)));
              const title = course.title || "Formation";
              const instructor = course.instructor?.name?.trim();
              return <article key={course.id} className={styles.surface + " " + styles.item}>
                <Cover source={course.image} kind="courses" />
                <div>
                  <span className={styles.eyebrow}>{course.categoryLabel || "Formation"}</span>
                  <h3 className={styles.itemTitle}>{title}</h3>
                  {instructor && !instructor.includes("@") && <p className={styles.muted}>{instructor}</p>}
                  <div className={styles.progress}>
                    <CourseActions owner={owner} id={course.id} title={title} href={courseLearnHref(course)} archived={mode==="Archives"} changed={state=>update(old=>({...old,[course.id]:state}))}/><LastLesson key={owner} owner={owner} id={course.id}/>{certificates.some(c=>c.courseId===course.id)&&<small>✓ Attestation obtenue</small>}<span><span>Progression</span><strong>{progress} %</strong></span>
                    <progress value={progress} max={100} aria-label={"Progression : " + title} />
                  </div>
                  <div className={styles.actions}>
                    <Link href={courseLearnHref(course)} prefetch={false} className={styles.cta}><Play className={styles.icon} aria-hidden="true" />
                      {progress >= 100 ? "Revoir" : progress > 0 ? "Continuer" : "Commencer"}</Link>
                  </div>
                  <div className={styles.actions}>
                    <div className={styles.contact}><ContactInstructorButton courseId={course.id} compact label="Formateur" /></div>
                    <Link href={"/reviews/course/" + encodeURIComponent(course.id)} className={styles.secondary}><Star className={styles.icon} />Mon avis</Link>
                  </div>
                </div>
              </article>;
            })}</div>
          </>)}
          {tab === "products" && (!purchaseIds.size ? empty : <>
            {hiddenProducts > 0 && <p className={styles.surface + " " + styles.feedback} role="status">Les fiches de certains achats ne figurent pas dans le catalogue chargé. Vos paiements confirmés restent disponibles dans l’onglet Reçus.</p>}
            <div className={styles.cardGrid}>{purchases.map(product => {
              const paid = paidByProduct.get(product.id);
              const paidDate = formatDate(paid?.createdAt);
              return <article key={product.id} className={styles.surface + " " + styles.item}>
                <Cover source={product.image} kind="products" label={product.typeLabel} />
                <div>
                  <span className={styles.eyebrow}>{product.typeLabel || "Produit numérique"}</span>
                  <h3 className={styles.itemTitle}>{product.title || "Produit numérique"}</h3>
                  <p className={styles.muted}>{[product.fileFormat || "Fichier numérique", product.fileSize, paidDate ? "Acheté le " + paidDate : ""].filter(Boolean).join(" · ")}</p>
                  <div className={styles.actions}>
                    <Link href={"/product/" + encodeURIComponent(product.slug || product.id)} className={styles.cta}><Download className={styles.icon} />Accéder à mes fichiers</Link>
                    <Link href={"/reviews/product/" + encodeURIComponent(product.id)} className={styles.secondary}><Star className={styles.icon} />Mon avis</Link>
                    {paid?.id ? <button type="button" disabled={download !== null} onClick={() => void saveReceipt(paid.id)} className={styles.secondary}><Receipt className={styles.icon} />{download === paid.id ? "Téléchargement…" : "Reçu"}</button>
                      : <button type="button" onClick={() => { selectTab("receipts"); tabRefs.current[3]?.focus(); }} className={styles.secondary}><Receipt className={styles.icon} />Reçus</button>}
                  </div>
                </div>
              </article>;
            })}</div>
          </>)}
          {tab === "certificates" && (!certificates.length ? empty :
            <ul className={styles.surface + " " + styles.rows}>{certificates.map(cert => (
              <li key={cert.id} className={styles.row}>
                <span className={styles.iconBox}><Award className={styles.icon} /></span>
                <div className={styles.rowText}><strong>{cert.courseTitle}</strong><p className={styles.muted}>{[cert.category, cert.issueDate, cert.grade].filter(Boolean).join(" · ")}</p><code className={styles.muted}>{cert.id}</code></div>
                <QrCodeImage className="h-11 w-11 shrink-0 rounded bg-white p-1" alt={"QR de vérification " + cert.id} value={"FORTIA-HUB-CERT:" + cert.id} />
                <button type="button" disabled={download !== null} className={styles.secondary} onClick={async () => {
                  setActionError(""); setDownload(cert.id);
                  try { const { generatePDFCertificate } = await import("@/utils/pdfGenerator"); await generatePDFCertificate(cert); }
                  catch { setActionError("Le PDF de cette attestation est indisponible."); }
                  finally { setDownload(null); }
                }}><Download className={styles.icon} />Attestation PDF</button>
              </li>
            ))}</ul>)}
          {tab === "receipts" && (pendingReceipts ? (
            <p className={styles.surface + " " + styles.feedback} role="status">Chargement de vos reçus…</p>
          ) : receiptsError ? (
            <div className={styles.surface + " " + styles.feedback} role="alert"><span>{receiptsError}</span><button className={styles.secondary} type="button" onClick={retryReceipts}>Réessayer</button></div>
          ) : !receipts.length ? empty :
            <ul className={styles.surface + " " + styles.rows}>{receipts.map(receipt => (
              <li key={receipt.orderId} className={styles.row}>
                <span className={styles.iconBox}><Receipt className={styles.icon} /></span>
                <div className={styles.rowText}>
                  <strong>{receipt.titles.join(" · ") || "Achat Fortia Hub"}</strong>
                  <p className={styles.muted}>{[receipt.orderNumber, formatDate(receipt.paidAt), receipt.providerLabel].filter(Boolean).join(" · ")}</p>
                  <span className={styles.muted}><CheckCircle2 className={styles.icon + " inline"} /> Paiement confirmé</span>
                </div>
                <div>
                  <p className={styles.receiptAmount}>{formatAmount(receipt.totalMinor, receipt.currency)}</p>
                  {receipt.charged && receipt.charged.currency !== receipt.currency && <p className={styles.muted}>Débité : {formatAmount(receipt.charged.amountMinor, receipt.charged.currency)}</p>}
                </div>
                <button type="button" disabled={download !== null} onClick={() => void saveReceipt(receipt.orderId)} className={styles.secondary}><Download className={styles.icon} />{download === receipt.orderId ? "Téléchargement…" : "Reçu PDF"}</button>
              </li>
            ))}</ul>)}
        </section>
      </>}
    </div>
  </div>;
}
