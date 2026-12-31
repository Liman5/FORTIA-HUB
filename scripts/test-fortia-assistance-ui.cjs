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
createRoot(document.getElementById("root")).render(<FortiaAssistance staff={location.pathname.startsWith("/admin")}/>);
`;
const mocks={
  "next/navigation":'const router={push(path){location.assign(path)},replace(path){location.replace(path)}}; export const useRouter=()=>router; export const useSearchParams=()=>new URLSearchParams(location.search)',
  "next/link":'export default function Link({children,href,...rest}){return <a href={href} {...rest}>{children}</a>}',
};
const base="https://assistance-fixture.invalid",api="/api/assistance/cases";
const id="ae6b68bd-e7d4-4c51-b4dd-9b6de308cff5",ordinaryId="15366f31-934d-4b08-ac46-dbaf1923fcd5",enrollmentId="6006b7ca-bf47-4b3c-8c80-965c9935a939";
const stamp="2026-12-31T15:00:00Z";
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
};
(async()=>{
  const bundle=await build({stdin:{contents:src,resolveDir:root,loader:"tsx"},bundle:true,jsx:"automatic",platform:"browser",format:"esm",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"next-fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
  const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
  const coreCss=fs.readFileSync(path.join(root,"app/ibx-design-system.css"),"utf8"),androidCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
  const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  let results=0;
  try{
    for(const [width,dark,native] of [[320,false,true],[320,true,true],[390,false,true],[390,true,true],[430,true,false],[1280,false,false]]){
      const page=await browser.newPage({viewport:{width,height:844},isMobile:native,hasTouch:native,userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1":"Mozilla/5.0 Chrome"});
      let mode="learner",cases=[caseModel()],entries=[entry("Première réponse de l’assistance")],calls=[],failAuth=false;
      const errors=[];page.on("pageerror",error=>errors.push(String(error)));
      await page.route("https://**/*",async route=>{
        const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
        const request=route.request();
        const response=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(status<400?{success:true,data}:{success:false,error:data})});
        if(url.pathname.endsWith("/pdfjs-dist/build/pdf.worker.min.mjs"))return route.fulfill({contentType:"text/javascript",body:worker});
        if(url.pathname==="/fixture.js")return route.fulfill({contentType:"text/javascript",body:js});
        if(url.pathname===api){
          if(failAuth)return response("Authentification requise.",401);
          if(request.method()==="POST"){
            const payload=request.postDataJSON();calls.push({action:"create",payload});
            const created=caseModel({id:ordinaryId,category:payload.category,subject:payload.subject,enrollmentId:payload.enrollmentId||null,invited:false,instructorShared:false,disputeState:payload.enrollmentId?"open":"none",canClose:!payload.enrollmentId,lastSenderRole:"learner"});
            cases=[created,...cases];entries=[entry(payload.body,{role:"learner",mine:true})];return response({case:created,created:true},201);
          }
          return response({cases,hasMore:false,writable:true});
        }
        if(url.pathname.startsWith(api+"/")){
          const tail=url.pathname.slice(api.length+1).split("/");
          const selected=cases.find(c=>c.id===tail[0]);if(!selected)return response("Dossier introuvable.",404);
          if(tail.length===1)return response({case:selected,entries,hasMore:false});
          if(tail[1]==="entries"&&tail[3]==="attachment")return route.fulfill({contentType:"application/octet-stream",body:tail[2]===imageEntryId?png:pdfBytes});
          if(tail[1]==="messages"){
            const payload=request.postDataJSON();calls.push({action:"send",payload,staff:url.searchParams.get("staff")});
            const sent=entry(payload.body,{kind:payload.kind,role:mode==="staff"?"staff":mode==="instructor"?"instructor":"learner",mine:true,shared:payload.shared});entries.push(sent);return response({entry:sent,created:true},201);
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
        if(["/assistance","/admin/assistance"].includes(url.pathname))return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="fr" class="${dark?"dark":"light"}" ${native?'data-android="true"':""}><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;background:${dark?"#0b1a2c":"#f5f7fb"}}a{text-decoration:none}h1,h2,p{margin:0}${coreCss}${androidCss}${css}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>`});
        return route.fulfill({status:404,body:""});
      });
      const open=async href=>{await page.goto(base+href);await page.getByRole("heading",{name:"Fortia Assistance",exact:true}).waitFor();};
      await open("/assistance");
      await page.getByRole("button",{name:/Cours : demande de médiation/}).waitFor();await layout(page);
      await page.getByRole("button",{name:"Nouvelle demande"}).click();
      const dialog=page.getByRole("dialog",{name:"Nouvelle demande"});await dialog.waitFor();await layout(page);
      await dialog.getByLabel("Objet").fill("Question compte");
      await dialog.getByLabel("Votre demande").fill("Je souhaite être accompagné");
      assert.equal(await dialog.getByRole("button",{name:"Créer le dossier"}).isEnabled(),true);
      await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
      await page.getByRole("button",{name:"Nouvelle demande"}).click();
      await dialog.getByLabel("Objet").fill("Question compte");await dialog.getByLabel("Votre demande").fill("Je souhaite être accompagné");
      await dialog.getByRole("button",{name:"Créer le dossier"}).click();
      await page.getByRole("heading",{name:"Question compte"}).waitFor();
      assert.equal(calls.at(-1).action,"create");assert.equal(calls.at(-1).payload.category,"other");
      await layout(page);
      await page.getByRole("button",{name:"Clôturer",exact:true}).click();
      await page.getByLabel("Motif de clôture").fill("Question résolue");
      await page.getByRole("button",{name:"Clôturer le dossier"}).click();
      await page.getByText(/Dossier clôturé\. Question résolue/).waitFor();
      assert.equal(calls.at(-1).action,"close");
      cases=[caseModel()];entries=[entry("Premier échange privé"),
        entry("",{id:imageEntryId,kind:"evidence",attachment:{name:"capture.png",mime:"image/png",size:png.length}}),
        entry("",{id:pdfEntryId,kind:"evidence",attachment:{name:"preuve.pdf",mime:"application/pdf",size:pdfBytes.length}})];
      await open("/assistance?enrollmentId="+enrollmentId+"&dispute=1");
      await page.getByRole("heading",{name:"Cours : demande de médiation"}).waitFor();
      await page.getByText("Litige Fortia Protection ouvert",{exact:true}).waitFor();await layout(page);
      assert.equal(await page.getByRole("button",{name:"Clôturer",exact:true}).count(),0);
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
      assert.equal(calls.at(-1).payload.shared,false);
      await check.check();await page.getByLabel("Type de message").selectOption("evidence");
      await page.getByRole("textbox",{name:"Votre message"}).fill("Justificatif partagé");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();
      await page.getByText("Justificatif partagé",{exact:true}).waitFor();
      assert.equal(calls.at(-1).payload.shared,true);assert.equal(calls.at(-1).payload.kind,"evidence");await layout(page);

      mode="staff";cases=[caseModel({role:"staff",ownerName:"Client fixture",invited:false,instructorShared:false,canInvite:true})];entries=[entry("Demande du client",{role:"learner"})];
      await open("/admin/assistance?c="+id);
      await page.getByRole("button",{name:"Inviter le formateur",exact:true}).waitFor();await layout(page);
      await page.getByRole("button",{name:"Inviter le formateur",exact:true}).click();
      await page.getByText("Inviter le formateur associé ?",{exact:true}).waitFor();
      const pre=calls.length;await page.getByRole("button",{name:"Annuler",exact:true}).click();assert.equal(calls.length,pre);
      await page.getByRole("button",{name:"Inviter le formateur",exact:true}).click();
      await page.getByRole("button",{name:"Confirmer l'invitation",exact:true}).click();
      await page.getByText("Invitation du formateur",{exact:true}).waitFor();
      assert.equal(calls.at(-1).action,"invite");assert.equal(calls.at(-1).staff,"1");
      await layout(page);
      mode="instructor";cases=[caseModel({role:"instructor",subject:"Litige de formation",canClose:false})];entries=[entry("Invitation du formateur",{kind:"system",shared:true})];
      await open("/assistance?c="+id);await page.getByRole("heading",{name:"Litige de formation"}).waitFor();
      assert.equal(await page.getByRole("checkbox",{name:/Partager ce message/}).count(),0);
      await page.getByRole("textbox",{name:"Votre message"}).fill("Réponse formateur");
      await page.getByRole("button",{name:"Envoyer",exact:true}).click();await page.getByText("Réponse formateur",{exact:true}).waitFor();
      assert.equal(calls.at(-1).payload.shared,true);
      failAuth=true;await open("/assistance");
      await page.getByRole("link",{name:"Se connecter"}).waitFor();await layout(page);
      assert.deepEqual(errors,[],"no browser runtime error");
      results++;console.log("PASS",width,dark?"dark":"light",native?"Android layout":"web",": create, close, private/share, staff invite, teacher reply, auth, no overflow");
      await page.close();
    }
    console.log("FORTIA ASSISTANCE UI",results,"scenarios passed");
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

