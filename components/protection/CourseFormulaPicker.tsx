"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {BookOpen,CalendarDays,ChevronRight,ShieldCheck,Video} from "lucide-react";
import {amountLabel,detailRoute,enrollmentApi,weeklySchedule,modeLabel,platformLabel,protectionApi,protectionRequest,protectionRoute,type Enrollment,type OfferResponse} from "./protectionClient";
import s from "./Protection.module.css";

export function CourseFormulaPicker({courseId,courseSlug,standardPrice,standardAvailable=true,loggedIn,children}:{
  courseId:string;courseSlug:string;standardPrice:string;standardAvailable?:boolean;loggedIn:boolean;children:ReactNode;
}) {
  const router = useRouter();
  const formId = useId();
  const [data, setData] = useState<OfferResponse | null>(null);
  const [loadError,setLoadError] = useState(false);
  const [retry,setRetry] = useState(0);
  const [picked,setPicked] = useState("standard");
  const [accepted,setAccepted] = useState(false);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);setLoadError(false);setPicked("standard");setAccepted(false);setError("");
    protectionRequest<OfferResponse>(protectionApi + "/offers?" + new URLSearchParams({courseId}), {signal:controller.signal})
      .then(result => {
        if (!controller.signal.aborted && Array.isArray(result.offers)) setData(result);
      }).catch(() => {if (!controller.signal.aborted) setLoadError(true);});
    return () => controller.abort();
  },[courseId,retry]);
  const offers = data?.enabled === true ? data.offers.filter(offer => offer.active === true && offer.courseId === courseId && (offer.mode === "live" || offer.mode === "hybrid")) : [];
  const baseAvailable=standardAvailable&&data?.baseAvailable!==false;
  const selected = offers.find(offer => offer.id === picked)||(!baseAvailable?offers[0]:undefined);
  function select(id:string) {setPicked(id);setAccepted(false);setError("");}
  async function enroll() {
    if (!selected || data?.sandboxEnabled !== true || data.owner === true || !accepted || inFlight.current) return;
    if (!loggedIn) {
      router.push("/login?" + new URLSearchParams({next:"/course/" + encodeURIComponent(courseSlug || courseId)}));
      return;
    }
    inFlight.current=true;setBusy(true);setError("");
    try {
      const result=await protectionRequest<{enrollment:Enrollment}>(enrollmentApi,{body:{offerId:selected.id,version:selected.version,acceptTerms:true}});
      if (!result.enrollment?.id) throw new Error("Inscription introuvable. Vérifiez votre espace formation.");
      router.push(detailRoute(result.enrollment.id));
    } catch(err) {setError(err instanceof Error ? err.message : "Inscription impossible.");}
    finally {inFlight.current=false;setBusy(false);}
  }
  if (!offers.length) return <>
    {baseAvailable?children:<section className={s.surface}><strong>Formation en direct</strong><p className={s.muted}>{!data&&!loadError?"Chargement des créneaux…":"Aucun créneau actuellement disponible à la réservation."}</p>{loggedIn&&<Link className={s.secondary} href={protectionRoute}>Mes formations accompagnées</Link>}</section>}
    {loadError && <p className={s.fine}>Formules accompagnées temporairement indisponibles. <button type="button" className={s.secondary} onClick={()=>setRetry(n=>n+1)}>Réessayer</button></p>}
  </>;
  return <section className={s.picker} aria-labelledby={formId}>
    <div className={s.brand}><ShieldCheck className={s.icon} aria-hidden="true"/> Fortia Protection</div>
    <h2 id={formId}>Choisissez votre formule</h2>
    <p className={s.muted}>Choisissez le programme et le prix qui vous conviennent.</p>
    <div className={s.stack} role="radiogroup" aria-label="Formule de formation">
      {baseAvailable&&<article className={s.offer} data-selected={!selected}>
        <label className={s.radio}>
          <input type="radio" name={formId+"-formula"} checked={!selected} onChange={()=>select("standard")} disabled={busy}/>
          <span><strong className={s.headingIcon}><BookOpen className={s.icon} aria-hidden="true"/> Formation à son rythme</strong>
            <span className={s.muted}>Vidéos, supports et quiz disponibles selon le programme, sans séances accompagnées.</span>
            <span className={s.price}>{standardPrice}</span></span>
        </label>
      </article>}
      {offers.map(offer=><article className={s.offer} key={offer.id} data-selected={selected?.id===offer.id}>
        <label className={s.radio}>
          <input type="radio" name={formId+"-formula"} checked={selected?.id===offer.id} onChange={()=>select(offer.id)} disabled={busy}/>
          <span><strong>{offer.title}</strong><span className={s.badge}>{modeLabel(offer.mode)}</span>
          <span className={s.price}>{amountLabel(offer.priceFcfa)}</span>
          <span className={s.muted}>{offer.description}</span></span>
        </label>
        <div className={s.meta}>
          <div><Video className={s.icon} aria-hidden="true"/>{platformLabel(offer.platform)} · {offer.sessions.length} séances</div>
          {!!offer.sessions.length && <div className={s.scheduleSummary}><CalendarDays className={s.icon} aria-hidden="true"/><span><strong>Créneaux récurrents</strong>{[...new Set(offer.sessions.map(weeklySchedule))].slice(0,4).map(slot=><span className={s.slotChip} key={slot}>{slot}</span>)}{new Set(offer.sessions.map(weeklySchedule)).size>4&&<small>Voir tous les horaires ci-dessous</small>}</span></div>}
        </div>
        <details className={s.details} open={offer.id===selected?.id ? true : undefined}>
          <summary>Programme, horaires et paiement</summary>
          <ol>{offer.sessions.map((session,index)=><li key={session.id}>
            <span className={s.badge}>Séance {index+1} · Tranche {session.installment}</span>
            <strong>{session.title}</strong>
            <span className={s.muted}>{weeklySchedule(session)}</span>
            <span>{session.objective}</span>
          </li>)}</ol>
          <p className={s.fine}>Les dates précises du parcours sont établies lors de la réservation de la première tranche. Ce planning hebdomadaire reste la référence.</p>
          <dl className={s.amountDetails}>
            <div><dt>Première tranche</dt><dd>{amountLabel(Math.ceil(offer.priceFcfa/2))}</dd></div>
            <div><dt>Seconde tranche</dt><dd>{amountLabel(Math.floor(offer.priceFcfa/2))}</dd></div>
          </dl>
        </details>
      </article>)}
    </div>
    {!selected ? (baseAvailable?children:null) : <div className={s.surface}>
      <div className={s.headingRow}><strong>Total choisi</strong><span className={s.price}>{amountLabel(selected.priceFcfa)}</span></div>
      <div className={s.notice}>
        <strong>Paiement protégé par étapes</strong>
        <p>{selected.releasePolicy==="completion" ? "Le versement au formateur intervient lorsque la formation entière est validée." : "Chaque tranche peut être libérée après la validation de toutes les séances correspondantes."}</p>
        <p>Les séances sont validées après leur réalisation. En cas de désaccord, signalez un problème : la tranche contestée ne doit pas être libérée. Sans réponse, une validation peut intervenir après un délai de 72 h suivant la notification des preuves vérifiées, si aucun litige n'est ouvert.</p>
        <p>Le lien privé de visioconférence est accessible dans votre espace, après la réservation de la tranche correspondante.</p>
        <p>{data?.sandboxEnabled===true ? "Mode test : aucun argent réel ne sera débité ni versé." : "La réservation avec paiement protégé n’est pas encore disponible. Aucun encaissement réel n’est possible."}</p>
      </div>
      {data?.sandboxEnabled === true && data.owner !== true && <>
        <label className={s.check}><input type="checkbox" checked={accepted} onChange={event=>setAccepted(event.target.checked)} disabled={busy}/><span>J’accepte cette formule, son prix, les horaires et les règles de validation. <Link href="/conditions-utilisation" className="underline">Conditions d'utilisation</Link>.</span></label>
        <button className={s.button} type="button" onClick={()=>void enroll()} disabled={!accepted||busy}>{busy?"Inscription…":loggedIn?"Réserver cette formule (test)":"Me connecter pour réserver"}<ChevronRight className={s.icon} aria-hidden="true"/></button>
      </>}
      {!loggedIn&&data?.sandboxEnabled!==true&&<Link className={s.secondary} href={"/login?"+new URLSearchParams({next:"/course/"+encodeURIComponent(courseSlug||courseId)})}>Me connecter pour réserver un créneau</Link>}
      {data?.owner===true&&<p className={s.fine}>Vous gérez cette formule depuis votre espace formateur.</p>}{error && <div className={s.error} role="alert"><p>{error}</p><button type="button" className={s.secondary} onClick={()=>setRetry(n=>n+1)}>Actualiser les formules</button></div>}
    </div>}
    {loggedIn && <Link className={s.secondary} href={protectionRoute}>Mes formations accompagnées <ChevronRight className={s.icon} aria-hidden="true"/></Link>}
  </section>;
}
