"use client";
import SandboxWallet from "./SandboxWallet";
import {Atelier} from "../Atelier";
import {hasWallet,walletLabel} from "@/lib/data/professionalWorkspace";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Eye, EyeOff,
  ChartNoAxesCombined,
  LayoutDashboard,
  Store,
  BookOpen,
  HardDrive,
  Wallet,
  Users,
  ShoppingBag,
  Settings2,
  MessageSquare,
  TicketPercent,
  Plus,
  ArrowUpRight,
  Clock,
  ReceiptText,
  GraduationCap,
  Hourglass,
  ShieldCheck,
  FolderOpen,
  Star,
  ChevronDown,
  BriefcaseBusiness,
} from "lucide-react";
import { useAuth, useUi } from "@/lib/store/domains/contexts";
import {
  saleLabels,
  type LedgerRow,
  type ProData,
} from "@/lib/data/professional";
import s from "./Professional.module.css";
import WalletActions from "./WalletActions";
import { professionalSection, professionalRows } from "@/lib/data/professionalWorkspace";
import { formatDisplayUsd } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
const Instructor = dynamic(() =>
  import("@/components/pages/InstructorPage").then((m) => m.InstructorPage),
);
const Vendor = dynamic(() =>
  import("@/components/pages/VendorPage").then((m) => m.VendorPage),
);
const Reviews = dynamic(() => import("@/components/reviews/ReviewsManagerPanel").then(m => m.ReviewsManagerPanel));
const tabs = [
  ["home", "Tableau de bord", LayoutDashboard],
  ["products", "Produits numériques", Store],
  ["courses", "Formations", BookOpen],
  ["drafts", "Brouillons", FolderOpen],
  ["sales", "Ventes et commandes", ReceiptText],
  ["students", "Clients et apprenants", Users],
  ["messages", "Messagerie", MessageSquare],
  ["reviews", "Avis reçus", Star],
  ["promotions", "Promotions", TicketPercent],
  ["storage", "Stockage", HardDrive],
  ["settings", "Paramètres", Settings2],
] as const;
function href(t: string) {
  if (t === "messages") return "/messages";
  if (t === "wallet") return "/professional/wallet";
  if (t === "withdraw") return "/professional/wallet?withdraw=1";
  return t === "home" ? "/professional" : "/professional?tab=" + t;
}
export function Professional({ tab: requestedTab, storeId }: { tab: string; storeId?:string }) {
  const router = useRouter();
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const {setKycModalOpen}=useUi();
  const [snapshot, set] = useState<{ owner: string; payload: ProData }>();
  const [denied,deny]=useState(false);
  const [error, report] = useState(false);
  const [settingsArea, setSettingsArea] = useState<"shop" | "center" | null>(requestedTab === "shop" ? "shop" : null);
  const [reviewType, setReviewType] = useState<"product" | "course">("product");
  const [expanded,expand]=useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const owner = isUserLoggedIn && !sessionChecking ? userProfile?.id : "";
  const data = owner && snapshot?.owner === owner ? snapshot.payload : undefined;
  const walletMode = requestedTab === "wallet" || requestedTab === "withdraw";
  const tab = professionalSection(requestedTab);
  useEffect(() => {
    if (requestedTab === "shop") setSettingsArea("shop");
  }, [requestedTab]);
  useEffect(() => {
    if (!owner) { set(undefined); report(false); return; }
    const c = new AbortController();
    let inFlight = false, pending = false, lastLoad = 0;
    function load(force = true) {
      if (c.signal.aborted || (!force && Date.now() - lastLoad < 20000)) return;
      if (inFlight) { if (force) pending = true; return; }
      inFlight = true;
      fetch(walletMode?"/api/professional?view=wallet":"/api/professional", { cache: "no-store", signal: c.signal })
        .then(r => { if(!c.signal.aborted&&r.status===403){set(undefined);deny(true)} if (!r.ok) throw Error(); return r.json(); })
        .then(v => { if (!c.signal.aborted) { deny(false);set({owner: owner!, payload: v}); report(false); lastLoad = Date.now(); } })
        .catch(() => { if (!c.signal.aborted) report(true); })
        .finally(() => { inFlight = false; if (pending && !c.signal.aborted) { pending = false; load(); } });
    }
    const changed = () => load();
    const focused = () => load(false);
    refresh.current = changed;
    load();
    window.addEventListener("fortia:wallet", changed);
    window.addEventListener("focus", focused);
    return () => { c.abort(); refresh.current = () => {}; window.removeEventListener("fortia:wallet", changed); window.removeEventListener("focus", focused); };
  }, [owner,walletMode]);
  const walletTitle=walletLabel(typeof document==="undefined"?"fr":document.documentElement.lang);
  if(owner&&denied&&walletMode)return <section className={s.scope}><h2>Accès réservé aux professionnels</h2><Link className={s.pill} href="/member">Mon compte</Link></section>;
  if (!owner || !data || sessionChecking) return <div className={s.scope}><section className={s.panel}>
    <h2>{walletMode ? walletTitle : "Mon espace professionnel"}</h2>
    {sessionChecking ? <p role="status">Chargement de votre compte…</p> : !owner ? <Link href="/login" className={s.pill}>Se connecter</Link> : error ? <button className={s.pill} onClick={() => refresh.current()}>Réessayer</button> : <p role="status">Chargement de vos activités…</p>}
  </section></div>;
  const allowed=hasWallet(data.stores,data.centers,data.counts.course);
  if(!data.kyc&&!allowed&&!walletMode)return <div className={s.scope}><Link href="/member" className={s.pill}><ArrowLeft size={16}/>Mon compte</Link><header className={s.hero}><h1>Mon espace professionnel</h1><ShieldCheck aria-hidden="true"/></header><section className={s.panel}><h2>{userProfile.kycStatus==="en_attente"?"Vérification en cours":"Vérifiez votre identité professionnelle"}</h2><p>Un seul dossier particulier ou entreprise vous donne accès aux produits numériques, formations et prestations.</p><button type="button" className={s.pill} onClick={()=>setKycModalOpen(true)}>{userProfile.kycStatus==="en_attente"?"Suivre mon dossier":"Commencer la vérification"}</button></section></div>;
  const activeStore = data.stores.find(x => x.status === "active" && (!storeId || x.id === storeId));

  const productNet:Record<string,number>={};for(const row of data.rows){if(row.kind==="product"&&row.resourceId&&row.nature==="sale"&&row.state!=="reconciliation"&&row.paymentMode==="live")productNet[row.resourceId]=(productNet[row.resourceId]??0)+row.net;}
  const vendorProps = {productNet,embedded:true, storeId:activeStore?.id || storeId || (requestedTab === "withdraw" ? "unavailable" : undefined), available:activeStore?.available || 0};
  const warning = error && <div className={s.panel} role="status">Actualisation indisponible. <button className={s.pill} onClick={() => refresh.current()}>Réessayer</button></div>;
  if (walletMode) return <div className={`${s.scope} ${s.walletScope}`}>
    <Link className={s.pill} href="/professional"><ArrowLeft size={16}/> Espace professionnel</Link>

    <div className={s.stack}>{warning}<Financial data={data} tab="wallet" initialWithdraw={requestedTab==="withdraw"} initialStore={storeId}/>
    </div>
  </div>;
  const current = tabs.find(([id]) => id === tab) ?? tabs[0];
  const CurrentIcon = current[2];
  const clients = new Set(data.rows.filter(r => r.nature === "sale" && r.kind === "product" && r.customer).map(r => r.customer)).size;
  return <div className={s.scope}>
    <Link className={s.pill} href={tab === "home" ? "/member" : "/professional"}><ArrowLeft size={16}/> {tab === "home" ? "Mon compte" : "Tableau de bord"}</Link>
    {tab==="home"?<header className="fh-scene"><h1>Espace professionnel</h1><p>Vos produits, formations et prestations</p><div aria-hidden="true" className="fh-shop"/></header>:<header className={s.hero+" "+s.professionalHero}><h1>{current[1]}</h1>{tab==="courses"||tab==="products"?<Atelier motif={tab==="courses"?"academy":"shop"} width={92}/>:<CurrentIcon size={26}/>}</header>}
    <div className={s.frame}>
      <nav className={`${s.nav} ${tab === "home" ? s.homeNav : s.subNav}`} data-expanded={expanded} aria-label="Gestion professionnelle">
        {tab==="home"&&<button type="button" className={s.expand} onClick={()=>expand(!expanded)} aria-expanded={expanded}>{expanded?"Réduire":"Menu"}<ChevronDown size={16}/></button>}
        {tabs.map(([id,name,Icon]) => <Link key={id} href={href(id)} aria-current={tab === id ? "page" : undefined}><Icon size={17}/><span>{name}</span></Link>)}
        {allowed&&<Link className={s.walletLink} href={href("wallet")}><Wallet size={17}/><span>{walletTitle}</span><ArrowUpRight size={14}/></Link>}
      </nav>
      {tab !== "home" && <label className={s.mobileNav}><span>Aller à une rubrique</span><select value={tab} onChange={e => router.push(href(e.target.value))}>{tabs.map(([id,name]) => <option key={id} value={id}>{name}</option>)}{allowed&&<option value="wallet">{walletTitle}</option>}</select></label>}
      <div className={s.stack}>
        {warning}
        {!data.kyc&&<section className={s.panel}><p>Vérification professionnelle nécessaire pour publier et retirer des fonds.</p><button className={s.pill} type="button" onClick={()=>setKycModalOpen(true)}>Vérifier mon identité</button></section>}
        {tab==="home"&&data.kyc&&<section className={s.quick}><h2>Mes activités</h2><div><Link href={href("products")}><Store/>Produits numériques</Link><Link href={href("courses")}><GraduationCap/>Formations</Link><Link href="/freelances/espace"><BriefcaseBusiness/>Prestations freelance</Link></div></section>}
        {["home","sales"].includes(tab) && <Financial key={tab} data={data} tab={tab}/>}
        {tab === "sales" && <section className={s.panel}>
          <button className={s.pill} type="button" aria-expanded={showOrders} onClick={() => setShowOrders(v => !v)}>{showOrders ? "Masquer les commandes de produits" : "Voir les commandes de produits"}</button>
          {showOrders && <Vendor section="orders" {...vendorProps}/>}
        </section>}
        {tab === "students" && <section className={s.panel}><h2>Clients et apprenants</h2><p>{clients} clients identifiés · {data.counts.students} apprenants inscrits</p><Link href="/messages" className={s.pill}>Voir les échanges privés</Link></section>}
        {tab === "settings" && <section className={s.panel}><h2>Paramètres professionnels</h2><p>{data.kyc ? "Identité vérifiée pour toutes les activités" : "Vérification du compte requise"}</p>
          <div className={s.settingsLinks}>
            {data.kyc&&<Link className={s.pill} href="/freelances/espace"><BriefcaseBusiness size={16}/>Prestations freelance</Link>}
            <Link className={s.pill} href="/settings"><ShieldCheck size={16}/> Identité et compte</Link>
            <button className={s.pill} type="button" aria-expanded={settingsArea === "shop"} onClick={() => setSettingsArea(v => v === "shop" ? null : "shop")}><Store size={16}/> Ma boutique</button>
            <button className={s.pill} type="button" aria-expanded={settingsArea === "center"} onClick={() => setSettingsArea(v => v === "center" ? null : "center")}><GraduationCap size={16}/> Mon centre de formation</button>
          </div>
          {settingsArea === "shop" && <Vendor key="shop" section="shop" {...vendorProps}/>}
          {settingsArea === "center" && <Instructor section="settings" embedded/>}
        </section>}
        {tab === "reviews" && <section className={s.panel}><h2>Avis reçus</h2><div className={s.filter}><button aria-pressed={reviewType === "product"} onClick={() => setReviewType("product")}>Produits numériques</button><button aria-pressed={reviewType === "course"} onClick={() => setReviewType("course")}>Formations</button></div><Reviews key={owner+":"+reviewType} type={reviewType}/></section>}
        {tab === "storage" && <Storage data={data}/>}
        {tab === "promotions" && <section className={s.panel}><h2>Promotions</h2><p>Modifiez le prix de vente et le prix de référence dans la fiche du produit.</p></section>}
        {tab === "products" && <section className={s.stack} aria-label="Statistiques produits"><Financial key="product-stats" data={data} tab="stats" kindScope="product" summaryOnly/></section>}
        {tab === "courses" && <section className={s.stack} aria-label="Statistiques formations"><Financial key="course-stats" data={data} tab="stats" kindScope="course" summaryOnly/></section>}
        {["courses","drafts","students","storage"].includes(tab) && <Instructor key={tab} section={tab === "courses" ? "lectures" : tab as "drafts"|"students"|"storage"} embedded/>}
        {["products","promotions"].includes(tab) && <Vendor key={requestedTab} section={requestedTab === "new" ? "new" : tab} {...vendorProps}/>}
      </div>
    </div>
  </div>;
}
export function Storage({ data }: { data: ProData }) {
  const { capacity, used, products, retained, files } = data.storage;
  const fmt = (n: number) =>
    n > 1024 ** 3
      ? (n / 1024 ** 3).toFixed(2) + " Go"
      : (n / 1048576).toFixed(2) + " Mo";
  return (
    <section className={s.panel}>
      <h2>Stockage professionnel</h2>
      <strong>
        {fmt(used)} / {fmt(capacity)} · Formations
      </strong>
      <progress max={capacity || 1} value={used} />
      <p>
        Disponible pour vos formations · {fmt(Math.max(0, capacity - used))}
      </p>
      <p>Produits numériques inventoriés · {fmt(products)}</p>
      <p>Supports de cours retirés avec inscriptions · {fmt(retained)}</p>
      <small>
        {files} fichiers répertoriés. Les volumes hors inventaire restent à
        rapprocher. Les fichiers de produits ne diminuent pas le quota des
        formations.
      </small>
    </section>
  );
}
export function Financial({
  data,
  tab,
  admin,
  kindScope,
  summaryOnly = false,
  initialWithdraw=false,
  initialStore,
}: {
  data: ProData;
  tab: string;
  admin?: (r: LedgerRow, action: string) => void;
  kindScope?: "product" | "course";
  summaryOnly?: boolean;
  initialWithdraw?:boolean;
  initialStore?:string;
}) {
  const {currency:displayCurrency}=useDisplayCurrency();
  const [kindFilter, filter] = useState(""),
    [days, period] = useState(0),
    [state, status] = useState(""),
    [nature, op] = useState(""),
    [limit, more] = useState(20);
  const [hidden,hide]=useState(false);
  const [month,pickMonth]=useState<number|null>(null);
  const kind = kindScope ?? kindFilter;
  const rows = professionalRows(data.rows, kind, tab === "wallet" || !!admin);
  const tx = rows.filter(
    (r) =>
      (!days || Date.parse(r.at) > Date.now() - days * 86400000) &&
      (!state || r.state === state) &&
      (!nature || nature === r.nature),
  );
  const sales = (tab==="home"?tx:rows).filter((r) => r.nature === "sale" && r.state !== "reconciliation");
  const unresolved = rows.filter(r => r.state === "reconciliation").length;
  const sum = (rs: LedgerRow[], field: "gross" | "net" | "fee" = "net") =>
    rs.reduce((n, r) => n + r[field], 0);
  const cash = (n: number) => hidden?"••••":formatDisplayUsd(n/100,{rate:data.rate,showSecondaryUsd:false,displayCurrency});
  const available =
    kind === "course" ? 0 : data.stores.reduce((n, r) => n + r.available, 0);
  const standardCards = [
    ["Chiffre d’affaires brut", cash(sum(sales, "gross")), ChartNoAxesCombined],
    ["Revenus nets enregistrés", cash(sum(sales)), Wallet],
    ...(tab === "wallet"
      ? [
          ["Disponible au retrait", kind === "course" ? "Non ouvert" : cash(available), ShieldCheck],
          ["En attente", cash(sum(sales.filter(r => r.state === "pending"))), Hourglass],
          
          [
            "Bloqué",
            cash(sum(sales.filter((r) => r.state === "blocked"))),
            Clock,
          ],
          [
            "Retraits en cours",
            cash(
              sum(
                rows.filter(
                  (r) => r.nature === "payout" && r.state === "pending",
                ),
              ),
            ),
            Clock,
          ],
          [
            "Retraits effectués",
            cash(
              sum(
                rows.filter((r) => r.nature === "payout" && r.state === "paid"),
              ),
            ),
            ArrowUpRight,
          ],
          [
            "Remboursements bruts",
            cash(
              sum(
                rows.filter((r) => r.nature === "refund" && r.state !== "reconciliation"),
                "gross",
              ),
            ),
            ReceiptText,
          ],
          [
            "Cours libérés (non retirables)",
            cash(
              sum(
                sales.filter(
                  (r) => r.kind === "course" && r.state === "available",
                ),
              ),
            ),
            GraduationCap,
          ],
        ]
      : [
          ["Ventes", sales.length, ShoppingBag],["Commandes",new Set(sales.map(r=>r.ref)).size,ReceiptText],
          [
            "Clients identifiés",
            new Set(sales.filter((r) => r.customer).map((r) => r.customer))
              .size,
            Users,
          ],
          ...(kind === "course"
            ? []
            : [["Produits publiés", data.publications.filter(p=>p.kind==="Produit").length, Store]]),
          ...(kind === "product"
            ? []
            : [
                ["Formations publiées",data.publications.filter(p=>p.kind==="Formation").length,BookOpen],
                ["Apprenants", data.counts.students, GraduationCap],
              ]),
        ]),
  ] as [string, string | number, typeof Store][];
  const sizeLabel = (bytes: number) => (bytes / 1024 ** 3).toLocaleString("fr-FR",{maximumFractionDigits:2}) + " Go";
  const scopedCards: [string, string | number, typeof Store][] = kindScope === "product" ? [
    ["Produits publiés", `${data.publications.filter(p => p.kind === "Produit").length}/${data.counts.product}`, Store],
    ["Ventes enregistrées", sales.length, ShoppingBag],
    ["Revenus nets enregistrés", cash(sum(sales)), ChartNoAxesCombined],
    ["Clients identifiés", new Set(sales.filter(r => r.customer).map(r => r.customer)).size, Users],
  ] : [
    ["Formations", data.counts.course, BookOpen],
    ["Apprenants inscrits", data.counts.students, Users],
    ["Revenus nets enregistrés", cash(sum(sales)), ChartNoAxesCombined],
    ["Stockage utilisé", `${sizeLabel(data.storage.used)} / ${sizeLabel(data.storage.capacity)}`, HardDrive],
  ];
  const allCards = summaryOnly && kindScope ? scopedCards : tab==="wallet"?standardCards.filter(([title])=>!["Chiffre d’affaires brut","Disponible au retrait","Remboursements bruts"].includes(title)):standardCards;
  const cards=allCards.filter(([title])=>tab==="home"?title!=="Chiffre d’affaires brut":tab==="wallet"?!((title==="Bloqué"&&!sales.some(r=>r.state==="blocked"))||(title.startsWith("Cours libérés")&&!sales.some(r=>r.kind==="course"&&r.state==="available"))):true);
  const metrics = <div className={s.metrics+" "+(tab==="home"?s.overviewMetrics:tab==="wallet"?s.moneyMetrics:"")}>
    {cards.map(([title, value, Icon]) => <div key={title} className={s.metric}>
      <i aria-hidden="true"><Icon size={19}/></i><span>{title}</span><strong>{value}</strong>
    </div>)}
  </div>;
  if (summaryOnly) return metrics;
  const months = Array.from({ length: 6 }, (_, i) => {
    const now = new Date(),
      d = new Date(now.getFullYear(), now.getMonth() + i - 5, 1);
    const inMonth = rows.filter(r=>r.nature==="sale"&&r.state!=="reconciliation").filter(
      (r) =>
        new Date(r.at).getMonth() === d.getMonth() &&
        new Date(r.at).getFullYear() === d.getFullYear(),
    );
    return {
      label: d.toLocaleDateString("fr-FR", { month: "short" }),
      parts: ["product", "course"].map((k) =>
        sum(inMonth.filter((r) => r.kind === k)),
      ),
    };
  });
  const productNet=sum(sales.filter(r=>r.kind==="product")),courseNet=sum(sales.filter(r=>r.kind==="course"));
  const share=productNet>=0&&courseNet>=0&&productNet+courseNet>0?Math.round(100*courseNet/(productNet+courseNet)):null;
  const max = Math.max(1, ...months.flatMap((m) => m.parts));
  return (
    <div className={s.stack}>
      {tab==="wallet"&&<header className={s.bank}>
        <h1>FORTIA <span>{walletLabel(typeof document==="undefined"?"fr":document.documentElement.lang).toUpperCase()}</span></h1><p>Vos revenus professionnels</p>
        <div className="fh-money" aria-hidden="true"/>
        <div className={s.funds}><button type="button" aria-pressed={hidden} aria-label={hidden?"Afficher":"Masquer"} onClick={()=>hide(!hidden)}>Solde disponible {hidden?<EyeOff size={18}/>:<Eye size={18}/>}</button><strong>{kind==="course"?"Non ouvert":cash(available)}</strong></div>
        {!admin&&<WalletActions data={data} courseOnly={kind==="course"} initialOpen={initialWithdraw} initialStore={initialStore}/>}
      </header>}
      {tab==="wallet"&&!admin&&data.kyc&&<SandboxWallet/>}
      {tab==="home"?<div className={s.report}><h2>Performances globales</h2><select aria-label="Période" value={days} onChange={e=>period(+e.target.value)}>{[0,7,30,90,365].map(d=><option key={d} value={d}>{d?d+" jours":"Depuis le début"}</option>)}</select><select aria-label="Activité" value={kind} onChange={e=>filter(e.target.value)}><option value="">Toutes les activités</option><option value="product">Produits numériques</option><option value="course">Formations</option></select></div>:<div className={s.filter}>
        {[
          ["", "Tout"],
          ["product", "Produits numériques"],
          ["course", "Formations"],
        ].map(([v, title]) => (
          <button key={v} aria-pressed={kind === v} onClick={() => {filter(v);if(v==="course"&&nature==="payout")op("")}}>
            {title}
          </button>
        ))}
      </div>}
      {rows.some(r=>r.paymentMode==="sandbox")&&<p>Les paiements de test sont exclus du solde réel. Les gains rapprochés apparaissent dans le portefeuille de simulation.</p>}
      {metrics}
      {tab==="home"&&!admin&&data.kyc&&<section className={s.quick}><h2>Actions rapides</h2><div>
        <Link href={href(data.stores.some(x=>x.status==="active")?"new":"products")}><Plus/>Ajouter un produit</Link>
        <Link href={data.centers.some(x=>x.status==="active")?"/instructor/studio":href("courses")}><GraduationCap/>Créer une formation</Link>
        <Link href={href("promotions")}><TicketPercent/>Promotions</Link>
        <Link href={href("sales")}><ChartNoAxesCombined/>Ventes</Link>
      </div></section>}
      {tab==="wallet"&&kind===""&&share!==null&&<section className={s.panel}><h2>Répartition des revenus</h2><div className={s.breakdown}>
        <div aria-hidden="true" style={{background:"conic-gradient(#325ffc "+share+"%,#f5ad1e 0)"}}><b>{cash(productNet+courseNet)}</b></div>
        <div><p>Formations · {share} %</p><strong>{cash(courseNet)}</strong><p>Produits · {100-share} %</p><strong>{cash(productNet)}</strong></div>
      </div></section>}
      {tab === "wallet" && kind!=="course" && data.stores.length>0 && (
        <section className={s.panel} id="modalites">
          <h2>Soldes par boutique</h2>
          {kind !== "course" && data.stores.map(store => (
            <div key={store.id} className={s.row}>
              <p>{store.name} · {store.reconciliationRequired ? "Retrait suspendu : retenues à rapprocher" : cash(store.available)}</p>
              {store.historicalExcluded > 0 && <small>{cash(store.historicalExcluded)} hors plafond de retrait prouvé : le solde existant est conservé, un rapprochement comptable est requis.</small>}
            </div>
          ))}
        </section>
      )}
      {tab !== "sales" && (
        <details className={s.panel} open={tab==="wallet"}>
          <summary>Revenus nets · 6 mois</summary>
          <div className={s.row}>
            <span className={s.legend}>Produits numériques</span>
            <span className={s.legend}>Formations</span>
          </div>
          <div className={s.chart}>
            {months.map((m,index) => (
              <button type="button" key={m.label} aria-pressed={index===month} onClick={()=>pickMonth(index===month?null:index)}>
                <section>
                  {m.parts.map((n, i) => (
                    <i
                      key={i}
                      title={cash(n)}
                      style={{ height: (100 * n) / max + "%" }}
                    />
                  ))}
                </section>
                <small>{m.label}</small>
              </button>
            ))}
          </div>
          {month!==null&&<p role="status">{months[month].label} · Produits {cash(months[month].parts[0])} · Formations {cash(months[month].parts[1])}</p>}
          <details>
            <summary>Montants mensuels</summary>
            {months.map((m) => (
              <p key={m.label}>
                {m.label} · {m.parts.map(cash).join(" / ")}
              </p>
            ))}
          </details>
        </details>
      )}
      <section id="historique" className={s.panel}>
        <h2>
          {tab === "home"
            ? "Dernières opérations"
            : "Historique des opérations"}
        </h2>
        {tab !== "home" && <div className={s.row}>
          <label>
            Période
            <select value={days} onChange={(e) => period(+e.target.value)}>
              {[0, 7, 30, 90, 365].map((d) => (
                <option value={d} key={d}>
                  {d ? d + " jours" : "Tout"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Statut
            <select value={state} onChange={(e) => status(e.target.value)}>
              <option value="">Tous</option>
              {Object.entries(saleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Opération
            <select value={nature} onChange={(e) => op(e.target.value)}>
              <option value="">Toutes</option>
              <option value="sale">Vente</option>
              {tab === "wallet" && <option value="payout">Retrait</option>}
              <option value="refund">Remboursement</option>
            </select>
          </label>
        </div>}
        {unresolved > 0 && <p role="status">{unresolved} écriture(s) à rapprocher sont affichées dans l’historique et exclues des totaux pour éviter les doubles comptes.</p>}
        {!tx.length && <p>Aucune opération pour ces critères.</p>}
        {tx.slice(0, tab === "home" ? 5 : limit).map((r) => (
          <details key={r.id} className={s.operation}>
            <summary className={s.operationSummary}>
              <span className={s.operationTitle}>
                <span className={s.operationIcon} aria-hidden="true">{r.kind === "course" ? <BookOpen size={17}/> : <ShoppingBag size={17}/>}</span>
                <span><strong>{r.title}</strong><small>{new Date(r.at).toLocaleDateString("fr-FR")} · {r.kind === "course" ? "Formation" : "Produit"}</small></span>
              </span>
              <span className={s.operationAmount}><strong>{cash(r.net)}</strong><ChevronDown size={15} aria-hidden="true"/></span>
              <span className={s.operationStatus}><span className={s.operationBadge}>{saleLabels[r.state]}</span>{r.paymentMode === "sandbox" ? "Paiement de test" : r.paymentMode === "unclassified" ? "Provenance à rapprocher" : ""}</span>
            </summary>
            <p>
              {r.ref} · {r.id}
            </p>
            <p>
              {new Date(r.at).toLocaleString("fr-FR")} · Net{" "}
              {hidden?"••••":(r.net / 100).toFixed(2)+" USD"}
            </p>
            {r.nature !== "payout" && (
              <p>
                Brut {cash(r.gross)} · Commission {cash(r.fee)}
              </p>
            )}
            {r.state === "pending" && r.until && (
              <p>
                Disponibilité prévue le{" "}
                {new Date(r.until).toLocaleString("fr-FR")}
              </p>
            )}
            {admin &&
              r.kind === "product" &&
              r.until &&
              r.nature === "sale" &&
              !data.stores.find(store => store.id === r.store)?.reconciliationRequired && (
                <div className={s.row}>
                  <button
                    className={s.pill}
                    onClick={() => admin(r, "blocked")}
                  >
                    Bloquer
                  </button>
                  <button
                    className={s.pill}
                    onClick={() => admin(r, "released")}
                  >
                    Libérer
                  </button>
                </div>
              )}
          </details>
        ))}
        {tab==="home"&&tx.length>5&&<Link className={s.pill} href={href("sales")}>Tout voir</Link>}
        {tab !== "home" && (
          tx.length > limit && (
            <button className={s.pill} onClick={() => more(limit + 20)}>
              Afficher la suite
            </button>
          )
        )}
      </section>
    </div>
  );
}
