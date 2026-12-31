"use client";
import {Atelier} from "../Atelier";
import {useState,useEffect,useRef,type ReactNode} from "react";
import {ArrowLeft,ArrowRight,Save,CloudUpload,ChevronUp,ChevronDown,Trash2,Plus,Video,Headphones,FileText,AlignLeft,PenLine,ClipboardCheck,Image as Picture} from "lucide-react";
import {useAuth,useCatalog} from "@/lib/store/domains/contexts";
import {asset,kinds,formats,limits,type Media,cleanXof,weight,totals,duration,durationSeconds,normalize} from "@/lib/data/studio";
import {pedagogy,defaultRule} from "@/lib/data/pedagogy";
import {QuizBuilder,type Question} from "./QuizBuilder";
import {files,fetchDraft,saveDraft,removeDraft,allDrafts,studioRequest,transfer,selectMedia,type LocalFile,type Draft,type Lesson,type Chapter} from "@/lib/services/studioDrafts";
import s from "./Studio.module.css";
import { OfferPlanEditor, newPlan } from "./protection/OfferPlanEditor";
import { checkOffers, loadOffers, saveOffers } from "./protection/offerClient";
import { fcfa } from "./protection/instructorModel";
const steps=["Infos","Contenu","Quiz","Publication"],uid=()=>crypto.randomUUID();
const labels={video:"Vidéo",audio:"Audio",article:"Texte",exercise:"Exercice",pdf:"PDF",quiz:"Quiz",cover:"Couverture",demo:"Vidéo de présentation · 30 secondes · 30 Mo maximum"};
const icons={video:Video,audio:Headphones,pdf:FileText,article:AlignLeft,exercise:PenLine,quiz:ClipboardCheck,cover:Picture,demo:Video};
const languages:Record<string,string>={fr:"Français",en:"Anglais",ar:"Arabe",es:"Espagnol",pt:"Portugais",de:"Allemand",zh:"Chinois",hi:"Hindi",und:"Autre langue"};
type Info={rate:number;capacity:number;used:number;reserved:number;categories:string[];limits:typeof limits;inventory:{contentType:string;size:number}[]};
function preview(url:string,kind:Media){return kind==="cover"?<img alt="Couverture" src={url}/>:kind==="pdf"?<a target="_blank" rel="noreferrer" href={url}>Consulter le PDF</a>:kind==="audio"?<audio controls src={url}/>:<video controls playsInline preload="metadata" src={url}/>}
function FileField({kind,item,existing,change,report}:{kind:Media;item?:LocalFile;existing?:string;change:(v?:LocalFile)=>void;report:(msg:string)=>void}){
 const [url,set]=useState(""),[loading,busy]=useState(false);const Icon=icons[kind];
 useEffect(()=>{const path=item?URL.createObjectURL(item.file):"";set(path);return()=>{if(path)URL.revokeObjectURL(path)}},[item])
 return <div className={s.file}><b><Icon size={20}/>{labels[kind]}</b>
 {url&&preview(url,kind)}{!url&&existing&&(existing.startsWith("/")||kind==="cover")&&preview(existing,kind)}
 {existing&&!url&&!existing.startsWith("/")&&kind!=="cover"&&<button onClick={async()=>{try{const r=await fetch(existing,{cache:"no-store"});const data=await r.json();if(!data.url)throw Error();set(data.url)}catch{report("Aperçu indisponible.")}}}>Consulter le support enregistré</button>}
 {item&&<small>{item.file.name} · {weight(item.size)} {item.seconds>0&&"· "+duration(item.seconds)}</small>}
 <div className={s.row}><label className={s.pick}><CloudUpload size={18}/>{loading?"Analyse…":item||existing?"Remplacer":"Choisir un fichier"}<input type="file" disabled={loading} accept={formats[kind].join(",")} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;e.target.value="";busy(true);try{const value=await selectMedia(f,kind);change(value);report("✓ Fichier sélectionné sur cet appareil.")}catch(error){report((error as Error).message)}finally{busy(false)}}}/></label>{(item||existing)&&<button onClick={()=>change()}><Trash2 size={16}/> Retirer</button>}</div></div>
}
function move<T>(list:T[],i:number,j:number){const copy=list.slice();copy.splice(j,0,...copy.splice(i,1));return copy}
function Order({i,count,change,remove}:{i:number;count:number;change:(j:number)=>void;remove:()=>void}){return <div className={s.row}><button disabled={!i} aria-label="Monter" onClick={()=>change(i-1)}><ChevronUp/></button><button aria-label="Descendre" disabled={i===count-1} onClick={()=>change(i+1)}><ChevronDown/></button><button aria-label="Supprimer" onClick={()=>{if(confirm("Retirer cet élément du brouillon ?"))remove()}}><Trash2/></button></div>}
export function DraftList({owner}:{owner:string}){
const [list,set]=useState<Draft[]>([]),[error,warn]=useState("");
useEffect(()=>{if(owner)allDrafts(owner).then(v=>set(v.sort((a,b)=>b.modified-a.modified))).catch(()=>warn("Stockage local indisponible."))},[owner]);
return <div className={s.studio}><h2>Mes brouillons</h2><p>Ils restent sur cet appareil. Effacer les données du navigateur les supprime.</p>{error||!list.length&&"Aucun brouillon enregistré."}{list.filter(d=>d.owner===owner).map(d=><DraftCard key={d.id} d={d} discard={()=>set(list.filter(v=>v.id!==d.id))}/>)}</div>
}
function DraftCard({d,discard}:{d:Draft;discard:()=>void}){
 const [url,set]=useState("");useEffect(()=>{if(!d.cover)return;const u=URL.createObjectURL(d.cover.file);set(u);return()=>URL.revokeObjectURL(u)},[d]);
 const t=totals(d.chapters,files(d));return <article>{(url||d.image)&&<img style={{maxHeight:110}} src={url||d.image} alt=""/>}<h3>{d.title||"Sans titre"}</h3><small>{new Date(d.modified).toLocaleString("fr-FR")} · {steps[d.step]} · {d.policy.baseAvailable===false?"En direct · "+(d.accompaniedOffers?.length||0)+" créneaux":d.chapters.length+" chap. · "+t.lessons+" leçons"} · {weight(t.size)}</small><div className={s.row}><a href={"/instructor/studio?draft="+d.id}>Continuer</a><button onClick={async()=>{if(confirm("Supprimer le brouillon et ses fichiers locaux ?")){await removeDraft(d.owner,d.id);discard()}}}>Supprimer</button></div></article>
}
type RemoteLesson={id:string;title:string;type:string;content:string;duration:string;videoUrl:string};
export default function Studio(){
 const {userProfile,isUserLoggedIn}=useAuth();
 return <StudioBody key={isUserLoggedIn ? userProfile?.id || "visitor" : "visitor"} />;
}
function StudioBody(){
 const {userProfile,isUserLoggedIn,sessionChecking}=useAuth(),{trainingCenters,instructorCenter,courseCategories}=useCatalog();
 const owner=isUserLoggedIn?userProfile?.id:"";
 const center=trainingCenters.find(c=>c.ownerId===owner&&c.status==="active")?.id||(instructorCenter?.ownerId===owner?instructorCenter?.id:"");
 const [d,set]=useState<Draft>(),[info,details]=useState<Info>(),[msg,report]=useState(""),[status,notify]=useState(""),[busy,wait]=useState(false),[code,secret]=useState(""),[objective,goal]=useState(""),[pick,choose]=useState(""),[progress,show]=useState<Record<string,number>>({}),[completed,done]=useState("");
 const start=useRef(false),lock=useRef(false);
 const [plansState,plansStatus]=useState<"loading"|"ready"|"unavailable">("loading"),[plansRetry,retryPlans]=useState(0),[plansNotice,plansWarn]=useState("");
 useEffect(()=>{if(!owner||!center||start.current)return;start.current=true;
 (async()=>{
 const p=new URLSearchParams(location.search),saved=p.get("draft"),course=p.get("course")||undefined;
 const local=saved?await fetchDraft(owner,saved):null;if(saved&&!local)throw Error("Brouillon introuvable pour ce compte.");
 const id=local?.id||uid();
 const draft:Draft=local||{id,owner,center,course,step:0,title:"",modified:0,description:"",fullDescription:"",category:"",categoryLabel:"",level:"Debutant",free:false,price:"",objectives:[],image:"",chapters:[],quiz:[],accompaniedOffers:course?undefined:[],offersDirty:false,policy:pedagogy.parse({language:"fr",offline:true,threshold:90})};
 if(local||!course)set(draft);
 const info:Info=await studioRequest({action:"info",center:draft.center,draft:id,course:draft.course});
 details(info);
 if(course&&!local){
 const result=await(await fetch("/api/catalog/course/"+course,{cache:"no-store"})).json();
 const c=result.data;if(!result.success||c.instructorId!==owner||!c.version||c.quiz.some((q:Question)=>q.correctAnswer===undefined))throw Error("Formation inaccessible.");
 const policy=pedagogy.parse(c.pedagogy);
 const price=String(policy.priceXof??Math.round(c.price*info.rate));
 set({...draft,version:c.version,title:c.title,price,originalXof:price,original:c.price,free:!c.price,description:c.description,fullDescription:c.fullDescription,level:c.level,category:c.category?.code||c.categoryId,categoryLabel:c.categoryLabel,objectives:c.learningOutcomes,image:c.image,policy,quiz:c.quiz.map((q:Question,i:number)=>({...q,rule:policy.rules[i]||defaultRule})),chapters:c.chapters.map((ch:{id:string;title:string;lessons:RemoteLesson[]})=>({id:ch.id,title:ch.title,lessons:(ch.lessons as RemoteLesson[]).map(l=>({id:l.id,title:l.title,text:l.content.replace(/^Exercice · /,""),kind:l.type!=="article"?l.type:l.content==="audio"?"audio":l.content==="pdf"||/\.pdf$/i.test(l.videoUrl)?"pdf":l.content.startsWith("Exercice · ")?"exercise":"article",seconds:durationSeconds(l.duration),existing:!!l.videoUrl}))}))})
 }
 })().catch(e=>report(e.message))
 },[owner,center])
 useEffect(()=>{
 if(!d||d.owner!==owner)return;
 if(d.accompaniedOffers!==undefined){plansStatus("ready");return;}
 if(!d.course){plansStatus("ready");return;}
 const ctrl=new AbortController(),draftId=d.id;
 plansStatus("loading");plansWarn("");
 loadOffers(d.course,ctrl.signal).then(data=>{if(ctrl.signal.aborted)return;
 if(data.editable===false){plansStatus("unavailable");plansWarn("Vous ne pouvez pas modifier les créneaux de cette formation.");return;}
 set(previous=>previous?.id===draftId&&previous.accompaniedOffers===undefined?{...previous,accompaniedOffers:data.offers,offersDirty:false}:previous);
 plansStatus("ready");
 }).catch(e=>{if(!ctrl.signal.aborted){plansStatus("unavailable");plansWarn(e.message);}});
 return()=>ctrl.abort();
 },[d?.id,d?.course,d?.accompaniedOffers===undefined,owner,plansRetry]);
 async function save(v:Draft){try{await saveDraft(v);notify("✓ Brouillon enregistré sur cet appareil.");history.replaceState(history.state,"","/instructor/studio?draft="+v.id);return true}catch{notify("Sauvegarde impossible. Vérifiez l’espace disponible.");return false}}
 useEffect(()=>{if(!d||busy||completed||d.owner!==owner)return;const timer=setTimeout(()=>{if(!lock.current)void save(d)},700);return()=>clearTimeout(timer)},[d,busy,completed,owner]);
 if(completed)return <main className={s.studio}><Atelier motif="success"/><h1>Formation enregistrée sur le serveur</h1><p>{d?.offersDirty||d?.accompaniedOffers?.length?"Le programme de base et les créneaux accompagnés ont été enregistrés.":"Le programme de base a été enregistré."}</p><div className={s.row}><a href={"/instructor/protection?courseId="+encodeURIComponent(completed)}>Voir les formules et le calendrier</a><a href="/professional?tab=courses">Mes formations</a></div></main>
 if(!d||d.owner!==owner)return <main className={s.studio}><a href="/professional?tab=courses">← Espace formateur</a><p>{msg||(!sessionChecking&&!owner?"Connectez-vous au compte formateur.":!center?"Chargement du centre actif…":"Chargement…")}</p></main>;
 const patch=(v:Partial<Draft>)=>{set(prev=>prev&&({...prev,...v}));notify("Modifications locales…")};
 const policy=(v:Partial<Draft["policy"]>)=>patch({policy:{...d.policy,...v}});
 const chapter=(i:number,v:Partial<Chapter>)=>patch({chapters:d.chapters.map((c,k)=>k===i?{...c,...v}:c)});
 const directOnly=d.policy.baseAvailable===false;
 const modeSteps=directOnly?[0,3]:[0,1,2,3],currentStep=Math.max(0,modeSteps.indexOf(d.step));
 const list=files(directOnly?{...d,chapters:[],quiz:[]}:d),t=totals(directOnly?[]:d.chapters,list),available=info?info.capacity-info.used-info.reserved:0;
 const heading=<p>{d.chapters.length} chap. · {t.lessons} leçons · {duration(t.seconds)} · {t.videos} vidéos · {t.docs} PDF · {new Set(d.quiz.map(q=>q.rule.scope)).size} quiz · {weight(t.size)}</p>;
 const planChange=(offers:NonNullable<Draft["accompaniedOffers"]>)=>patch({accompaniedOffers:offers,offersDirty:true});
 async function finishPlans(v:Draft,courseId:string,publish:boolean){
 const pending={...v,savedBaseCourseId:courseId,savedBasePublish:publish};
 set(pending);
 if(v.offersDirty||v.policy.baseAvailable===false){
  report("Enregistrement des créneaux…");
  if(!await save(pending))throw Error("Le programme est déjà enregistré. Libérez de l’espace local avant de réessayer les créneaux.");
  await saveOffers(courseId,v.accompaniedOffers||[],v.policy.baseAvailable===false?publish:undefined);
 }
 done(courseId);await removeDraft(v.owner,v.id).catch(()=>{});window.dispatchEvent(new Event("fortia:rights"));
 }
 async function retrySavedPlans(v:Draft){
 if(lock.current||!v.savedBaseCourseId)return;
 lock.current=true;wait(true);
 try{await finishPlans(v,v.savedBaseCourseId,v.savedBasePublish===true);}catch(error){report("Le programme de base est déjà enregistré. "+(error as Error).message);lock.current=false;}finally{wait(false);}
 }
 if(d.savedBaseCourseId)return <main className={s.studio}>
 <header><div className={s.row}><h1>Créneaux à enregistrer</h1><button disabled={busy} onClick={async()=>{if(await save(d))location.assign("/professional?tab=courses")}}>Retour</button></div></header>
 <p className={s.notice} role="status">Le programme de base est déjà enregistré. Il reste à confirmer les créneaux accompagnés. Le brouillon est conservé : aucun cours en double ne sera créé.</p>
 {msg&&<p role="alert">{msg}</p>}
 <OfferPlanEditor offers={d.accompaniedOffers||[]} disabled={busy} onChange={planChange} allowHybrid={!directOnly}/>
 <div className={s.row}><button className={s.primary} disabled={busy} onClick={()=>void retrySavedPlans(d)}>{busy?"Enregistrement…":"Réessayer les créneaux"}</button>
 <button disabled={busy} onClick={async()=>{if(!confirm("Recharger les créneaux enregistrés ? Les modifications locales non confirmées seront remplacées."))return;wait(true);try{const data=await loadOffers(d.savedBaseCourseId!);patch({accompaniedOffers:data.offers,offersDirty:true});report("✓ Créneaux rechargés.");}catch(e){report((e as Error).message)}finally{wait(false)}}}>Recharger les créneaux du serveur</button></div></main>;
 async function finish(v:Draft,publish:boolean){
 if(lock.current)return;
 const liveOnly=v.policy.baseAvailable===false;
 const plans=v.accompaniedOffers||[];
 if(v.offersDirty||liveOnly){const invalid=checkOffers(plans);if(invalid){patch({step:0});return report(invalid);}}
 const livePlans=plans.filter(o=>o.active&&o.mode==="live");
 if(liveOnly&&(!livePlans.length||plans.some(o=>o.mode==="hybrid"&&o.active))){patch({step:0});return report("Une formation uniquement en visioconférence doit proposer au moins un créneau en direct, avec un tarif valide.");}
 const basePrice=liveOnly?Math.min(...livePlans.map(o=>o.priceFcfa)):v.free?0:Number(v.price);
 if(!v.title.trim()||!v.description.trim()||!v.category||!liveOnly&&(!v.free&&!Number(v.price)||!t.lessons||v.chapters.some(c=>!c.title.trim()||!c.lessons.length||c.lessons.some(l=>!l.title.trim()||["video","audio","pdf"].includes(l.kind)&&!l.existing&&!l.local||["article","exercise"].includes(l.kind)&&!l.text.trim()))))return report(liveOnly?"Complétez le titre, la description, la catégorie et un créneau en direct.":"Complétez le titre, la description, la catégorie, le prix et les leçons.");
 if(!liveOnly&&v.protection==="set"&&code.trim().length<4)return report("Saisissez le code hors connexion dans Infos.");
 lock.current=true;wait(true);report("Vérification du quota…");
 try{
 if(!await save(v))throw Error("Libérez de l’espace local pour conserver votre travail.");
 const base={center:v.center,course:v.course,draft:v.id};
 const result=await studioRequest({...base,action:"reserve",files:list.map(a=>asset.parse(a))});
 let savedCourseId=typeof result.result==="string"?result.result:"";
 if(!result.result){
 for(const a of list){
 const update=(n:number)=>show(old=>({...old,[a.id]:n}));
 if(!result.ready.includes(a.id)){
 report("Envoi · "+a.file.name);
 const r=await studioRequest({...base,action:"upload",file:a.id});
 if(!r.ready){await transfer(r.url,a,update);await studioRequest({...base,action:"seal",file:a.id})}
 }update(a.size)
 }
 report("Enregistrement du programme…");
 const finalResult=await studioRequest({...base,action:"finish",form:{...v,accompaniedOffers:undefined,offersDirty:undefined,savedBaseCourseId:undefined,savedBasePublish:undefined,cover:undefined,demo:undefined,price:basePrice,protection:liveOnly?"keep":v.protection,code:!liveOnly&&v.protection==="set"?code.trim():undefined,publish:liveOnly?false:publish,removeCover:!v.image&&!v.cover,policy:{...v.policy,...(liveOnly?{offline:false,certificate:false}:{}),rules:liveOnly?[]:v.quiz.map(q=>q.rule)},quiz:liveOnly?[]:v.quiz,chapters:(liveOnly?[]:v.chapters).map(c=>({...c,lessons:c.lessons.map(l=>({...l,file:l.local?.id,local:undefined}))}))}})
 savedCourseId=typeof finalResult.result==="string"?finalResult.result:"";
 }
 if(!savedCourseId)throw Error("Identifiant de formation non confirmé. Réessayez.");
 await finishPlans(v,savedCourseId,publish)
 }catch(e){report((e as Error).message);lock.current=false}finally{wait(false)}
 }
 const transferred=list.reduce((n,a)=>n+(progress[a.id]||0),0)
 return <main className={s.studio}>
 <header><div className={s.row}><button aria-label="Retour aux formations" disabled={busy} onClick={async()=>{if(await save(d))location.assign("/professional?tab=courses")}}><ArrowLeft/></button><h1>{d.title||"Nouvelle formation"}</h1><button disabled={busy} onClick={()=>save(d)}><Save size={16}/> Brouillon</button></div><small role="status">{status}</small>
 <nav data-short={directOnly}>{modeSteps.map((i,index)=><button key={i} disabled={busy} aria-pressed={d.step===i} onClick={()=>patch({step:i})}>{index+1} · {steps[i]}</button>)}</nav><progress max={modeSteps.length} value={currentStep+1}/></header>
 {msg&&<p className={msg.startsWith("✓")?s.ok:s.notice} role="alert">{msg}</p>}
 <fieldset disabled={busy}>
 {d.step===0&&<><h2>Informations générales</h2> <label>Titre de la formation<input value={d.title} onChange={e=>patch({title:e.target.value})}/></label>
<label>Catégorie<select value={d.category} onChange={e=>patch({category:e.target.value,categoryLabel:e.target.selectedOptions[0].text})}><option value="">Choisir</option>{courseCategories.map(c=><option key={c.id} value={c.code}>{c.label}</option>)}</select></label>
 <label>Présentation courte<textarea value={d.description} onChange={e=>patch({description:e.target.value})}/></label><section className={s.formulaBase}>
 <h3>Comment se déroule la formation ?</h3>
 <div className={s.modeChoices} role="group" aria-label="Type de formation"><button type="button" disabled={Boolean(d.course)&&directOnly} aria-pressed={!directOnly} onClick={()=>policy({baseAvailable:true})}>À son rythme / Hybride</button><button type="button" disabled={Boolean(d.course)&&!directOnly} aria-pressed={directOnly} onClick={()=>{if(d.accompaniedOffers?.some(o=>o.mode==="hybrid"))return report("Retirez les créneaux hybrides avant de choisir le direct uniquement.");const offers=d.accompaniedOffers||[];patch({policy:{...d.policy,baseAvailable:false},accompaniedOffers:offers.length?offers:[newPlan("live",[])],offersDirty:true,step:0});}}>En direct uniquement</button></div>
 <p>{directOnly?"Pas besoin de vidéo enregistrée ni de quiz : indiquez le prix et les horaires des séances ci-dessous.":"La formation autonome est disponible, avec des options hybrides ou en direct si vous le souhaitez."}</p>
 {d.course&&<small>Le type de formation déjà enregistré est conservé pour protéger les accès existants.</small>}
 </section>
 {!directOnly&&<section className={s.formulaBase}><h3>À son rythme</h3><p>Les apprenants suivent les vidéos, fichiers PDF et quiz de votre programme, quand ils le souhaitent.</p> <label className={s.row}><input type="checkbox" role="switch" checked={d.free} onChange={e=>patch({free:e.target.checked})}/>Proposer cette formation gratuitement</label>
 {d.free?<p>Les apprenants pourront accéder à cette formation sans effectuer de paiement.</p>:<label>Prix (FCFA)<input inputMode="numeric" value={d.price?Number(d.price).toLocaleString("fr-FR"):""} onChange={e=>patch({price:cleanXof(e.target.value)})}/><details><summary>Détail du prix (facultatif)</summary><small>XOF · {info?.rate} FCFA pour 1 USD. {d.original!==undefined&&d.price===d.originalXof?"Prix historique conservé.":info&&d.price?"Montant après arrondi au centime USD · "+Math.round(Math.round(Number(d.price)*100/info.rate)*info.rate/100)+" FCFA":""}</small></details></label>}
</section>}
 {plansState==="ready"?<OfferPlanEditor key={directOnly?"direct":"base"} offers={d.accompaniedOffers||[]} onChange={planChange} disabled={busy} allowHybrid={!directOnly}/>:<section className={s.formulaBase}><h3>Formules accompagnées</h3><p role="status">{plansState==="loading"?"Chargement des créneaux…":plansNotice||"Les créneaux de cette formation ne sont pas modifiables actuellement."}</p>{plansState==="unavailable"&&<button type="button" onClick={()=>retryPlans(n=>n+1)}>Réessayer</button>}</section>}
 <h3>Image et vidéo de présentation</h3><div className={s.grid}>
 <FileField kind="demo" item={d.demo} existing={d.course&&!d.removeDemo?location.origin+"/api/academy/previews/"+d.course+"?edit=1":undefined} change={demo=>patch({demo,removeDemo:!demo})} report={report}/>
 <FileField kind="cover" item={d.cover} existing={d.image||undefined} change={cover=>patch({cover,image:""})} report={report}/></div>
<details className={s.advanced}><summary>Informations et options supplémentaires</summary><div className={s.grid}> <label>Sous-catégorie<input list="subs" placeholder="Choisir ou proposer" value={d.policy.subcategory} onChange={e=>policy({subcategory:e.target.value})} onBlur={()=>policy({subcategory:info?.categories.find(c=>normalize(c)===normalize(d.policy.subcategory))||d.policy.subcategory.trim()})}/><datalist id="subs">{info?.categories.map(c=><option key={c}>{c}</option>)}</datalist></label>
 <label>Langue<input list="langs" value={languages[d.policy.language]||d.policy.language} onFocus={e=>e.target.select()} onChange={e=>policy({language:Object.keys(languages).find(k=>languages[k]===e.target.value)||e.target.value})}/><datalist id="langs">{Object.values(languages).map(l=><option key={l}>{l}</option>)}</datalist></label>
 <label>Niveau<select value={d.level} onChange={e=>patch({level:e.target.value})}>{[...new Set([d.level,"Debutant","Intermediaire","Avance","Expert","Tous_niveaux"])].map(l=><option key={l}>{l}</option>)}</select></label></div>
<label>Description complète<textarea value={d.fullDescription} onChange={e=>patch({fullDescription:e.target.value})}/></label>
 <h3>Objectifs pédagogiques</h3>{d.objectives.map((o,i)=><div key={i} className={s.row}>{o}<button aria-label="Supprimer cet objectif" onClick={()=>patch({objectives:d.objectives.filter((_,j)=>i!==j)})}><Trash2/></button></div>)}
 <div className={s.row}><input placeholder="Objectif" value={objective} onChange={e=>goal(e.target.value)}/><button disabled={!objective.trim()} onClick={()=>{patch({objectives:[...d.objectives,objective.trim()]});goal("")}}>Ajouter un objectif</button></div>
 <label>Public concerné<small>À qui s'adresse cette formation ? Indiquez les personnes qui pourront bénéficier de votre cours.</small><textarea value={d.policy.audience} onChange={e=>policy({audience:e.target.value})}/></label>
 <label>Prérequis<small>Quelles connaissances, compétences ou quels équipements sont nécessaires avant de commencer cette formation ?</small><textarea value={d.policy.prerequisites} onChange={e=>policy({prerequisites:e.target.value})}/></label>
 <button onClick={()=>policy({prerequisites:"Aucun prérequis"})}>Aucun prérequis</button>
 {!directOnly&&<><label className={s.row}><input type="checkbox" checked={d.policy.offline!==false} onChange={e=>policy({offline:e.target.checked})}/>Autoriser les copies hors connexion</label>
 {d.policy.offline!==false&&<><label>Protection des copies<select value={d.protection||"keep"} onChange={e=>patch({protection:e.target.value as Draft["protection"]})}><option value="keep">{d.course?"Conserver les codes actuels":"Sans code"}</option><option value="set">Définir ou remplacer le code</option><option value="remove">Désactiver le code</option></select></label>{d.protection==="set"&&<label>Code à transmettre aux apprenants<input type="password" autoComplete="new-password" value={code} onChange={e=>secret(e.target.value)}/><small>Le code reste hors du brouillon. Ressaisissez-le avant publication.</small></label>}</>}
 <label>Lecture minimale des vidéos et audios · {d.policy.threshold||90} %<input type="range" min={50} max={100} value={d.policy.threshold||90} onChange={e=>policy({threshold:+e.target.value})}/></label></>}</details></>}
{!directOnly&&d.step===1&&<><h2>Programme</h2>{heading}
 {d.chapters.map((c,i)=><details open key={c.id} draggable onDragStart={e=>e.dataTransfer.setData("chapter",String(i))} onDragOver={e=>e.preventDefault()} onDrop={e=>{const from=e.dataTransfer.getData("chapter");if(from!=="")patch({chapters:move(d.chapters,+from,i)})}}>
 <summary>{i+1}. {c.title||"Chapitre"} · {c.lessons.length} leçons · {duration(totals([c],[]).seconds)}</summary>
 <input aria-label="Titre du chapitre" value={c.title} onChange={e=>chapter(i,{title:e.target.value})}/>
 <Order i={i} count={d.chapters.length} change={j=>patch({chapters:move(d.chapters,i,j)})} remove={()=>patch({chapters:d.chapters.filter(a=>a!==c)})}/>
 {c.lessons.map((l,j)=>{
 const change=(v:Partial<Lesson>)=>chapter(i,{lessons:c.lessons.map(a=>a.id===l.id?{...a,...v}:a)});
 const Icon=icons[l.kind];
 return <article key={l.id} draggable onDragStart={e=>{e.stopPropagation();e.dataTransfer.setData(c.id,String(j))}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.stopPropagation();const from=e.dataTransfer.getData(c.id);if(from!=="")chapter(i,{lessons:move(c.lessons,+from,j)})}}>
 <div className={s.row}><b><Icon/> {i+1}.{j+1} · {labels[l.kind]}</b><Order i={j} count={c.lessons.length} change={k=>chapter(i,{lessons:move(c.lessons,j,k)})} remove={()=>chapter(i,{lessons:c.lessons.filter(a=>a!==l)})}/></div>
 <input placeholder="Titre de la leçon" value={l.title} onChange={e=>change({title:e.target.value})}/>
 {["video","audio","pdf"].includes(l.kind)?<FileField kind={l.kind as Media} item={l.local} existing={l.existing?location.origin+"/api/academy/lessons/media/"+l.id:undefined} change={local=>change({local,existing:false,seconds:Math.round(local?.seconds||l.seconds)})} report={report}/>:l.kind==="quiz"?<button onClick={()=>patch({step:2})}>Configurer les questions</button>:<textarea placeholder="Contenu" value={l.text} onChange={e=>change({text:e.target.value})}/>}
 {!["video","audio"].includes(l.kind)&&<label>Durée estimée en minutes<input type="number" min="0" value={l.seconds/60} onChange={e=>change({seconds:Math.max(0,Number(e.target.value)*60)})}/></label>}
 </article>})}
 <button onClick={()=>choose(pick===c.id?"":c.id)}><Plus/> Ajouter une leçon</button>
 {pick===c.id&&<div className={s.row}>{kinds.map(kind=>{const Icon=icons[kind];return <button key={kind} onClick={()=>{chapter(i,{lessons:[...c.lessons,{id:uid(),kind,seconds:0,title:"",text:""}]});choose("");report("✓ Leçon ajoutée localement.")}}><Icon/>{labels[kind]}</button>})}</div>}
 </details>)}
 <button className={s.primary} onClick={()=>{patch({chapters:[...d.chapters,{id:uid(),title:"Chapitre "+(d.chapters.length+1),lessons:[]}]});report("✓ Chapitre ajouté localement.")}}><Plus/> Ajouter un chapitre</button></>}
 {!directOnly&&<div hidden={d.step!==2}><QuizBuilder chapters={d.chapters} items={d.quiz} change={quiz=>patch({quiz})}/></div>}
 {d.step===3&&<><h2>{d.title||"Aperçu de la formation"}</h2><p>{d.description}</p>{!directOnly&&heading}
 <b>{directOnly?"Tarifs selon le créneau":d.free?"Formation gratuite":Number(d.price).toLocaleString("fr-FR")+" FCFA"}</b>
 {!directOnly&&d.chapters.map(c=><details key={c.id}><summary>{c.title}</summary>{c.lessons.map(l=><p key={l.id}>{l.title} · {labels[l.kind]} · {duration(l.seconds)}</p>)}</details>)}
 {!directOnly&&<label className={s.row}><input type="checkbox" checked={d.policy.certificate} onChange={e=>policy({certificate:e.target.checked})}/>Attestation après validation du programme</label>}
 <h3>Formules proposées</h3>{!directOnly&&<p>À son rythme · {d.free?"Gratuite":fcfa(Number(d.price)||0)}</p>}{(d.accompaniedOffers||[]).filter(offer=>offer.active).map(offer=><p key={offer.id}>{offer.title} · {fcfa(offer.priceFcfa)} · {offer.sessions.length} séances</p>)}<button type="button" onClick={()=>patch({step:0})}>Modifier les formules</button>
 <h3>Stockage</h3><p>Disponible · {weight(available)} — Après envoi · {weight(available-t.size)}</p>
 <small>{Object.entries(info?.limits||limits).map(([k,v])=>labels[k as Media]+" "+v+" Mo").join(" · ")}</small>
 {available<t.size&&<a href="/professional?tab=storage">Acheter du stockage</a>}
 <progress max={t.size||1} value={transferred}/><p>{weight(transferred)} / {weight(t.size)} · {list.filter(a=>progress[a.id]!==a.size).length} fichiers restants</p>
 {list.map(a=><div key={a.id}><small>{a.file.name} · {progress[a.id]===a.size?"Transféré":progress[a.id]?"En cours":"En attente"}</small><progress max={a.size} value={progress[a.id]||0}/></div>)}
 {!d.course&&<button onClick={()=>finish(d,false)}>Enregistrer sur le serveur sans publier</button>}</>}
 </fieldset>
 <footer><button disabled={busy||currentStep===0} onClick={()=>patch({step:modeSteps[currentStep-1]})}><ArrowLeft/> Précédent</button><button className={s.primary} disabled={busy||d.step===3&&(!info||available<t.size)} onClick={()=>d.step===3?finish(d,true):patch({step:modeSteps[currentStep+1]})}>{busy?"Envoi…":d.step===3?"Publier":"Suivant"} <ArrowRight/></button></footer>
 </main>
}
