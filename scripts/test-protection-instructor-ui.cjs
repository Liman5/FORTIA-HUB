// Isolated browser test of actual formateur entry component; all requests intercepted.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const {build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root=path.resolve(__dirname,".."),nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import InstructorProtectionPage from "./components/learning/protection/InstructorProtection";
import {InstructorCourseList} from "./components/InstructorCourseList";
import {CourseInsights} from "./components/learning/CourseInsights";
const course={id:"c-fixture",title:"Formation d’essai",categoryLabel:"Formation",price:100,lessonsCount:3,studentsCount:1,isPublished:true};
createRoot(document.getElementById("root")).render(location.pathname==="/stats"?<CourseInsights courses={[course]}/>:location.pathname==="/list"?<InstructorCourseList courses={[course]} rate={600} onCreate={()=>{}} onEdit={()=>{}} onSuspend={()=>{}} onDelete={()=>{}} onAppeal={()=>{}}/>:<InstructorProtectionPage courseId={new URLSearchParams(location.search).get("courseId")||undefined}/>);
`;
const mocks={
 "@/lib/store/AppStore":'export function useAppStore(){return {siteContent:{}}}',
 "next/link":'export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}',
 "@/lib/store/domains/contexts":'export function useAuth(){return {isUserLoggedIn:!location.search.includes("visitor=1"),userProfile:{id:"teacher-fixture"},sessionChecking:false}}',
 "@/lib/store/useDisplayCurrency":'export function useDisplayCurrency(){return {currency:"XOF"}} export function useDisplayMoneyConfig(){return {currency:"XOF",usdToXof:600}}',
 "@/lib/data/currency":'export function formatDisplayPrice(){return "60 000 FCFA"} export function formatDisplayUsd(){return "60 000 FCFA"}',
};
const past=new Date(Date.now()-86400000).toISOString(),pastEnd=new Date(Date.now()-82800000).toISOString(),future=new Date(Date.now()+86400000*2).toISOString(),futureEnd=new Date(Date.now()+86400000*2+3600000).toISOString();
const session=(id,title,startAt,endAt,installment)=>({id,title,objective:"Atelier de programmation",weekday:1,localTime:"09:00",durationMinutes:60,timezone:"Africa/Lome",meetingUrl:"https://zoom.us/j/123456",startAt,endAt,installment});
const enrollment=()=>({id:"e-fixture",courseId:"c-fixture",courseTitle:"Formation d’essai",learnerId:"learner-fixture",learnerName:"Élève test",teacherId:"teacher-fixture",role:"teacher",mode:"live",title:"Formation directe",description:"Ateliers",platform:"zoom",totalFcfa:60000,status:"active",progress:0,releasePolicy:"milestones",scheduleConfirmed:true,sandboxEnabled:true,installments:[{number:1,amountFcfa:30000,status:"reserved",releasedFcfa:0,refundedFcfa:0},{number:2,amountFcfa:30000,status:"unpaid",releasedFcfa:0,refundedFcfa:0}],sessions:[session("s-1","Séance réalisée",past,pastEnd,1),session("s-2","Séance suivante",future,futureEnd,2)]});
const response=(r,data,status=200)=>r.fulfill({status,contentType:"application/json",body:JSON.stringify(data)});
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const globalCss=await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")});
 const browser=await chromium.launch({...(process.env.FORTIA_CHROME_EXECUTABLE?{executablePath:process.env.FORTIA_CHROME_EXECUTABLE}:process.env.PLAYWRIGHT_BROWSERS_PATH?{}:{channel:"chrome"}),headless:true,args:["--no-sandbox"]});
 let count=0;
 try{
 for(const [width,native] of [[320,true],[390,true],[1280,false]])for(const dark of [false,true]){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:native,hasTouch:native,userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1":"Mozilla/5.0 Desktop",timezoneId:"Africa/Lome",reducedMotion:"reduce"});
   const errors=[],calls=[];page.on("pageerror",e=>errors.push(String(e)));let offers=[],row=enrollment(),allow=true;const invite={...enrollment(),id:"invite-fixture",courseTitle:"Formation à reprendre",role:"pendingTeacher",status:"reassignment_pending",learnerId:"",learnerName:"",teacherId:"",installments:[],sessions:[{...session("s-3","Séance à reprendre",future,futureEnd,2),meetingUrl:""}],dispute:{proposal:{proposedAt:past}}};let invited=true;
   await page.route("**/*",async r=>{
     const u=new URL(r.request().url()),method=r.request().method();
     if(u.hostname!=="fixture.invalid")return r.abort();
     if(["/instructor/protection","/list","/stats"].includes(u.pathname))return r.fulfill({contentType:"text/html",body:`<!doctype html><html class="${dark?"dark":"light"}" ${native?'data-android="true"':""}><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${globalCss.css}${nativeCss}${css}</style></head><body><div id=root></div><script src="/fixture.js"></script></body></html>`});
     if(u.pathname==="/fixture.js")return r.fulfill({contentType:"text/javascript",body:js});
     if(u.pathname==="/api/academy/instructor")return response(r,{count:1,revenue:100,reviews:1,rating:5,students:[{name:"Apprenant Exemple très long",progress:42,last:{score:8,total:10}}]});
     if(u.pathname==="/api/academy/protection/offers"){
       if(method==="GET")return response(r,{owner:allow,editable:allow,offers});
       const payload=r.request().postDataJSON();calls.push(payload);offers=payload.offers.map(o=>({...o,id:o.id||"offer-fixture",version:(o.version||0)+1}));return response(r,{owner:true,editable:true,offers});
     }
     if(u.pathname==="/api/academy/protection/enrollments")return response(r,{enrollments:[row,{...row,id:"other",role:"learner",courseTitle:"Formation privée d'une autre personne"},...(invited?[invite]:[])]});
     if(u.pathname==="/api/academy/protection/enrollments/invite-fixture"){
       if(method==="GET")return response(r,{enrollment:invite});
       const p=r.request().postDataJSON();calls.push(p);assert.equal(p.proposalId,past);
       if(p.action==="decline_reassignment"){invited=false;return response(r,{enrollment:{id:invite.id,status:"disputed"}});}
       invite.dispute.proposal.teacherAcceptedAt=new Date().toISOString();return response(r,{enrollment:invite});
     }
     if(u.pathname==="/api/academy/protection/enrollments/e-fixture"){
       if(method==="GET")return response(r,{enrollment:row});
       const p=r.request().postDataJSON();calls.push(p);
       if(p.action==="teacher_confirm")row.sessions[0]={...row.sessions[0],teacherConfirmedAt:new Date().toISOString(),evidence:p.evidence};
       if(p.action==="report_issue")row.status="disputed";
       if(p.action==="propose_reschedule")row.sessions[1]={...row.sessions[1],proposal:{startAt:p.startAt,endAt:p.endAt,reason:p.reason,proposedAt:new Date().toISOString()}};
       return response(r,{enrollment:row});
     }return r.abort();
   });
   const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
   await page.goto("https://fixture.invalid/list");
   await page.getByRole("link",{name:"Formules et calendrier"}).click();
   await page.getByRole("heading",{name:"Formules tarifaires"}).waitFor();
   await page.getByRole("button",{name:/Ajouter : En direct/}).click();
   await page.getByLabel("Tarif total (FCFA)").waitFor();assert.ok(await overflow());
   await page.getByLabel("Tarif total (FCFA)").fill("60001");await page.getByLabel("Lien privé Zoom").fill("https://zoom.us/j/123456");
   await page.getByLabel("Heure",{exact:true}).fill("10:00");await page.getByLabel("Nombre de séances").fill("4");
   await page.getByText("Plus d'options",{exact:true}).click();await page.getByLabel("Ce qui est inclus").fill("Ateliers guidés, exercices et correction");await page.getByLabel("Règle de versement").selectOption("completion");
   await page.getByRole("button",{name:"Enregistrer les formules"}).click();await page.getByText("Les formules ont été enregistrées.",{exact:false}).waitFor();
   const offer=calls[0].offers[0];assert.equal(calls[0].courseId,"c-fixture");assert.equal(offer.priceFcfa,60001);assert.equal(offer.releasePolicy,"completion");assert.equal(offer.sessions.length,4);assert.deepEqual(offer.sessions.map(x=>x.weekday),[1,4,1,4]);assert.equal(offer.sessions[0].localTime,"10:00");assert.ok(!("startAt" in offer.sessions[0]));assert.ok(!("endAt" in offer.sessions[0]));assert.ok(offer.id);
   await page.getByLabel("Tarif total (FCFA)").fill("60002");
   await page.getByRole("button",{name:/Ajouter : En direct/}).click();await page.getByLabel("Tarif total (FCFA)").fill("42000");await page.getByLabel("Lien privé Zoom").fill("https://zoom.us/j/789012");await page.getByRole("button",{name:"Vendredi"}).click();
   await page.getByRole("button",{name:"Enregistrer les formules"}).click();await page.getByText("Les formules ont été enregistrées.",{exact:false}).waitFor();
   assert.equal(calls[1].offers[0].id,offer.id);assert.equal(calls[1].offers[0].version,1);assert.equal(calls[1].offers[0].priceFcfa,60002);assert.equal(calls[1].offers[1].priceFcfa,42000);assert.notEqual(calls[1].offers[1].id,offer.id);assert.equal(calls[1].offers[1].mode,offer.mode);
   await page.getByRole("button",{name:"Ouvrir le calendrier et le suivi"}).first().click();
   await page.getByRole("heading",{name:"Séance réalisée"}).waitFor();assert.equal(await page.getByText("Formation privée d'une autre personne").count(),0);
   await page.getByLabel("Compte rendu de la séance").fill("Présence constatée et exercices corrigés avec l'apprenant.");await page.getByRole("button",{name:"Confirmer la séance réalisée"}).click();await page.getByText("En attente de l'apprenant",{exact:true}).waitFor();
   assert.deepEqual(calls[2],{action:"teacher_confirm",sessionId:"s-1",evidence:"Présence constatée et exercices corrigés avec l'apprenant."});
   await page.getByRole("button",{name:"Proposer un report"}).click();
   const requestedStart=new Date(Math.ceil((Date.now()+5*86400000)/3600000)*3600000).toISOString(),requestedEnd=new Date(Date.parse(requestedStart)+3600000).toISOString();
   await page.getByLabel("Nouveau début").fill(requestedStart.slice(0,16));await page.getByLabel("Cause du report").selectOption("electricite");await page.getByLabel("Motif détaillé du report").fill("Coupure du réseau électrique.");await page.getByRole("button",{name:"Soumettre le report"}).click();
   await page.getByText("Report en attente d'accord",{exact:true}).waitFor();assert.equal(calls[3].reasonCode,"electricite");assert.equal(calls[3].sessionId,"s-2");assert.equal(calls[3].startAt,requestedStart);assert.equal(calls[3].endAt,requestedEnd);
   assert.equal(await page.getByRole("button",{name:"Ouvrir un litige"}).count(),0);assert.ok(await page.getByRole("link",{name:"Assistance Fortia"}).isVisible());
   await page.getByRole("button",{name:"Ouvrir le calendrier et le suivi"}).click();await page.getByRole("button",{name:"Refuser cette proposition"}).waitFor();assert.equal(await page.getByRole("link",{name:"Ouvrir la visioconférence"}).count(),2);
   await page.getByRole("button",{name:"Refuser cette proposition"}).click();await page.getByRole("heading",{name:"Formation à reprendre · Formation directe"}).waitFor({state:"detached"});assert.equal(calls[4].action,"decline_reassignment");assert.equal(calls[4].proposalId,past);
   assert.ok(await overflow());assert.deepEqual(errors,[]);
   await page.goto("https://fixture.invalid/instructor/protection?courseId=c-fixture&visitor=1");await page.getByRole("link",{name:"Se connecter"}).waitFor();assert.ok(await overflow());
   allow=false;await page.goto("https://fixture.invalid/instructor/protection?courseId=c-fixture");await page.getByRole("alert").filter({hasText:"Vous ne pouvez pas gérer"}).waitFor();assert.equal(await page.getByLabel("Lien privé Zoom").count(),0);
   await page.goto("https://fixture.invalid/stats");await page.getByLabel("Suivi des apprenants").selectOption("c-fixture");await page.getByText("Apprenant Exemple très long").waitFor();assert.ok(await overflow());assert.ok(await page.getByRole("table").isVisible());assert.equal(await page.getByRole("progressbar").getAttribute("value"),"42");assert.ok(await page.evaluate(()=>{const select=document.querySelector("select"),summary=document.querySelector("dl"),table=document.querySelector("table");return summary.getBoundingClientRect().top-select.getBoundingClientRect().bottom>=12&&table.getBoundingClientRect().top-summary.getBoundingClientRect().bottom>=12;}));assert.deepEqual(errors,[]);
   await page.close();count++;console.log("PASS",width,native?"Android":"Web",dark?"dark":"light","course card, weekly offer save/edit, confirmation, reschedule, isolation");
 }
 }finally{await browser.close()}
 console.log(count+"/6 isolated formateur UI scenarios passed");
})().catch(e=>{console.error(e);process.exitCode=1});
