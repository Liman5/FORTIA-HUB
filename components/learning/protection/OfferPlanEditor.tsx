"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown, CircleCheck, Clock, Info, Plus, Trash2, Video, Wifi } from "lucide-react";
import { blankOffer, blankSession, recurringSessions, fcfa, modeLabel, platformLabel, releaseLabel, splitInstallments, weekdayLabel, type AccompanimentMode, type MeetingPlatform, type Offer, type PlanSession, type ReleasePolicy, type SlotTimezone } from "./instructorModel";
import s from "./OfferPlanEditor.module.css";

export const MAX_OFFERS = 12;
export function newPlan(mode: AccompanimentMode, other: readonly Offer[]): Offer {
  let number = other.filter(o=>o.mode===mode).length+1;
  const used = new Set(other.map(o=>o.title));
  while (used.has(modeLabel[mode]+" · Créneau "+number)) number++;
  return { ...blankOffer(mode), id: crypto.randomUUID(), title: modeLabel[mode]+" · Créneau "+number, active:true,
    description: mode==="hybrid"?"Supports de la formation et accompagnement en visioconférence.":"Séances d'accompagnement en visioconférence.",
    sessions: recurringSessions([1,4],"09:00",60,2,"","Africa/Lome") };
}
function repeated(offer:Offer){ const first=offer.sessions[0]; if(!first)return null;
  const days=[...new Set(offer.sessions.map(s=>s.weekday))].sort((a,b)=>a-b);
  return offer.sessions.every((s,i)=>s.weekday===days[i%days.length]&&s.localTime===first.localTime&&s.durationMinutes===first.durationMinutes&&s.timezone===first.timezone&&s.meetingUrl===first.meetingUrl&&(s.title==="Séance "+(i+1)||!s.title)&&s.objective===first.objective)?{days,time:first.localTime,minutes:first.durationMinutes,count:offer.sessions.length,link:first.meetingUrl,timezone:first.timezone}:null;
}
/** Each offer is a complete alternative schedule and price. */
export function OfferPlanEditor({offers,onChange,disabled=false,allowHybrid=true}:{offers:Offer[];onChange:(offers:Offer[])=>void;disabled?:boolean;allowHybrid?:boolean}){
  const [expanded,setExpanded]=useState<string|null>(offers.length===1&&!offers[0].version?offers[0].id||"legacy-0":null);
  function add(mode:AccompanimentMode){const offer=newPlan(mode,offers);onChange([...offers,offer]);setExpanded(offer.id!);}
  return <section className={s.root} aria-label="Formules accompagnées">
    <div className={s.intro}><span className={s.icon}><CalendarDays/></span><div><h3>Formules accompagnées</h3><p>Facultatif : ajoutez des créneaux à choisir par l’apprenant, chacun avec son tarif.</p></div></div>
    <div className={s.modeButtons}>
      {allowHybrid&&<button type="button" disabled={disabled||offers.length>=MAX_OFFERS} onClick={()=>add("hybrid")}><Video/><span><strong>Ajouter : Hybride</strong><small>Supports + visioconférence</small></span><Plus/></button>}
      <button type="button" disabled={disabled||offers.length>=MAX_OFFERS} onClick={()=>add("live")}><Wifi/><span><strong>Ajouter : En direct</strong><small>Parcours en visioconférence</small></span><Plus/></button>
    </div>
    {!offers.length&&<p className={s.empty}>{allowHybrid?"Aucun créneau accompagné. La formation à son rythme reste disponible.":"Ajoutez au moins un programme en direct pour publier cette formation."}</p>}
    {offers.map((offer,index)=>{const key=offer.id||"legacy-"+index;return <article className={s.card} key={key}>
      <button type="button" aria-expanded={expanded===key} onClick={()=>setExpanded(expanded===key?null:key)} className={s.cardToggle}>
        <span className={s.cardTitle}><strong>{offer.title||modeLabel[offer.mode]}</strong><small>{modeLabel[offer.mode]} · {offer.sessions.length} séances · {offer.active?"Proposée":"Inactive"}</small></span>
        <span className={s.amount}>{offer.priceFcfa>0?fcfa(offer.priceFcfa):"Tarif à définir"}</span><ChevronDown className={s.chevron}/>
      </button>
      {expanded===key&&<PlanFields key={key+":"+(offer.version||0)} offer={offer} disabled={disabled} onChange={values=>onChange(offers.map((item,i)=>i===index?{...item,...values}:item))} onRemove={offer.version?undefined:()=>{onChange(offers.filter((_,i)=>i!==index));setExpanded(null)}}/>}
    </article>})}
    {offers.length>=MAX_OFFERS&&<small>Limite de {MAX_OFFERS} programmes, anciens créneaux désactivés inclus.</small>}
  </section>;
}
type Repeat = NonNullable<ReturnType<typeof repeated>>;
function PlanFields({offer,onChange,onRemove,disabled}:{offer:Offer;onChange:(values:Partial<Offer>)=>void;onRemove?:()=>void;disabled:boolean}){
  const pattern=repeated(offer);
  const [advanced,setAdvanced]=useState(!pattern);
  const [repeat,setRepeat]=useState<Repeat>(pattern||{days:[1,4],time:"09:00",minutes:60,count:2,link:"",timezone:"Africa/Lome"});
  const update=(values:Partial<Repeat>)=>{const next={...repeat,...values};if(values.days&&next.count<next.days.length)next.count=next.days.length;setRepeat(next);onChange({sessions:recurringSessions(next.days,next.time,next.minutes,next.count,next.link,next.timezone)});};
  const sessionPatch=(index:number,values:Partial<PlanSession>)=>onChange({sessions:offer.sessions.map((item,i)=>i===index?{...item,...values}:item)});
  const amounts=splitInstallments(offer.priceFcfa||0);
  return <fieldset className={s.fields} disabled={disabled}>
    <div className={s.two}><label>Tarif total (FCFA)<input inputMode="numeric" type="number" min={2} max={100000000} step={1} placeholder="Ex. 25 000" value={offer.priceFcfa||""} onChange={e=>onChange({priceFcfa:Number(e.target.value)})}/></label>
    <label>Plateforme<select value={offer.platform} onChange={e=>onChange({platform:e.target.value as MeetingPlatform})}>{Object.entries(platformLabel).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label></div>
    {!advanced?<><label>Lien privé {platformLabel[offer.platform]}<input type="url" autoComplete="off" spellCheck={false} maxLength={2048} placeholder="https://…" value={repeat.link} onChange={e=>update({link:e.target.value})}/></label>
      <p className={s.hint}><Info/> Le lien est réservé aux participants autorisés après le paiement.</p>
      <h4>Jour(s) de formation</h4><div className={s.days} role="group" aria-label="Jours de formation">{Object.entries(weekdayLabel).map(([value,label])=>{const day=Number(value),checked=repeat.days.includes(day);return <button type="button" key={value} aria-label={label} aria-pressed={checked} onClick={()=>{if(checked&&repeat.days.length===1)return;update({days:checked?repeat.days.filter(i=>i!==day):[...repeat.days,day].sort((a,b)=>a-b)})}}>{label.slice(0,3)}</button>})}</div>
      <div className={s.three}><label>Heure<input type="time" value={repeat.time} onChange={e=>update({time:e.target.value})}/></label><label>Durée (min)<input inputMode="numeric" type="number" min={5} max={720} value={repeat.minutes||""} onChange={e=>update({minutes:Number(e.target.value)})}/></label><label>Nombre de séances<input inputMode="numeric" type="number" min={2} max={100} value={repeat.count||""} onChange={e=>update({count:Number(e.target.value)})}/></label></div>
      <p className={s.hint}><Clock/> {repeat.days.map(d=>weekdayLabel[d]).join(", ")} · {repeat.time} · {repeat.count||"—"} séances. Les dates sont calculées à la réservation (heure du Togo / UTC+0).</p>
      <button type="button" className={s.secondary} onClick={()=>setAdvanced(true)}>Personnaliser chaque séance</button>
    </>:<><p className={s.hint}>Horaires personnalisés. Modifiez chaque séance ou ajoutez-en une.</p>
      {offer.sessions.map((session,index)=><div className={s.session} key={index}>
        <div className={s.sessionHeader}><strong>Séance {index+1}</strong>{offer.sessions.length>2&&<button type="button" aria-label={"Retirer la séance "+(index+1)} className={s.removeIcon} onClick={()=>onChange({sessions:offer.sessions.filter((_,i)=>i!==index)})}><Trash2/></button>}</div>
        <div className={s.three}><label>Jour récurrent<select value={session.weekday} onChange={e=>sessionPatch(index,{weekday:Number(e.target.value)})}>{Object.entries(weekdayLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Heure locale<input type="time" value={session.localTime} onChange={e=>sessionPatch(index,{localTime:e.target.value})}/></label><label>Durée (min)<input type="number" inputMode="numeric" min={5} max={720} value={session.durationMinutes||""} onChange={e=>sessionPatch(index,{durationMinutes:Number(e.target.value)})}/></label></div>
        <label>Lien privé {platformLabel[offer.platform]}<input type="url" autoComplete="off" value={session.meetingUrl} onChange={e=>sessionPatch(index,{meetingUrl:e.target.value})}/></label>
        <details className={s.optional}><summary>Détails de la séance</summary><div className={s.optionalFields}><label>Titre de la séance<input maxLength={150} value={session.title} onChange={e=>sessionPatch(index,{title:e.target.value})}/></label><label>Objectif / chapitre<textarea rows={2} maxLength={2000} value={session.objective} onChange={e=>sessionPatch(index,{objective:e.target.value})}/></label><label>Fuseau horaire<select value={session.timezone} onChange={e=>sessionPatch(index,{timezone:e.target.value as SlotTimezone})}><option value="Africa/Lome">Togo · UTC+0</option><option value="UTC">UTC</option></select></label></div></details>
      </div>)}
      <button type="button" className={s.secondary} disabled={offer.sessions.length>=100} onClick={()=>{const last=offer.sessions.at(-1);onChange({sessions:[...offer.sessions,{...blankSession(last),title:"Séance "+(offer.sessions.length+1),objective:"Accompagnement sur le programme de formation.",meetingUrl:last?.meetingUrl||""}]})}}><Plus/> Ajouter une séance</button>
    </>}
    <div className={s.amounts}><span>1re tranche <b>{fcfa(amounts[0])}</b></span><span>2e tranche <b>{fcfa(amounts[1])}</b></span></div>
    <details className={s.optional}><summary>Plus d'options</summary><div className={s.optionalFields}>
      <label>Nom de la formule<input maxLength={150} value={offer.title} onChange={e=>onChange({title:e.target.value})}/></label>
      <label>Ce qui est inclus<textarea rows={2} maxLength={2000} value={offer.description} onChange={e=>onChange({description:e.target.value})}/></label>
      <label>Règle de versement<select value={offer.releasePolicy} onChange={e=>onChange({releasePolicy:e.target.value as ReleasePolicy})}>{Object.entries(releaseLabel).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    </div></details>
    <label className={s.toggle}><input type="checkbox" checked={offer.active} onChange={e=>onChange({active:e.target.checked})}/> Proposer ce créneau aux nouvelles inscriptions</label>
    <p className={s.hint}><CircleCheck/> Les apprenants déjà inscrits gardent leur tarif et calendrier.</p>
    {onRemove&&<button className={s.remove} type="button" onClick={onRemove}><Trash2/> Retirer ce créneau</button>}
  </fieldset>
}
