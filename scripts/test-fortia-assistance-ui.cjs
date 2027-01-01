// Actual FortiaAssistance component and CSS in Chromium. APIs mocked locally by Playwright.
// This verifies layouts and user controls, not physical Android WebView or the live API.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {jsPDF}=require("jspdf");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const src=`
import React from "react";import{createRoot}from "react-dom/client";
import{FortiaAssistance}from "./components/assistance/FortiaAssistance";
import{MessagesPage}from "./components/messaging/MessagesPage";
localStorage.setItem("fortia_chat_safety_v1","1");
createRoot(document.getElementById("root")).render(location.pathname==="/messages"?<MessagesPage/>:<FortiaAssistance staff/>);
`;
const mocks={
  "next/navigation":'const router={push(path){location.assign(path)},replace(path){location.replace(path)}}; export const useRouter=()=>router; export const useSearchParams=()=>new URLSearchParams(location.search)',
  "@/lib/store/domains/contexts":'export const useAuth=()=>({userProfile:{name:"Test"}});',
  "next/link":'export default function Link({children,href,...rest}){return <a href={href} {...rest}>{children}</a>}',
};
const base="https://assistance-fixture.invalid",api="/api/assistance/cases";
const id="ae6b68bd-e7d4-4c51-b4dd-9b6de308cff5",ordinaryId="15366f31-934d-4b08-ac46-dbaf1923fcd5",enrollmentId="6006b7ca-bf47-4b3c-8c80-965c9935a939";
const stamp="2026-12-31T15:00:00Z";
const conversation={id:ordinaryId,role:"learner",other:{id:"seller",name:"Un contact de test",avatar:"",role:"vendor"},context:{kind:"direct",id:"seller",title:"Contact",slug:"",image:""},course:{id:"",title:"",slug:"",image:""},lastMessageAt:stamp,lastMessagePreview:"Bonjour",unread:1,archived:false,lastReadAt:null};
const received={id:"a12b68bd-e7d4-4c51-b4dd-9b6de308cff5",conversationId:ordinaryId,senderId:"seller",body:"Bonjour, voici mon message.",createdAt:stamp,readAt:null,mine:false};
const own={...received,id:"a12b68bd-e7d4-4c51-b4dd-9b6de308cff6",senderId:"buyer",body:"Merci pour votre réponse.",mine:true};
const swipe=async(page,locator,dx,dy)=>{
  const b=await locator.boundingBox();
  const x=dx<0?Math.min(b.x+b.width-30,(await page.viewportSize()).width-25):b.x+30;
  const y=b.y+Math.max(15,Math.min(25,b.height/2));
  const cdp=await page.context().newCDPSession(page);
  try{
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
    for(let i=1;i<=6;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x+dx*i/6,y:y+dy*i/6}]});
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  }finally{await cdp.detach();}
};

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==","base64");
const pdf=new jsPDF();pdf.text("Justificatif PDF de test",20,20);pdf.addPage();pdf.text("Deuxieme page",20,20);const pdfBytes=Buffer.from(pdf.output("arraybuffer"));
const imageEntryId=randomUUID(),pdfEntryId=randomUUID();
const worker=fs.readFileSync(path.join(root,"node_modules/pdfjs-dist/build/pdf.worker.min.mjs"));
const caseModel=(overrides={})=>({id,category:"dispute",subject:"Cours : demande de médiation",enrollmentId,status:"open",role:"learner",lastSenderRole:"staff",createdAt:stamp,updatedAt:stamp,invited:true,canInvite:false,canWrite:true,canClose:false,instructorShared:true,disputeState:"open",closureReason:null,...overrides});
const entry=(body,extra={})=>({id:randomUUID(),kind:"message",role:"staff",mine:false,body,shared:false,attachment:null,createdAt:stamp,...extra});
const layout=async page=>{
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"no horizontal overflow");
  const card=page.locator("section[aria-label='Fortia Assistance']");
  const dimensions=await card.boundingBox();
  assert.ok(dimensions&&dimensions.width>0&&dimensions.x>=-1&&dimensions.x+dimensions.width<=await page.evaluate(()=>innerWidth)+1);
  assert.ok(Math.abs(dimensions.height-await page.evaluate(()=>innerHeight))<3,"immersive chat fills viewport");
  const composer=page.locator("form").filter({has:page.locator("textarea")}).last();
  if(await composer.count()&&await composer.isVisible()){
    const box=await composer.boundingBox();assert.ok(box.y+box.height<=await page.evaluate(()=>innerHeight)+1,"composer stays on screen");
  }
};
(async()=>{
  const bundle=await build({stdin:{contents:src,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",platform:"browser",format:"esm",external:["/fortia-chat-pattern.svg"],write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"next-fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
  const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
  const coreCss=fs.readFileSync(path.join(root,"app/ibx-design-system.css"),"utf8"),androidCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
  const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  let results=0;
  try{
    for(const [width,dark,native] of [[320,false,true],[320,true,true],[390,false,true],[390,true,true],[430,true,false],[1280,false,false],[1280,true,false]]){
      if(process.env.FORTIA_ASSISTANCE_WIDTHS&&!process.env.FORTIA_ASSISTANCE_WIDTHS.split(",").includes(String(width)))continue;
      const page=await browser.newPage({viewport:{width,height:844},isMobile:native,hasTouch:native,userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1":"Mozilla/5.0 Chrome"});
      let mode="learner",cases=[caseModel()],entries=[entry("Première réponse de l’assistance")],calls=[],failAuth=false,failCreate=false,staffName="Équipe Fortia";
      const errors=[];page.on("pageerror",error=>errors.push(String(error)));
      await page.route("https://**/*",async route=>{
        const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
        const request=route.request();
        const response=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(status<400?{success:true,data}:{success:false,error:data})});
        if(url.pathname.endsWith("/pdfjs-dist/build/pdf.worker.min.mjs"))return route.fulfill({contentType:"text/javascript",body:worker});
        if(url.pathname==="/fortia-chat-pattern.svg")return route.fulfill({contentType:"image/svg+xml",body:fs.readFileSync(path.join(root,"public/fortia-chat-pattern.svg"))});
        if(url.pathname==="/fixture.js")return route.fulfill({contentType:"text/javascript",body:js});
        if(url.pathname.startsWith("/api/messages/")){
          if(url.pathname==="/api/messages/conversations")return response({conversations:[conversation]});
          if(url.pathname==="/api/messages/conversations/"+ordinaryId)return response({conversation,purchases:[]});
          if(url.pathname==="/api/messages/conversations/"+ordinaryId+"/messages")return response({messages:[received,own],hasMore:false});
          if(url.pathname==="/api/messages/report"){calls.push({action:"report-message",payload:request.postDataJSON()});return response({});}
          return response({});
        }
        if(url.pathname==="/api/assistance/staff-profile"){
          if(request.method()==="POST"){
            const payload=request.postDataJSON();calls.push({action:"alias",payload});staffName=payload.displayName;
          }
          return response({displayName:staffName,writable:true});
        }
        if(url.pathname===api){
          if(failAuth)return response("Authentification requise.",401);
          if(request.method()==="POST"){
            const payload=request.postDataJSON();calls.push({action:"create",payload});
            if(failCreate){failCreate=false;return response("Service indisponible. Réessayez.",503);}
            const created=caseModel({id:randomUUID(),category:payload.category,subject:payload.subject,enrollmentId:payload.enrollmentId||null,purchaseCourseId:payload.courseId||null,purchaseOrderId:payload.courseId?ordinaryId:null,invited:false,instructorShared:false,disputeState:payload.enrollmentId?"open":"none",canClose:!payload.enrollmentId,lastSenderRole:"learner"});
            cases=[created,...cases];entries=[entry(payload.body,{role:"learner",mine:true})];return response({case:created,created:true},201);
          }
          const course=url.searchParams.get("courseId")||"";
          const q=url.searchParams.get("q")||"",enroll=url.searchParams.get("enrollmentId")||"",status=url.searchParams.get("status")||"all";
          calls.push({action:"list",q,enroll,staff:url.searchParams.get("staff")});
          return response({cases:cases.filter(c=>(status==="all"||c.status===status||status==="pending"&&c.status==="open"&&c.lastSenderRole!=="staff")&&(!enroll||c.enrollmentId===enroll)&&(!course||c.purchaseCourseId===course)&&(!q||c.subject.toLowerCase().includes(q.toLowerCase()))),hasMore:false,writable:true,...(course?{purchaseEligible:course===enrollmentId}:{})});
        }
        if(url.pathname.startsWith(api+"/")){
          const tail=url.pathname.slice(api.length+1).split("/");
          const selected=cases.find(c=>c.id===tail[0]);if(!selected)return response("Dossier introuvable.",404);
          if(tail.length===1)return response({case:selected,entries,hasMore:false});
          if(tail[1]==="entries"&&tail[3]==="attachment")return route.fulfill({contentType:"application/octet-stream",body:tail[2]===imageEntryId?png:pdfBytes});
          if(tail[1]==="messages"){
            const payload=request.postDataJSON();calls.push({action:"send",payload,staff:url.searchParams.get("staff")});
            const sent=entry(payload.body,{kind:payload.kind,role:mode==="staff"?"staff":mode==="instructor"?"instructor":"learner",mine:true,shared:payload.shared,...(mode==="staff"?{authorKind:"human",publicAuthorName:staffName}:{})});entries.push(sent);selected.lastSenderRole=sent.role;return response({entry:sent,created:true},201);
          }
          if(tail[1]==="invite-instructor"){
            calls.push({action:"invite",staff:url.searchParams.get("staff")});
            selected.invited=true;selected.instructorShared=true;selected.canInvite=false;entries.push(entry("Invitation du formateur",{kind:"system",shared:true}));return response({invited:true,created:true});
          }
          if(tail[1]==="close"){
            const payload=request.postDataJSON();calls.push({action:"close",payload});
            selected.status="closed";selected.canWrite=false;selected.canClose=false;selected.closureReason=payload.reason;return response({closed:true});
          }
        }
        if(url.pathname==="/assistance"){url.searchParams.set("section","assistance");return route.fulfill({contentType:"text/html",body:"<script>location.replace("+JSON.stringify("/messages?"+url.searchParams.toString())+")</script>"});}
        if(["/messages","/admin/assistance"].includes(url.pathname))return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="fr" class="${dark?"dark":"light"}" ${native?'data-android="true"':""}><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;background:${dark?"#0b1a2c":"#f5f7fb"}}a{text-decoration:none}h1,h2,p{margin:0}${coreCss}${androidCss}${css}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`});
        return route.fulfill({status:404,body:""});
      });
      const open=async href=>{await page.goto(base+href);await page.locator("section[aria-label='Fortia Assistance']").waitFor();};
      await page.goto(base+"/messages");
      const row=page.getByRole("button",{name:/Un contact de test/});await row.waitFor();
      if(native){
        await swipe(page,row,0,85);await page.waitForTimeout(200);
        assert.equal(new URL(page.url()).searchParams.has("section"),false,"vertical scroll cannot switch tab");
        await swipe(page,row,-160,5);
        await page.locator("section[aria-label='Fortia Assistance']").waitFor();
        const assistanceRow=page.getByRole("button",{name:/Cours : demande de médiation/});await assistanceRow.waitFor();
        await swipe(page,assistanceRow,160,3);
        await row.waitFor();
        assert.equal(new URL(page.url()).searchParams.has("section"),false,"right swipe returns to Messages");
      }
      await page.goto(base+"/messages?c="+ordinaryId);
      await page.getByText(received.body,{exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Signaler ce message",exact:true}).count(),0,"no visible message-report flag");
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      await page.getByRole("menuitem",{name:"Signaler un message",exact:true}).click();
      assert.equal(await page.getByRole("button",{name:"Signaler ce message",exact:true}).count(),1,"only received message selectable");
      await page.getByRole("button",{name:"Annuler",exact:true}).click();
      assert.equal(await page.getByRole("button",{name:"Signaler ce message",exact:true}).count(),0);
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      await page.getByRole("menuitem",{name:"Signaler un message",exact:true}).click();
      await page.getByRole("button",{name:"Signaler ce message",exact:true}).click();
      assert.equal(calls.filter(c=>c.action==="report-message").length,0,"no automatic report");
      await page.getByLabel("Motif du signalement").selectOption("spam");
      await page.getByRole("button",{name:"Envoyer le signalement",exact:true}).click();
      await page.getByText("Message signalé à la modération.",{exact:true}).waitFor();
      assert.deepEqual(calls.find(c=>c.action==="report-message").payload,{messageId:received.id,reason:"spam",details:""});
      assert.equal(await page.getByRole("button",{name:"Signaler ce message",exact:true}).count(),0);
      await page.goto(base+"/messages");
      const supportTab=page.getByRole("button",{name:"Assistance",exact:true});
      const supportBounds=await supportTab.boundingBox();
      assert.ok(supportBounds.width<=135&&supportBounds.height>=44,"compact accessible support tab");
      assert.equal(await supportTab.locator("svg.lucide-headphones").count(),1,"recognizable support icon");
      await supportTab.click();
      await page.locator("section[aria-label='Fortia Assistance']").waitFor();
      assert.equal(new URL(page.url()).searchParams.get("section"),"assistance");
      assert.equal(await page.getByRole("link",{name:"Assistance",exact:true}).getAttribute("aria-current"),"page");
      await open("/assistance");
      await page.getByRole("button",{name:/Cours : demande de médiation/}).waitFor();await layout(page);
      const reportLink=page.getByRole("link",{name:"Signaler un problème de formation",exact:true});
      assert.equal(await reportLink.count(),0,"no generic dispute entry in assistance inbox");
      assert.equal(calls.filter(c=>c.action==="create").length,0,"report shortcut never opens a case automatically");
      await open("/messages?section=assistance&courseId="+ordinaryId+"&purchaseIssue=1");
      await page.getByText(/Aucun achat actif de cette formation/).waitFor();
      assert.equal(await page.getByRole("button",{name:"Créer le dossier"}).count(),0);
      await open("/messages?section=assistance&courseId="+enrollmentId+"&purchaseIssue=1");
      await page.getByRole("heading",{name:"Signalement de formation",exact:true}).waitFor();await layout(page);
      await page.getByLabel("Votre demande",{exact:true}).fill("Le fichier est absent");
      await page.getByRole("button",{name:"Créer le dossier"}).click();
      await page.getByRole("heading",{name:"Signalement de formation achetée"}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="create").payload.courseId,enrollmentId);
      assert.equal(calls.findLast(c=>c.action==="create").payload.category,"training");
      cases=[caseModel()];entries=[entry("Premier échange privé")];
      await open("/messages?section=assistance");
      await page.getByRole("button",{name:/Cours : demande de médiation/}).waitFor();
      const search=page.getByRole("searchbox",{name:"Rechercher un dossier"});
      await search.fill("inexistant");await page.getByText("Aucun résultat",{exact:true}).waitFor();
      await page.getByRole("button",{name:"Effacer la recherche"}).click();
      await page.getByRole("button",{name:/Cours : demande de médiation/}).waitFor();
      await page.getByRole("button",{name:"Nouvelle demande"}).click();
      await page.getByRole("heading",{name:"Nouvelle demande"}).waitFor();
      assert.equal(await page.getByRole("dialog").count(),0,"new request is a chat, not a dialog");await layout(page);
      await page.getByRole("button",{name:"Retour aux dossiers"}).click();
      // All ordinary category choices lead to a real acknowledged submission.
      for(const [label,category] of [["Mon compte","account"],["Achat ou paiement","purchase"],["Ma formation","training"],["Autre question","other"]]){
        await page.getByRole("button",{name:"Nouvelle demande"}).click();
        const sendFirst=page.getByRole("button",{name:"Créer le dossier"});
        await sendFirst.waitFor();
        assert.equal(await sendFirst.isDisabled(),true,"no default or blank request");
        const choose=page.getByRole("button",{name:label,exact:true});
        await choose.click();
        assert.equal(await choose.getAttribute("aria-pressed"),"true","clear selected topic");
        await page.getByText("Sujet choisi :",{exact:false}).waitFor();
        const first=page.getByLabel("Votre demande",{exact:true});
        const question="Mon message "+category;
        await first.fill(question);
        if(category==="account"){
          failCreate=true;
          await sendFirst.click();
          await page.getByText("Service indisponible. Réessayez.",{exact:true}).waitFor();
          assert.equal(await first.inputValue(),question,"failed request keeps draft");
          const firstId=calls.findLast(c=>c.action==="create").payload.requestId;
          await sendFirst.click();
          await page.getByText(question,{exact:true}).waitFor();
          assert.equal(calls.findLast(c=>c.action==="create").payload.requestId,firstId,"retry preserves idempotency key");
        }else{
          await sendFirst.click();
          await page.getByText(question,{exact:true}).waitFor();
        }
        const submitted=calls.findLast(c=>c.action==="create").payload;
        assert.equal(submitted.category,category);assert.equal(submitted.body,question);
        await page.getByText(/Demande envoyée.*En attente d’un conseiller/).waitFor();
        assert.equal(await page.getByText("Conseiller humain",{exact:true}).count(),0,"no automatic human/AI answer");
        await page.getByRole("button",{name:"Retour aux dossiers"}).click();
      }
      await page.getByRole("button",{name:"Nouvelle demande"}).click();
      await page.getByRole("button",{name:"Autre question",exact:true}).click();
      await page.getByText("Préciser l’objet (facultatif)",{exact:true}).click();
      await page.getByLabel("Objet",{exact:true}).fill("Question compte");await page.getByLabel("Votre demande",{exact:true}).fill("Je souhaite être accompagné");
      await page.getByRole("button",{name:"Créer le dossier"}).click();
      await page.getByRole("heading",{name:"Question compte"}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="create").payload.category,"other");
      await layout(page);
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      await page.getByRole("menuitem",{name:"Clôturer",exact:true}).click();
      await page.getByLabel("Motif de clôture").fill("Question résolue");
      await page.getByRole("button",{name:"Clôturer le dossier"}).click();
      await page.getByText(/Dossier clôturé\. Question résolue/).waitFor();
      assert.equal(calls.findLast(c=>c.action==="close").payload.reason,"Question résolue");
      cases=[caseModel()];entries=[entry("Premier échange privé"),
        entry("",{id:imageEntryId,kind:"evidence",attachment:{name:"capture.png",mime:"image/png",size:png.length}}),
        entry("",{id:pdfEntryId,kind:"evidence",attachment:{name:"preuve.pdf",mime:"application/pdf",size:pdfBytes.length}})];
      await open("/assistance?enrollmentId="+enrollmentId+"&dispute=1");
      await page.getByRole("heading",{name:"Cours : demande de médiation"}).waitFor();
      await page.getByText("Litige Fortia Protection ouvert",{exact:true}).waitFor();await layout(page);
      assert.equal(await page.getByRole("link",{name:"Consulter le litige de formation"}).getAttribute("href"),"/formation-accompagnee/"+enrollmentId);
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      assert.equal(await page.getByRole("menuitem",{name:"Clôturer",exact:true}).count(),0);
      await page.keyboard.press("Escape");
      await page.getByRole("button",{name:/capture.png/}).click();
      const proof=page.getByRole("dialog",{name:"Justificatif privé"});
      await proof.waitFor();
      const image=proof.getByRole("img",{name:/Justificatif transmis/});
      await image.waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("img")).some(i=>i.alt.startsWith("Justificatif transmis")&&i.complete&&i.naturalWidth>0));
      await layout(page);await proof.getByRole("button",{name:"Fermer le justificatif"}).click();await proof.waitFor({state:"hidden"});
      await page.getByRole("button",{name:/preuve.pdf/}).click();await proof.waitFor();
      // Real PDF.js worker/canvas; no active iframe/object or embedding of PDF bytes.
      await proof.locator("canvas:not([hidden])").waitFor({timeout:20000});
      assert.equal(await proof.locator("iframe,object,embed").count(),0);
      assert.ok(await proof.locator("canvas").evaluate(el=>el.width>0&&el.width<=1400&&el.height<=1800));
      await proof.getByRole("button",{name:"Page suivante"}).click();
      await proof.getByText("2 / 2",{exact:true}).waitFor();
      await proof.locator("canvas:not([hidden])").waitFor();await layout(page);
      await page.keyboard.press("Escape");await proof.waitFor({state:"hidden"});
      const check=page.getByRole("checkbox",{name:/Partager ce message/});
      assert.equal(await check.isChecked(),false,"private default");
      await page.getByRole("textbox",{name:"Votre message"}).fill("Message confidentiel");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();
      await page.getByText("Message confidentiel",{exact:true}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="send").payload.shared,false);
      await check.check();await page.getByLabel("Type de message").selectOption("evidence");
      await page.getByRole("textbox",{name:"Votre message"}).fill("Justificatif partagé");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();
      await page.getByText("Justificatif partagé",{exact:true}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="send").payload.shared,true);assert.equal(calls.findLast(c=>c.action==="send").payload.kind,"evidence");assert.equal(await check.isChecked(),false,"each new message defaults to private");await layout(page);

      mode="staff";cases=[caseModel({role:"staff",ownerName:"Client fixture",invited:false,instructorShared:false,canInvite:true,lastSenderRole:"learner"})];entries=[entry("Demande du client",{role:"learner"})];
      await open("/admin/assistance?enrollmentId="+enrollmentId);
      await page.getByText("Dossiers de cette inscription").waitFor();
      await page.getByText("Nom public du conseiller",{exact:false}).click();
      const publicName=page.getByLabel("Nom affiché aux clients");
      await publicName.fill("Amina");
      await page.getByRole("button",{name:"Enregistrer le nom public"}).click();
      await page.getByText("Nom public enregistré pour vos prochaines réponses.").waitFor();
      assert.deepEqual(calls.findLast(c=>c.action==="alias").payload,{displayName:"Amina"});
      await page.getByRole("button",{name:"À traiter",exact:true}).click();
      await page.getByRole("button",{name:/Client fixture/}).click();
      assert.equal(new URL(page.url()).searchParams.get("enrollmentId"),enrollmentId);
      assert.equal(new URL(page.url()).searchParams.get("c"),id);
      await page.getByRole("heading",{name:"Cours : demande de médiation"}).waitFor();await layout(page);
      await page.getByRole("textbox",{name:"Votre message"}).fill("Réponse du conseiller Amina");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();
      await page.getByText("Réponse du conseiller Amina",{exact:true}).waitFor();
      await page.getByText("Conseiller humain",{exact:true}).waitFor();
      await page.getByText("Vous · Amina",{exact:false}).waitFor();
      if(process.env.FORTIA_ASSISTANCE_SCREENSHOTS)await page.screenshot({path:process.env.FORTIA_ASSISTANCE_SCREENSHOTS+"/assistance-"+width+(dark?"-dark":"-light")+".png"});
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      await page.getByRole("menuitem",{name:"Inviter le formateur",exact:true}).click();
      await page.getByText("Inviter le formateur associé ?",{exact:true}).waitFor();
      const pre=calls.length;await page.getByRole("button",{name:"Annuler",exact:true}).click();assert.equal(calls.length,pre);
      await page.getByRole("button",{name:"Options de la conversation"}).click();
      await page.getByRole("menuitem",{name:"Inviter le formateur",exact:true}).click();
      await page.getByRole("button",{name:"Confirmer l'invitation",exact:true}).click();
      await page.getByText("Invitation du formateur",{exact:true}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="invite").staff,"1");
      await layout(page);
      mode="instructor";cases=[caseModel({role:"instructor",subject:"Litige de formation",canClose:false})];entries=[entry("Invitation du formateur",{kind:"system",shared:true})];
      await open("/assistance?c="+id);await page.getByRole("heading",{name:"Litige de formation"}).waitFor();
      assert.equal(await page.getByRole("checkbox",{name:/Partager ce message/}).count(),0);
      await page.getByRole("textbox",{name:"Votre message"}).fill("Réponse formateur");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();await page.getByText("Réponse formateur",{exact:true}).waitFor();
      assert.equal(calls.findLast(c=>c.action==="send").payload.shared,true);
      failAuth=true;await open("/assistance");
      await page.getByRole("link",{name:"Se connecter"}).waitFor();await layout(page);
      assert.deepEqual(errors,[],"no browser runtime error");
      results++;console.log("PASS",width,dark?"dark":"light",native?"Android layout":"web",": create, close, private/share, staff invite, teacher reply, auth, no overflow");
      await page.close();
    }
    console.log("FORTIA ASSISTANCE UI",results,"scenarios passed");
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

