// Actual Studio entry, real browser IndexedDB and mocked authenticated HTTP: never connects to production.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=[
 'import React from "react";',
 'import {createRoot} from "react-dom/client";',
 'import Studio from "./components/learning/Studio";',
 'createRoot(document.getElementById("root")).render(<Studio/>);',
].join("\n");
const teacher="11111111-1111-4111-8111-111111111111",center="22222222-2222-4222-8222-222222222222",course="33333333-3333-4333-8333-333333333333";
const mocks={
 "@/lib/store/domains/contexts":'export function useAuth(){return {isUserLoggedIn:true,userProfile:{id:"'+teacher+'"},sessionChecking:false}} export function useCatalog(){return {trainingCenters:[{ownerId:"'+teacher+'",id:"'+center+'",status:"active"}],courseCategories:[{id:"cat",code:"dev",label:"Développement"}]}}',
 "next/image":'export default function Image({unoptimized,...props}){return <img {...props}/>}',
};
const origin="https://studio-fixture.invalid";
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const cssGlobal=(await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")})).css;
 const nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
 const browser=await chromium.launch({...(process.env.FORTIA_CHROME_EXECUTABLE?{executablePath:process.env.FORTIA_CHROME_EXECUTABLE}:{channel:"chrome"}),headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 let count=0;
 try{
  for(const [width,dark,direct] of [[320,false,true],[320,true,false],[390,false,false],[390,true,true],[1280,false,true],[1280,true,false]]){
   const native=width<500,cssAll=cssGlobal+nativeCss+css;
   const page=await browser.newPage({viewport:{width,height:844},reducedMotion:"reduce"}),errors=[],baseCalls=[],offerCalls=[];page.on("pageerror",e=>errors.push(String(e)));
   page.setDefaultTimeout(10000);let firstOffer=true,storedOffers=[],savedBase=false;
   const reply=(r,data,status=200)=>r.fulfill({status,contentType:"application/json",body:JSON.stringify(data)});
   await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/fixture.js")return route.fulfill({contentType:"text/javascript",body:js});
    if(url.pathname==="/instructor/studio")return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?"dark":"light")+'" '+(native?'data-android="true"':'')+'><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+cssAll+'</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>'});
    if(url.pathname==="/api/academy/studio"){
     const p=route.request().postDataJSON();baseCalls.push(p);
     assert.equal(p.center,center);
     if(p.action==="info")return reply(route,{success:true,rate:600,capacity:1024**3,used:0,reserved:0,categories:[],limits:{},inventory:[]});
     if(p.action==="reserve")return reply(route,savedBase?{success:true,result:course}:{success:true,ready:[]});
     if(p.action==="finish"){savedBase=true;return reply(route,{success:true,result:course});}
     throw Error("Unexpected base action "+p.action);
    }
    if(url.pathname==="/api/academy/protection/offers"){
     if(route.request().method()==="GET")return reply(route,{enabled:true,owner:true,editable:true,baseAvailable:!direct,offers:storedOffers});
     const p=route.request().postDataJSON();offerCalls.push(p);assert.equal(p.courseId,course);
     storedOffers=p.offers.map((o,i)=>({...o,version:1,courseId:course}));
     if(firstOffer){firstOffer=false;return reply(route,{error:"Réponse réseau perdue."},503);}
     return reply(route,{enabled:true,owner:true,editable:true,baseAvailable:!direct,offers:storedOffers});
    }
    if(url.pathname.startsWith("/api/catalog/course/"))return reply(route,{success:true,data:{id:course,instructorId:teacher,version:"2026-12-31T12:00:00Z",title:"Cours modifié",price:30,description:"Description",fullDescription:"",level:"Debutant",category:{code:"dev"},categoryLabel:"Développement",learningOutcomes:[],image:"",pedagogy:{language:"fr",baseAvailable:!direct,rules:[]},quiz:[],chapters:direct?[]:[{id:"44444444-4444-4444-8444-444444444444",title:"Chapitre",lessons:[{id:"55555555-5555-4555-8555-555555555555",title:"Leçon",content:"Texte réel",duration:"0 h 5 min 0 s",type:"article",videoUrl:""}]}]}});
    return route.abort();
   });
   const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
   await page.goto(origin+"/instructor/studio");
   await page.getByLabel("Titre de la formation").fill("Créer un cours");
   await page.getByLabel(/^Catégorie/).selectOption("dev");
   await page.getByLabel("Présentation courte").fill("Comprendre et pratiquer.");
   if(direct){
    await page.getByRole("button",{name:"En direct uniquement"}).click();
    await page.getByLabel("Tarif total (FCFA)").waitFor();
    assert.equal(await page.getByLabel("Prix (FCFA)",{exact:false}).count(),0);
    assert.equal(await page.getByRole("button",{name:/Ajouter : Hybride/}).count(),0);
    assert.equal(await page.getByRole("button",{name:/Contenu/}).count(),0);
   }else{
    await page.getByLabel("Prix (FCFA)",{exact:false}).fill("15000");
    await page.getByRole("button",{name:/Ajouter : Hybride/}).click();
   }
   await page.getByLabel("Tarif total (FCFA)").fill("30000");
   await page.getByLabel("Lien privé Zoom").fill("https://zoom.us/j/123456");
   await page.getByLabel("Heure",{exact:true}).fill("10:30");
   await page.getByLabel("Nombre de séances").fill("4");
   await page.getByRole("button",{name:"Vendredi"}).click();
   assert.ok(await overflow());
   // second schedule, same service mode and distinct price
   await page.getByRole("button",{name:direct?/Ajouter : En direct/:/Ajouter : Hybride/}).click();
   await page.getByLabel("Tarif total (FCFA)").fill("25000");
   await page.getByLabel("Lien privé Zoom").fill("https://zoom.us/j/654321");
   await page.getByRole("button",{name:"Lundi"}).click();
   await page.getByLabel("Heure",{exact:true}).fill("17:00");
   if(!direct){
    await page.getByRole("button",{name:/Contenu/}).click();
    await page.getByRole("button",{name:"Ajouter un chapitre"}).click();
    await page.getByRole("button",{name:"Ajouter une leçon"}).click();
    await page.getByRole("button",{name:"Texte",exact:true}).click();
    await page.getByPlaceholder("Titre de la leçon").fill("Introduction");
    await page.getByPlaceholder("Contenu",{exact:true}).fill("Un vrai cours : apprendre et pratiquer.");
   }
   await page.getByRole("button",{name:/Publication/}).click();
   await page.getByRole("button",{name:"Publier",exact:true}).click();
   await page.getByRole("heading",{name:"Créneaux à enregistrer"}).waitFor();
   await page.getByText("Réponse réseau perdue.",{exact:true}).waitFor();
   assert.equal(baseCalls.filter(p=>p.action==="finish").length,1);
   const baseForm=baseCalls.find(p=>p.action==="finish").form;
   assert.ok(!("accompaniedOffers" in baseForm));assert.ok(!JSON.stringify(baseForm).includes("zoom.us"));
   assert.equal(baseForm.publish,!direct);assert.equal(baseForm.policy.baseAvailable!==false,!direct);
   assert.equal(baseForm.chapters.length,direct?0:1);
   assert.equal(baseForm.price,direct?25000:15000);
   const first=offerCalls[0];assert.equal(first.offers.length,2);assert.equal(first.offers[0].priceFcfa,30000);assert.equal(first.offers[1].priceFcfa,25000);
   assert.deepEqual(first.offers[0].sessions.map(x=>x.weekday),[1,4,5,1]);assert.equal(first.offers[1].sessions[0].localTime,"17:00");assert.notEqual(first.offers[0].id,first.offers[1].id);assert.equal(first.publishCourse,direct?true:undefined);
   // reload and retry identical IDs/values; never create a second base course
   await page.reload();await page.getByRole("heading",{name:"Créneaux à enregistrer"}).waitFor();
   await page.getByRole("button",{name:"Réessayer les créneaux"}).click();await page.getByRole("heading",{name:"Formation enregistrée sur le serveur"}).waitFor();
   assert.equal(baseCalls.filter(p=>p.action==="finish").length,1);assert.deepEqual(offerCalls[1],first);
   assert.ok(await overflow());assert.deepEqual(errors,[]);
   // Existing course edit loads both alternative plans and preserves stable ids; cannot change course type.
   await page.goto(origin+"/instructor/studio?course="+course);
   await page.getByLabel("Titre de la formation").waitFor();
   await page.getByRole("button",{name:new RegExp(first.offers[0].title.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&"))}).click();
   await page.getByLabel("Tarif total (FCFA)").fill("31000");
   if(direct)assert.equal(await page.getByRole("button",{name:"À son rythme / Hybride"}).isDisabled(),true);
   else assert.equal(await page.getByRole("button",{name:"En direct uniquement"}).isDisabled(),true);
   assert.ok(await overflow());assert.deepEqual(errors,[]);
   await page.close();count++;console.log("PASS",width,dark?"dark":"light",direct?"direct-only":"hybrid + base","Studio initial, 2 plans, saved UUID, failure/reload/retry, edit");
  }
 }finally{await browser.close();}
 console.log(count+"/6 Studio scenarios passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
