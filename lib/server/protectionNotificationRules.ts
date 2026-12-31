/** Pure scheduling rules. Only the actual enrollment calendar is read. */
const HOUR=3_600_000,MINUTE=60_000;
export const eventKinds=[
  "enrolled","schedule-proposed","schedule-changed","schedule-declined",
  "teacher-confirmed","learner-confirmed","validation-open","auto-confirmed",
  "dispute-opened","dispute-resolved","tranche-paid","reassignment-proposed","reassigned",
  "session-24h","session-1h","session-start","session-unconfirmed","tranche-due","validation-reminder",
] as const;
export type ProtectionNoticeKind=(typeof eventKinds)[number];
export type ProtectionEvent={key:string;userId:string;enrollmentId:string;kind:ProtectionNoticeKind;scheduledAt?:Date;expiresAt?:Date};
type Session={id:string;startAt:string;endAt:string;installment:number;teacherConfirmedAt?:string|null;learnerConfirmedAt?:string|null;autoConfirmedAt?:string|null;evidenceVerifiedAt?:string|null;proposal?:unknown};
type Installment={number:number;status:string};
export type NoticeEnrollment={id:string;learner_id:string;teacher_id:string;status:string;sessions:unknown;installments:unknown;dispute?:unknown};
const asArray=<T>(v:unknown):T[]=>Array.isArray(v)?v as T[]:[];
const iso=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
export function protectedEventIdentity(e:ProtectionEvent) {
  return validId(e.userId)&&validId(e.enrollmentId)&&typeof e.key==="string"&&e.key.length>0&&e.key.length<=400&&eventKinds.includes(e.kind)&&!/[\r\n]/.test(e.key);
}
export const isParticipant=(e:NoticeEnrollment,userId:string)=>e.learner_id===userId||e.teacher_id===userId;
/** Replacement instructor sees ONLY the approved invitation until both agree. */
export function mayReceiveProtectionEvent(e:NoticeEnrollment,userId:string,kind:ProtectionNoticeKind){
  if(isParticipant(e,userId))return true;
  if(kind!=="reassignment-proposed"||e.status!=="reassignment_pending"||!e.dispute||typeof e.dispute!=="object"||!("proposal" in e.dispute))return false;
  const p=e.dispute.proposal;
  return !!p&&typeof p==="object"&&"newTeacherId" in p&&p.newTeacherId===userId&&"approvedAt" in p&&typeof p.approvedAt==="string"&&Number.isFinite(Date.parse(p.approvedAt));
}
export const isScheduledKind=(k:ProtectionNoticeKind)=>["session-24h","session-1h","session-start","session-unconfirmed","tranche-due","validation-reminder"].includes(k);
export function dueProtectionEvents(e:NoticeEnrollment,now:Date):ProtectionEvent[]{
  if(!["active","awaiting_payment"].includes(e.status))return [];
  const current=now.getTime(),rows=asArray<Session>(e.sessions),installments=asArray<Installment>(e.installments);
  const events:ProtectionEvent[]=[];
  const add=(kind:ProtectionNoticeKind,key:string,start:number,end:number,userId=e.learner_id)=>{
    if(current>=start&&current<end)events.push({key,userId,enrollmentId:e.id,kind,scheduledAt:new Date(start),expiresAt:new Date(end)});
  };
  const first=rows.filter(s=>s.installment===1);
  const firstCompleted=first.length>0&&first.every(s=>s.teacherConfirmedAt&&(s.learnerConfirmedAt||s.autoConfirmedAt));
  for(const s of rows){
    const startISO=iso(s.startAt),endISO=iso(s.endAt);
    if(!validId(s.id)||!startISO||!endISO)continue;
    const start=Date.parse(startISO),end=Date.parse(endISO);
    if(end<=start||(s.teacherConfirmedAt&&(s.learnerConfirmedAt||s.autoConfirmedAt)))continue;
    const installment=installments.find(i=>i.number===s.installment);
    if(e.status==="active"&&installment?.status==="reserved"&&!s.teacherConfirmedAt&&!s.learnerConfirmedAt){
      const prefix=s.id+":"+startISO+":"+endISO;
      add("session-24h","session-24h:"+prefix,start-24*HOUR,start-HOUR);
      add("session-1h","session-1h:"+prefix,start-HOUR,start);
      add("session-start","session-start:"+prefix,start,Math.min(end,start+15*MINUTE));
    }
    if(e.status==="active"&&installment?.status==="reserved"&&(!s.teacherConfirmedAt||(!s.learnerConfirmedAt&&!s.autoConfirmedAt))){
      const key="session-unconfirmed:"+s.id+":"+startISO+":"+endISO;
      add("session-unconfirmed",key,end+15*MINUTE,end+24*HOUR);
      if(e.teacher_id!==e.learner_id)add("session-unconfirmed",key,end+15*MINUTE,end+24*HOUR,e.teacher_id);
    }
    if(s.installment===2&&installment?.status==="unpaid"&&firstCompleted&&installments.some(i=>i.number===1&&["reserved","released","settled"].includes(i.status))){
      // A newly accepted reschedule gets a fresh reminder key; repeated cron calls do not.
      add("tranche-due","tranche-due:2:"+s.id+":"+startISO,start-24*HOUR,end);
    }
  }
  return [...new Map(events.map(x=>[x.key+":"+x.userId,x])).values()].filter(protectedEventIdentity);
}
/** Generic, privacy-safe copy. No amount, meeting URL, course title or evidence. */
export function noticeCopy(kind:ProtectionNoticeKind){
 const map:Record<ProtectionNoticeKind,{title:string;message:string;type:"info"|"success"|"warning";email:boolean}>={
 enrolled:{title:"Formation accompagnée enregistrée",message:"Consultez les étapes et les séances de votre formation.",type:"success",email:true},
 "schedule-proposed":{title:"Nouvelle proposition de calendrier",message:"Un changement de séance attend votre réponse.",type:"info",email:true},
 "schedule-changed":{title:"Calendrier de formation mis à jour",message:"Retrouvez les horaires acceptés dans votre espace.",type:"info",email:true},
 "schedule-declined":{title:"Changement de calendrier refusé",message:"Consultez la réponse dans votre espace de formation.",type:"info",email:false},
 "teacher-confirmed":{title:"Séance déclarée réalisée",message:"Consultez la déclaration et validez ou signalez un problème.",type:"info",email:true},
 "learner-confirmed":{title:"Validation de séance reçue",message:"Consultez la progression et les étapes suivantes.",type:"success",email:false},
 "validation-open":{title:"Validation attendue",message:"Une séance attend votre confirmation. Consultez les dates limites et signalez tout problème dans votre espace.",type:"warning",email:true},
 "auto-confirmed":{title:"Validation automatique enregistrée",message:"Une étape est clôturée. Consultez l'historique de votre formation.",type:"info",email:true},
 "dispute-opened":{title:"Dossier Fortia Protection ouvert",message:"Retrouvez les informations et les actions disponibles dans votre espace sécurisé.",type:"warning",email:true},
 "dispute-resolved":{title:"Dossier Fortia Protection mis à jour",message:"Une décision est disponible dans votre espace sécurisé.",type:"info",email:true},
 "tranche-paid":{title:"Tranche enregistrée",message:"Le statut de votre commande de formation a changé. Consultez les détails dans votre espace.",type:"success",email:true},
 "reassignment-proposed":{title:"Nouvelle proposition de suivi",message:"Une proposition de réaffectation attend votre réponse.",type:"info",email:true},
 reassigned:{title:"Suivi de formation mis à jour",message:"Consultez le calendrier et le formateur actuellement attribué.",type:"info",email:true},
 "session-24h":{title:"Séance dans les prochaines 24 heures",message:"Préparez vos supports et consultez le calendrier dans Fortia Hub.",type:"info",email:true},
 "session-1h":{title:"Séance prévue dans moins d'une heure",message:"Ouvrez votre formation pour retrouver les informations de connexion.",type:"info",email:false},
 "session-start":{title:"C'est l'heure de votre séance",message:"Retrouvez le lien de participation dans votre espace de formation.",type:"info",email:false},
 "session-unconfirmed":{title:"Séance passée, confirmation attendue",message:"La séance reste non confirmée. Confirmez si elle a été réalisée, proposez un report ou contactez l’assistance.",type:"warning",email:true},
 "tranche-due":{title:"Prochaine tranche à régler",message:"Vérifiez la prochaine étape et son paiement dans votre espace.",type:"warning",email:true},
 "validation-reminder":{title:"Rappel de confirmation de séance",message:"Vous pouvez valider la séance ou signaler un problème dans votre espace avant l'échéance.",type:"warning",email:true},
 };
 return map[kind];
}

