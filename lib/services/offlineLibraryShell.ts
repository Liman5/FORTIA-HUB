import { activeOfflineOwner, localAccountOwner, lockOfflineSession, offlineLeaseState, OFFLINE_LEASE_EVENT, verifiedOfflineOwner } from "./offlineSession";
import { deleteLessonOffline, listOffline, loadOfflineVideoUrl, type OfflineListRecord, type LoadedOfflineVideo } from "./offlineVideo";

const status = document.querySelector<HTMLElement>("#status")!;
const list = document.querySelector<HTMLElement>("#copies")!;
const player = document.querySelector<HTMLElement>("#reader")!;
const returnLink = document.querySelector<HTMLAnchorElement>("#retry")!;
const lockButton = document.querySelector<HTMLButtonElement>("#lock")!;
const verifyButton = document.querySelector<HTMLButtonElement>("#verify")!;
const connection = document.querySelector<HTMLElement>("#connection")!;
const labels = { ready: "Prêt à lire", partial: "Téléchargement partiel", expired: "Autorisation expirée", broken: "Copie indisponible", unverified: "Ancienne copie · renouveler en ligne" };
let owner: string | null = null;
let current: LoadedOfflineVideo | undefined;
let closePdf: (() => void) | undefined;
let operation = 0;
let opening = false;

