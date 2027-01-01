import {requestNativeCapture,type CaptureLease} from "./nativeCapture";
import { readOfflineSnapshot, type LocalProfile, type LocalReceipt, type LocalConversation, type LocalMessage } from "./offlineSnapshots";
import { listOfflineProducts, loadOfflineProduct, deleteOfflineProduct, type LocalProduct } from "./offlineProduct";
import { OFFLINE_TTL_MS, activeOfflineOwner, localAccountOwner, lockOfflineSession, offlineLeaseState, OFFLINE_LEASE_EVENT, verifiedOfflineOwner } from "./offlineSession";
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
let captureLease:CaptureLease|undefined;
type View="home"|"library"|"cart"|"messages"|"account";
type LibraryTab="courses"|"products"|"receipts";
const viewPaths:Record<View,string>={home:"/",library:"/library?onglet=courses",cart:"/cart",messages:"/messages",account:"/member"};
const views=Object.keys(viewPaths) as View[];
const productPanel=document.querySelector<HTMLElement>("#product-panel")!;
const receiptPanel=document.querySelector<HTMLElement>("#receipt-panel")!;
const chatPanel=document.querySelector<HTMLElement>("#chat-panel")!;
const profilePanel=document.querySelector<HTMLElement>("#profile-panel")!;
let privateDeadline=Infinity, view:View="library", libraryTab:LibraryTab="courses", viewGeneration=0;
function theme(){try {const saved=localStorage.getItem("fortia_theme_dark");document.documentElement.dataset.dark=String(saved===null?matchMedia("(prefers-color-scheme: dark)").matches:saved==="true");}catch{}}
function pathView():View{
 const initial=document.body.dataset.initialView as View;
 if(views.includes(initial))return initial;
 const path=location.pathname;
 if(path==="/offline-library.html"||path.startsWith("/library"))return "library";
 if(path.startsWith("/messages")||path.startsWith("/assistance"))return "messages";
 if(path.startsWith("/member"))return "account";
 if(path.startsWith("/cart"))return "cart";
 return "home";
}
function emptyPanel(panel:HTMLElement, text:string){panel.replaceChildren();const box=el("div");box.className="surface";box.append(el("p",text));panel.append(box);}
function clearPrivate(){
 viewGeneration++;privateDeadline=Infinity;
 list.replaceChildren();
 for(const panel of [productPanel,receiptPanel,chatPanel,profilePanel])emptyPanel(panel,"Reconnectez-vous au compte vérifié pour consulter ces données locales.");
}
function selectView(next:View){
 if(view!==next){closeReader();clearPrivate();}
 view=next;viewGeneration++;
 for(const id of views)document.querySelector<HTMLElement>("#view-"+id)!.hidden=id!==view;
 for(const b of document.querySelectorAll<HTMLButtonElement>("[data-view]")){if(b.dataset.view===view)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");}
 returnLink.href=view=== "library" ? "/library?onglet="+libraryTab : viewPaths[view];
 window.scrollTo(0,0);
 if(valid())void refreshVisible();else restricted();
}
function selectLibrary(next:LibraryTab){
 if(libraryTab!==next){closeReader();clearPrivate();}
 libraryTab=next;viewGeneration++;
 for(const b of document.querySelectorAll<HTMLButtonElement>("[data-library]"))b.setAttribute("aria-pressed",String(b.dataset.library===libraryTab));
 document.querySelector<HTMLElement>("#courses-panel")!.hidden=libraryTab!=="courses";list.hidden=libraryTab!=="courses";productPanel.hidden=libraryTab!=="products";receiptPanel.hidden=libraryTab!=="receipts";
 returnLink.href="/library?onglet="+libraryTab;
 if(valid())void refreshVisible();else restricted();
}
function fmtDate(value:string){const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"}):"";}
function currency(value:number,code:string){try{const digits=["XOF","XAF","JPY"].includes(code)?0:2;return new Intl.NumberFormat("fr-FR",{style:"currency",currency:code,minimumFractionDigits:digits}).format(value/(digits?100:1));}catch{return "";}}
function coverElement(value?:string){if(value&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value)){const img=el("img");img.src=value;img.alt="";img.className="course-cover";return img;}const icon=el("div","▶");icon.setAttribute("aria-hidden","true");icon.className="cover-placeholder";return icon;}
async function snapshot<T>(expected:string,scope:string){const data=await readOfflineSnapshot<T>(expected,scope);if(data&&valid()&&owner===expected)privateDeadline=Math.min(privateDeadline,data.savedAt+OFFLINE_TTL_MS);return data?.data;}
async function refreshVisible(){
 const expected=owner,ticket=++viewGeneration;
 if(!expected||!valid())return;
 const still=()=>owner===expected&&valid()&&ticket===viewGeneration;
 privateDeadline=Infinity;
 if(view!=="library"||libraryTab!=="courses")say("Consultation locale. Les actions en ligne nécessitent Internet.");
 if(view==="library"&&libraryTab==="courses"){await refresh();return;}
 if(view==="library"&&libraryTab==="products"){
   try{
    const products=await listOfflineProducts(expected);if(!still())return;
    productPanel.replaceChildren();
    if(!products.length){emptyPanel(productPanel,"Aucun produit enregistré dans Fortia Hub. En ligne, utilisez Hors connexion dans la fiche du fichier PDF, audio ou vidéo acheté.");return;}
    for(const item of products){
      privateDeadline=Math.min(privateDeadline,item.expiresAt);
      const card=el("article");card.append(coverElement(item.cover),el("h2",item.title),el("p",item.fileName),el("small",bytes(item.size)));
      const actions=el("div");actions.className="controls";actions.append(button("Lire",()=>void readProduct(item,expected)),button("Supprimer la copie locale",()=>{if(valid()&&confirm("Retirer uniquement cette copie de cet appareil ?")){closeReader();void deleteOfflineProduct(expected,item.id).then(()=>refreshVisible());}}));card.append(actions);productPanel.append(card);
    }
   }catch{if(still())emptyPanel(productPanel,"Stockage des produits indisponible.");}
   return;
 }
 if(view==="library"&&libraryTab==="receipts"){
  const rows=await snapshot<LocalReceipt[]>(expected,"receipts");if(!still())return;receiptPanel.replaceChildren();
  if(!rows?.length){emptyPanel(receiptPanel,rows?"Aucun reçu confirmé lors de la dernière consultation.":"Consultez vos reçus en ligne pour en conserver un aperçu local.");return;}
  const hint=el("p","Récapitulatif des reçus enregistrés. Le justificatif PDF officiel se télécharge en ligne.");hint.className="sub";receiptPanel.append(hint);
  for(const r of rows){const card=el("article");card.append(el("h2",r.titles.join(" · ")||"Achat Fortia Hub"),el("p",[r.orderNumber,fmtDate(r.paidAt),r.providerLabel].filter(Boolean).join(" · ")),el("strong",currency(r.totalMinor,r.currency)));receiptPanel.append(card);}
  return;
 }
 if(view==="account"){
  const profile=await snapshot<LocalProfile>(expected,"profile");if(!still())return;profilePanel.replaceChildren();
  if(!profile){emptyPanel(profilePanel,"Profil local indisponible. Ouvrez votre compte en ligne pour l'enregistrer.");return;}
  const card=el("article");card.append(el("h2",profile.name||"Mon compte"),el("p",profile.accountType==="enterprise"?"Compte entreprise":"Compte personnel"),el("small","Informations enregistrées lors de la dernière vérification."));profilePanel.append(card);return;
 }
 if(view==="messages"){
  const [rows,archived]=await Promise.all([snapshot<LocalConversation[]>(expected,"conversations"),snapshot<LocalConversation[]>(expected,"conversations:archived")]);
  if(!still())return;chatPanel.replaceChildren();
  const combined=[...new Map([...(rows||[]),...(archived||[])].map(r=>[r.id,r])).values()];
  if(!combined.length){emptyPanel(chatPanel,"Aucun échange en mémoire. Consultez votre messagerie en ligne pour en conserver un aperçu local.");return;}
  for(const row of combined){const b=button(row.name||"Conversation",()=>void openLocalChat(row,expected));b.className="conversation";b.append(el("small",row.preview||fmtDate(row.date)));chatPanel.append(b);}
 }
}
async function openLocalChat(row:LocalConversation,expected:string){
 const ticket=++viewGeneration;if(!valid()||owner!==expected)return;
 const messages=await snapshot<LocalMessage[]>(expected,"messages:"+row.id);if(ticket!==viewGeneration||!valid()||owner!==expected)return;
 chatPanel.replaceChildren();chatPanel.append(button("Retour aux conversations",()=>void refreshVisible()),el("h2",row.name||"Conversation"));
 if(!messages?.length){const box=el("p","Historique non enregistré. Ouvrez cet échange en ligne.");box.className="sub";chatPanel.append(box);return;}
 for(const message of messages){const b=el("div");b.className="msg"+(message.mine?" mine":"");const text=el("p",message.body||"");b.append(text);if(message.attachment)b.append(el("small","Pièce jointe : "+message.attachment+" (en ligne)"));b.append(el("small",fmtDate(message.date)));chatPanel.append(b);}
}
async function readProduct(item:LocalProduct,expected:string){
 if(opening||starting||!valid()||owner!==expected)return;
 closeReader();const ticket=operation;opening=true;
 try{
  const acquired=await requestNativeCapture();
  if(ticket!==operation||!valid()||owner!==expected){acquired.release();return;}
  captureLease=acquired;
  const copy=await loadOfflineProduct(expected,item.id);if(ticket!==operation||!valid()||owner!==expected){copy.revoke();return;}
  current=copy;player.hidden=false;player.append(el("h2",item.fileName),button("Fermer le lecteur",()=>closeReader()));
  if(item.contentType==="application/pdf")await renderPdf({userId:expected,courseId:"product",lessonId:item.id},copy,ticket);
  else{const media=el(item.contentType.startsWith("audio/")?"audio":"video");media.controls=true;media.preload="metadata";media.src=copy.url;media.setAttribute("controlsList","nodownload");if(media instanceof HTMLVideoElement)media.playsInline=true;player.append(media);}
  say("Lecture locale.");player.scrollIntoView({block:"nearest"});
 }catch(error){if(ticket===operation){closeReader();say(error instanceof Error?error.message:"Copie indisponible.");}}finally{opening=false;}
}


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
  for(const medium of player.querySelectorAll<HTMLMediaElement>("video,audio")){medium.pause();medium.removeAttribute("src");medium.load();}
  player.replaceChildren(); player.hidden = true;
  captureLease?.release();captureLease=undefined;
}
function button(label: string, action: () => void) {
  const b=document.createElement("button"); b.type="button"; b.textContent=label; b.addEventListener("click", action); return b;
}
function valid() { return !!owner && activeOfflineOwner() === owner; }
function guard() {
  if(valid() && Date.now()>privateDeadline){closeReader();clearPrivate();void refreshVisible();}
  if (valid() && (!current || Date.now() <= current.expiresAt)) return;
  closeReader();
  if (!valid()) {
    owner=null; clearPrivate(); lockButton.hidden=true;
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
function timeKey(row: Pick<OfflineListRecord,"userId"|"courseId"|"lessonId">) { return "fortia_learn_last:"+row.userId+":"+row.courseId+":"+row.lessonId; }
function lastPosition(key: string) {
  try { return Math.max(0, Number(localStorage.getItem(key))||0); } catch { return 0; }
}
function savePosition(key: string, value: number) {
  if(!valid()||!Number.isFinite(value))return;
  try { localStorage.setItem(key,String(value)); } catch { /* optional */ }
}

async function renderPdf(row: Pick<OfflineListRecord,"userId"|"courseId"|"lessonId">, copy: LoadedOfflineVideo, ticket: number) {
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
    const acquired=await requestNativeCapture();
    if(ticket!==operation||!valid()){acquired.release();return;}
    captureLease=acquired;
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
  const expected=owner,ticket=viewGeneration;
  if(!expected||!valid()){guard();return;}
  try {
    const rows=(await listOffline(expected)).sort((a,b)=>b.savedAt-a.savedAt);
    if(owner!==expected||!valid()){guard();return;}
    if(ticket!==viewGeneration)return;
    list.replaceChildren();
    say(rows.length? rows.filter(row=>row.status==="ready").length+" support(s) réellement disponible(s) sur cet appareil.":"Aucun support téléchargé sur cet appareil.");
    for(const row of rows){
      const cover=await snapshot<{cover:string}>(expected,"cover:"+row.courseId);
      if(ticket!==viewGeneration||!valid()||owner!==expected)return;
      if(row.status==="ready") privateDeadline=Math.min(privateDeadline,row.savedAt+OFFLINE_TTL_MS);
      const card=el("article");
      card.append(coverElement(cover?.cover),el("h2",row.courseTitle||"Formation"),el("p",row.title||"Support local"),el("small",labels[row.status]+" · "+bytes(row.received??row.size)));
      const actions=el("div");actions.className="controls";
      let code:HTMLInputElement|undefined;
      if(row.status==="ready"&&row.videoProtected){code=el("input");code.type="password";code.autocomplete="off";code.placeholder="Code de la formation";code.setAttribute("aria-label","Code de la formation");actions.append(code);}
      if(row.status==="ready")actions.append(button("Lire",()=>{void read(row,code?.value.trim()||"");if(code)code.value="";}));
      if(row.status==="partial"||row.status==="expired")actions.append(el("small","Reprenez ou renouvelez le téléchargement depuis le cours en ligne."));
      actions.append(button("Supprimer la copie locale",()=>{
        if(!valid()||!confirm("Retirer uniquement cette copie de cet appareil ?"))return;
        closeReader();void deleteLessonOffline(row.userId,row.courseId,row.lessonId).then(()=>refreshVisible()).catch(()=>say("Suppression indisponible."));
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
    if(!owner||owner!==candidate||!valid()){owner=null;closeReader();clearPrivate();lockButton.hidden=true;restricted();return;}
    verifyButton.hidden=true;lockButton.hidden=false;await refreshVisible();
  } catch {
    owner=null;closeReader();clearPrivate();lockButton.hidden=true;
    restricted();
  } finally {starting=false;verifyButton.disabled=false;lockButton.disabled=false;}
}
theme();
for(const b of document.querySelectorAll<HTMLButtonElement>("[data-view]"))b.addEventListener("click",()=>selectView(b.dataset.view as View));
for(const b of document.querySelectorAll<HTMLButtonElement>("[data-library]"))b.addEventListener("click",()=>selectLibrary(b.dataset.library as LibraryTab));
document.querySelector<HTMLButtonElement>("#home-library")!.addEventListener("click",()=>selectView("library"));
selectView(pathView());
if(view==="library"){const tab=new URLSearchParams(location.search).get("onglet");if(tab==="products"||tab==="receipts")selectLibrary(tab);}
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
window.addEventListener("storage",()=>{theme();guard();});
window.addEventListener(OFFLINE_LEASE_EVENT,guard);
window.addEventListener("pagehide",closeReader);
window.addEventListener("pageshow",event=>{if(event.persisted){closeReader();void start();}});
setInterval(guard,1000);
void start();
