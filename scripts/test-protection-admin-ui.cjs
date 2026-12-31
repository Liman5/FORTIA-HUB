// Chromium component fixture. Every network request is mocked; never contacts real users or DB.
const assert=require("node:assert/strict"),path=require("node:path"),{build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await build({stdin:{contents:'import React from "react";import{createRoot}from"react-dom/client";import{AdminProtectionPanel}from"./components/admin/AdminProtectionPanel";createRoot(document.getElementById("root")).render(<AdminProtectionPanel canWrite={true}/>);',resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"link",setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'export default function Link({children,href,...rest}){return <a href={href} {...rest}>{children}</a>}',resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({...process.env.FORTIA_CHROME_EXECUTABLE?{executablePath:process.env.FORTIA_CHROME_EXECUTABLE}:{channel:"chrome"},headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 try{for(const width of [320,390,1280])for(const theme of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:844}});const errors=[],requests=[];page.on("pageerror",e=>errors.push(String(e)));let actor="admin-1",fail=false,enabled=true;
  const record={id:"00000000-0000-4000-8000-000000000001",courseTitle:"Cours accompagné de test",learnerId:"l-test",teacherId:"t-test",learnerName:"Élève Test",teacherName:"Formateur Test",mode:"hybrid",totalFcfa:60001,progress:50,status:"active",installments:[{number:1,amountFcfa:30001,status:"released",releasedFcfa:30001,feeFcfa:3000},{number:2,amountFcfa:30000,status:"reserved",releasedFcfa:0,refundedFcfa:1000}],sessions:[{id:"s-1",title:"Séance de test",objective:"Vérifier la progression",startAt:"2026-12-29T08:00:00Z",endAt:"2026-12-29T09:00:00Z",teacherConfirmedAt:"2026-12-29T09:05:00Z",evidence:"<script>preuve à vérifier</script>",installment:2}],dispute:null,audit:[{action:"propose_reschedule",actor:"t-test",createdAt:"2026-12-28T09:00:00Z",detail:{reason:"Coupure électrique"}}]};
  await page.route("https://fixture.invalid/**",async r=>{
   const p=new URL(r.request().url()).pathname;
   if(p==="/admin")return r.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+theme+'"><meta name=viewport content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px Arial}'+css+'</style><div id=root></div><script src=/fixture.js></script>'});
   if(p==="/fixture.js")return r.fulfill({contentType:"application/javascript",body:js});
   if(p==="/api/admin/session")return r.fulfill({contentType:"application/json",body:JSON.stringify({isAdmin:true,admin:{id:actor,role:"general"}})});
   if(p==="/api/admin/internal-sandbox")return r.fulfill({status:403,json:{error:"Réservé au superadministrateur."}});
   if(p==="/api/admin/protection"){
    if(fail)return r.fulfill({status:403,contentType:"application/json",body:JSON.stringify({error:"Accès refusé."})});
    if(r.request().method()==="POST"){
     const q=r.request().postDataJSON();requests.push(q);assert.equal(q.id,record.id);
     if(q.action==="verify_evidence"){record.sessions[0].evidenceVerifiedAt="2026-12-30T09:00:00Z";record.status="disputed";record.dispute={reason:"Contestation simulée",openedAt:"2026-12-29T10:00:00Z"};}
     if(q.action==="propose_resolution"){assert.equal(q.refundFcfa,29000);record.dispute.proposal={decision:q.decision,refundFcfa:q.refundFcfa,reason:q.reason,proposedBy:actor,proposedAt:"2026-12-30T08:00:00Z"};}
     if(q.action==="approve_resolution"){assert.notEqual(record.dispute.proposal.proposedBy,actor);assert.equal(q.proposalId,record.dispute.proposal.proposedAt);record.dispute.resolvedAt="2026-12-30T09:00:00Z";record.dispute.resolution="refund";}
    }
    return r.fulfill({contentType:"application/json",body:JSON.stringify({enrollments:enabled&&(!new URL(r.request().url()).searchParams.get("id")||new URL(r.request().url()).searchParams.get("id")===record.id)?[record]:[],canDecide:true,enabled,sandboxEnabled:enabled,adminId:actor,totalCount:1,hasMore:false})});
   }
   return r.abort();
  });
  await page.goto("https://fixture.invalid/admin");await page.getByLabel(/Rechercher par identifiant/).fill(record.id);await page.getByRole("button",{name:"Rechercher",exact:true}).click();await page.getByRole("button",{name:"Afficher tous les dossiers récents"}).waitFor();await page.getByRole("button",{name:/Cours accompagné de test/}).click();await page.getByText("Élève Test").waitFor();
  assert.ok(await page.getByText(/29\s000 FCFA/).first().isVisible());assert.equal(await page.getByText("<script>preuve à vérifier</script>",{exact:true}).count(),1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole("button",{name:"Examiner la preuve"}).click();await page.getByLabel("Motif de vérification").fill("Preuve examinée sur fixture isolée");await page.getByRole("button",{name:"Soumettre la vérification"}).click();assert.equal(requests.length,0);await page.getByRole("button",{name:"Annuler",exact:true}).click();assert.equal(requests.length,0);await page.getByRole("button",{name:"Soumettre la vérification"}).click();await page.getByRole("button",{name:"Confirmer",exact:true}).click();await page.getByText(/Preuve examinée :/).waitFor();
  await page.getByLabel("Décision").selectOption("refund");await page.getByLabel(/Montant \(FCFA\)/).fill("29001");await page.getByLabel(/Motif détaillé/).fill("Remboursement justifié par fixture.");assert.ok(await page.getByRole("button",{name:"Vérifier la proposition"}).isDisabled());await page.getByLabel(/Montant \(FCFA\)/).fill("29000");await page.getByRole("button",{name:"Vérifier la proposition"}).click();assert.equal(requests.length,1);await page.getByRole("button",{name:"Confirmer",exact:true}).click();
  const approve=page.getByRole("button",{name:"Approuver la proposition"});await approve.waitFor();assert.ok(await approve.isDisabled());actor="admin-2";await page.reload();await page.getByRole("button",{name:/Cours accompagné de test/}).click();await approve.click();await page.getByRole("button",{name:"Confirmer",exact:true}).click();await page.getByText("Litige résolu").waitFor();assert.equal(requests.length,3);
  await page.getByText("Historique journalisé",{exact:false}).click();assert.ok(await page.getByText(/Coupure électrique/).isVisible());
  fail=true;await page.getByRole("button",{name:"Actualiser"}).click();await page.getByRole("alert").waitFor();assert.equal(await page.getByRole("alert").innerText(),"Accès refusé.");assert.equal(await page.getByText("Élève Test").count(),0);fail=false;enabled=false;await page.getByRole("button",{name:"Actualiser"}).click();await page.getByText(/Fortia Protection est désactivé/).waitFor();assert.deepEqual(errors,[]);console.log(width+"px "+theme+" PASS");await page.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