function say(text: string) { status.textContent = text; }
function updateConnection() {
  connection.textContent = navigator.onLine ? "Connexion disponible" : "Hors connexion";
  connection.dataset.online = String(navigator.onLine);
}
function restricted() {
  const messages = {
    ready: "Vérification locale en cours.",
    "signed-out": "Aucun compte vérifié sur cet appareil. Connectez-vous une première fois en ligne.",
    missing: "L'autorisation locale manque. Connectez-vous pour la vérifier ; vos fichiers ne sont pas supprimés.",
    locked: "Vos téléchargements sont verrouillés. Vérifiez votre compte en ligne pour les rouvrir.",
    expired: "L'autorisation de 48 h a expiré. Reconnectez-vous pour renouveler votre accès.",
    invalid: "Autorisation locale non valide. Vérifiez le compte en ligne.",
    unavailable: "Le stockage local est indisponible sur cet appareil.",
  };
  say(messages[offlineLeaseState()]);
  verifyButton.hidden = !navigator.onLine || !localAccountOwner();
}
function closeReader() {
  operation++;
  current?.revoke(); current = undefined;
  closePdf?.(); closePdf = undefined;
  player.replaceChildren(); player.hidden = true;
}
function button(label: string, action: () => void) {
  const b=document.createElement("button"); b.type="button"; b.textContent=label; b.addEventListener("click", action); return b;
}
function valid() { return !!owner && activeOfflineOwner() === owner; }
function guard() {
  if (valid() && (!current || Date.now() <= current.expiresAt)) return;
  closeReader();
  if (!valid()) {
    owner=null; list.replaceChildren(); lockButton.hidden=true;
    restricted();
  } else { say("L’autorisation de cette copie a expiré. Reconnectez-vous pour la renouveler."); void refresh(); }
}
function bytes(n: number) {
  if (!Number.isFinite(n) || n <= 0) return "0 Mo";
  return (n / 1024 / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " Mo";
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node=document.createElement(tag); if(text!==undefined) node.textContent=text; return node;
}
function timeKey(row: OfflineListRecord) { return "fortia_learn_last:"+row.userId+":"+row.courseId+":"+row.lessonId; }
function lastPosition(key: string) {
  try { return Math.max(0, Number(localStorage.getItem(key))||0); } catch { return 0; }
}
function savePosition(key: string, value: number) {
  if(!valid()||!Number.isFinite(value))return;
  try { localStorage.setItem(key,String(value)); } catch { /* optional */ }
}

async function renderPdf(row: OfflineListRecord, copy: LoadedOfflineVideo, ticket: number) {
  // Bundled, public PDF.js distribution, precached separately from all private data.
  const modulePath="/offline-reader/pdf.min.mjs";
  const pdf=await import(modulePath) as typeof import("pdfjs-dist");
  if(ticket!==operation||!valid()) return;
  pdf.GlobalWorkerOptions.workerSrc="/offline-reader/pdf.worker.min.mjs";
  const task=pdf.getDocument({url:copy.url,isEvalSupported:false});
  closePdf=()=>{void task.destroy().catch(()=>{});};
  const doc=await task.promise;
  if(ticket!==operation||!valid())return;
  let page=Math.max(1,Math.min(doc.numPages,Math.floor(lastPosition(timeKey(row)))||1)), renderId=0;
  const controls=el("div"); controls.className="controls";
  const indicator=el("span"); indicator.setAttribute("role","status");
  const canvas=el("canvas");
  let previous: HTMLButtonElement, next: HTMLButtonElement;
  let activeRender: ReturnType<Awaited<ReturnType<typeof doc.getPage>>["render"]>|undefined;
  const render=async()=>{
    activeRender?.cancel();
    const id=++renderId;
    const pdfPage=await doc.getPage(page);
    if(id!==renderId||ticket!==operation||!valid())return;
    const original=pdfPage.getViewport({scale:1});
    const scale=Math.min(2,Math.max(.3,(Math.min(player.clientWidth-24,880)||300)/original.width));
    const viewport=pdfPage.getViewport({scale});
    canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("Lecteur PDF indisponible.");
    activeRender=pdfPage.render({canvas,canvasContext:ctx,viewport});
    try{await activeRender.promise;}catch(error){if(id!==renderId||ticket!==operation)return;throw error;}
    if(id!==renderId||ticket!==operation||!valid())return;
    indicator.textContent=page+" / "+doc.numPages; previous.disabled=page<=1;next.disabled=page>=doc.numPages;savePosition(timeKey(row),page);
  };
  const move=(delta:number)=>{page=Math.min(doc.numPages,Math.max(1,page+delta));void render().catch(()=>say("Impossible d’afficher cette page PDF."));};
  previous=button("Précédent",()=>move(-1)); next=button("Suivant",()=>move(1));
  controls.append(previous,indicator,next);player.append(controls,canvas);await render();
}
async function read(row: OfflineListRecord, code: string) {
  if (opening||starting||!valid()||row.status!=="ready") return;
  closeReader(); const ticket=operation;opening=true;
  say("Ouverture de la copie locale…");
  try {
    const result=await loadOfflineVideoUrl(row.userId,row.courseId,row.lessonId,code);
    if(!result)throw Error("Copie introuvable.");
    if(ticket!==operation||!valid()){result.revoke();return;}
    current=result;player.hidden=false;
    player.append(el("h2",row.title||"Support"),button("Fermer le lecteur",()=>{closeReader();say("Sélectionnez un support enregistré.");}));
    if (row.contentType.includes("pdf")) await renderPdf(row,result,ticket);
    else {
      const medium=el(row.contentType.startsWith("audio")?"audio":"video");
      medium.controls=true;medium.preload="metadata";medium.setAttribute("controlsList","nodownload");medium.src=result.url;
      if(medium instanceof HTMLVideoElement){medium.playsInline=true;medium.disablePictureInPicture=true;}
      medium.addEventListener("loadedmetadata",()=>{const last=lastPosition(timeKey(row));if(last>0&&last<medium.duration-1)medium.currentTime=last;});
      medium.addEventListener("timeupdate",()=>savePosition(timeKey(row),medium.currentTime));
      medium.addEventListener("error",()=>say("Le support ne peut pas être lu sur cet appareil."));
      player.append(medium);
    }
    if(ticket===operation&&valid()){say("Lecture locale. La dernière position est conservée; la validation de progression nécessite le lecteur en ligne.");player.scrollIntoView({block:"nearest"});}
  } catch(error) {
    if(ticket===operation){closeReader();say(error instanceof Error?error.message:"Copie indisponible.");}
  } finally {opening=false;}
}
async function refresh() {
  const expected=owner;
  if(!expected||!valid()){guard();return;}
  try {
    const rows=(await listOffline(expected)).sort((a,b)=>b.savedAt-a.savedAt);
    if(owner!==expected||!valid()){guard();return;}
    list.replaceChildren();
    say(rows.length? rows.filter(row=>row.status==="ready").length+" support(s) réellement disponible(s) sur cet appareil.":"Aucun support téléchargé sur cet appareil.");
    for(const row of rows){
      const card=el("article");
      card.append(el("h2",row.courseTitle||"Formation"),el("p",row.title||"Support local"),el("small",labels[row.status]+" · "+bytes(row.received??row.size)));
      const actions=el("div");actions.className="controls";
      let code:HTMLInputElement|undefined;
      if(row.status==="ready"&&row.videoProtected){code=el("input");code.type="password";code.autocomplete="off";code.placeholder="Code de la formation";code.setAttribute("aria-label","Code de la formation");actions.append(code);}
      if(row.status==="ready")actions.append(button("Lire",()=>{void read(row,code?.value.trim()||"");if(code)code.value="";}));
      if(row.status==="partial"||row.status==="expired")actions.append(el("small","Reprenez ou renouvelez le téléchargement depuis le cours en ligne."));
      actions.append(button("Supprimer la copie locale",()=>{
        if(!valid()||!confirm("Retirer uniquement cette copie de cet appareil ?"))return;
        closeReader();void deleteLessonOffline(row.userId,row.courseId,row.lessonId).then(()=>refresh()).catch(()=>say("Suppression indisponible."));
      }));card.append(actions);list.append(card);
    }
  } catch { if(!valid())guard();else say("Stockage local indisponible."); }
}
let starting=false;
async function start(explicit=false) {
  if(starting)return;
  updateConnection();
  const known=localAccountOwner();
  owner=activeOfflineOwner();
  // A cached identity is NEVER proof offline. Online verification may safely
  // restore a missing or expired lease, and an explicit local lock stays closed.
  const candidate=owner || (navigator.onLine && (explicit || offlineLeaseState()!=="locked") ? known : null);
  if(!candidate){guard();return;}
  starting=true;verifyButton.disabled=true;lockButton.disabled=true;
  try {
    await verifiedOfflineOwner(candidate,true);
    owner=activeOfflineOwner();
    if(!owner||owner!==candidate||!valid()){owner=null;closeReader();list.replaceChildren();lockButton.hidden=true;restricted();return;}
    verifyButton.hidden=true;lockButton.hidden=false;await refresh();
  } catch {
    owner=null;closeReader();list.replaceChildren();lockButton.hidden=true;
    restricted();
  } finally {starting=false;verifyButton.disabled=false;lockButton.disabled=false;}
}
returnLink.href="/library?onglet=courses";
returnLink.addEventListener("click",event=>{
  // The native network may already be back even while WebView's navigator
  // still reports offline. Let the native client attempt the real navigation.
  if(navigator.userAgent.includes("FortiaAndroid/")) {
    say("Reconnexion à la bibliothèque en ligne…");
  } else if(!navigator.onLine) {
    event.preventDefault();say("Vous êtes hors connexion. Réactivez Internet pour revenir à la bibliothèque en ligne.");
  }
});
window.addEventListener("online",()=>{void start();});
window.addEventListener("offline",updateConnection);
verifyButton.addEventListener("click",()=>{void start(true);});
lockButton.addEventListener("click",()=>{lockOfflineSession();guard();});
window.addEventListener("storage",guard);
window.addEventListener(OFFLINE_LEASE_EVENT,guard);
window.addEventListener("pagehide",closeReader);
window.addEventListener("pageshow",event=>{if(event.persisted){closeReader();void start();}});
setInterval(guard,1000);
void start();
