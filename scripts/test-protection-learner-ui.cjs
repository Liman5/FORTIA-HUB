const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {CourseDetail} from "./components/pages/CourseDetail";
import {ProtectionEnrollmentDetailPage,ProtectionEnrollmentListPage} from "./components/protection/ProtectionEnrollment";
import {PurchaseDisputeLink} from "./components/learning/PurchaseDisputeLink";
import {ProtectionLibraryLink} from "./components/protection/ProtectionLibraryLink";
const course={id:"c1",slug:"c1",title:"Formation Web",categoryLabel:"Développement web",description:"Développez vos compétences.",fullDescription:"Objectifs du cours.",level:"Débutant",durationHours:4,lessonsCount:2,price:15,rating:4.5,reviewsCount:2,studentsCount:3,image:"",badge:"",instructorName:"Formateur test",instructorRole:"Développeur",instructorAvatar:"",outcomes:["Créer une page"],chapters:[{id:"1",title:"Module 1",lessons:[{id:"l1",title:"Introduction",duration:"10 min",type:"video"}]}],contact:false,quizCount:1,certificate:true};
const p=location.pathname;const direct=location.search.includes("directOnly");
createRoot(document.getElementById("root")).render(p==="/course/reader"?<PurchaseDisputeLink courseId="33333333-3333-4333-8333-333333333333" accountId="learner"/>:p==="/library"?<ProtectionLibraryLink owner="learner"/>:p.startsWith("/course/")?<CourseDetail course={{...course,baseAvailable:!direct,chapters:direct?[]:course.chapters,quizCount:direct?0:course.quizCount,certificate:!direct}} hasAccess={false} isLoggedIn={!location.search.includes("guest")}/>:p.endsWith("/e1")?<ProtectionEnrollmentDetailPage id="e1"/>:<ProtectionEnrollmentListPage/>);
`;
const mocks={
 "next/navigation":'export function useRouter(){return {back(){history.back()},push(path){window.location.assign(path)}}}',
 "next/link":'export default function Link({children,href,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
 "@/lib/store/domains/contexts":'export function useAuth(){return {isUserLoggedIn:!location.search.includes("guest"),sessionChecking:false,userProfile:{id:"learner",courseProgress:{}}}} export function useCommerce(){return {addToCart(v){window.cartItem=v}}}',
 "@/lib/store/AppStore":'export function useAppStore(){return {siteContent:{}}}',
 "@/lib/store/useDisplayCurrency":'export function useDisplayMoneyConfig(){return {currency:"XOF",usdToXof:600}}',
 "@/lib/data/currency":'export function formatPricePair(){return {primary:"9 000 FCFA",secondary:"15 USD"}}',
 "@/components/CoursePreview":'export function PublicCoursePreview(){return null}',
 "@/components/messaging/ContactInstructorButton":'export function ContactInstructorButton(){return null}',
 "@/components/reviews/ReviewsSection":'export function ReviewsSection(){return null}'
};
const s1={id:"s1",title:"Bases HTML",objective:"Créer une page",weekday:1,localTime:"10:30",durationMinutes:90,timezone:"Africa/Lome",installment:1};
const s2={...s1,id:"s2",title:"Projet final",objective:"Publier un projet",weekday:3,localTime:"15:00",installment:2};
const offer={id:"o1",version:7,courseId:"c1",mode:"hybrid",title:"Formule hybride premium",description:"Supports et suivi en direct",priceFcfa:60001,platform:"google_meet",active:true,releasePolicy:"completion",sessions:[s1,s2]};
const live={...offer,id:"o2",title:"Formule directe",mode:"live",platform:"zoom",priceFcfa:40000,releasePolicy:"milestones"};
const liveLater={...live,id:"o3",title:"Direct du soir",priceFcfa:25000,sessions:[{...s1,weekday:5,localTime:"17:30"},{...s2,weekday:6,localTime:"17:30"}]};
const baseEnrollment=()=>({id:"e1",courseId:"c1",courseTitle:"Formation Web",courseSlug:"c1",learnerId:"learner",teacherId:"teacher",role:"learner",mode:"hybrid",title:offer.title,description:offer.description,platform:offer.platform,totalFcfa:60001,progress:0,mutualProgress:0,autoConfirmedCount:0,status:"awaiting_payment",installments:[{number:1,amountFcfa:30001,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0},{number:2,amountFcfa:30000,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0}],sessions:[{...s1,startAt:"2027-01-04T10:30:00Z",endAt:"2027-01-04T12:00:00Z"},{...s2,startAt:"2027-01-06T15:00:00Z",endAt:"2027-01-06T16:30:00Z"}],sandboxEnabled:true,sandbox:true,scheduleConfirmed:false,releasePolicy:"completion",payableInstallment:1});
const link1="https://meet.google.com/test-one";
const link2="https://meet.google.com/test-two";
const base="https://protection-fixture.invalid";
const prefix="/api/academy/protection";
(async()=>{
  const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
  const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
  const coreCss=fs.readFileSync(path.join(root,"app/ibx-design-system.css"),"utf8"),nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
  const browser=await chromium.launch({...(process.env.FORTIA_CHROME_EXECUTABLE?{executablePath:process.env.FORTIA_CHROME_EXECUTABLE}:{channel:"chrome"}),headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  let success=0;
  try {
    for (const [width,dark,native] of [[320,false,false],[320,true,true],[390,false,true],[390,true,false],[430,true,true],[1280,false,false]]) {
      const page=await browser.newPage({viewport:{width,height:844},reducedMotion:"reduce"});
      const errors=[];page.on("pageerror",error=>errors.push(String(error)));
      let current=baseEnrollment(),requests=[],feature=true,sandbox=true,wrongAccount=false,directOnly=false,purchaseEligible=false;
      await page.route("https://**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==base)return route.abort();
        const response=v=>route.fulfill({contentType:"application/json",body:JSON.stringify(v)});
        if(url.pathname==="/fixture.js")return route.fulfill({contentType:"text/javascript",body:js});
        if(url.pathname==="/api/assistance/cases"){assert.equal(url.searchParams.get("purchaseIssue"),"1");return response({success:true,data:{purchaseEligible}});}
        if(url.pathname===prefix+"/offers")return response({enabled:feature,sandboxEnabled:sandbox,baseAvailable:!directOnly,offers:feature?(directOnly?[live,liveLater]:[offer,live,liveLater]):[]});
        if(url.pathname===prefix+"/enrollments"){
          if(route.request().method()==="POST"){requests.push(route.request().postDataJSON());return response({enrollment:current});}
          if(url.searchParams.get("summary")==="1")return response({enabled:feature,sandboxEnabled:sandbox,learnerCount:feature?1:0});
          return response({enrollments:[current],enabled:feature,sandboxEnabled:sandbox});
        }
        if(url.pathname===prefix+"/enrollments/e1"){
          if(route.request().method()==="POST"){
            const action=route.request().postDataJSON();requests.push(action);
            if(action.action==="sandbox_pay"){
              current.installments[action.installment-1].status="reserved";current.status="active";current.scheduleConfirmed=true;current.payableInstallment=null;
              current.sessions[action.installment-1].meetingUrl=action.installment===1?link1:link2;current.hybridAccess=true;current.videoProgress=25;
            }
            if(action.action==="learner_confirm"){current.sessions.find(s=>s.id===action.sessionId).learnerConfirmedAt="2027-01-04T12:01:00Z";current.progress=50;current.mutualProgress=50;current.payableInstallment=2;}
            if(action.action==="accept_reschedule"){
              if(action.proposalId!==current.sessions.find(s=>s.id===action.sessionId).proposal?.proposedAt)return route.fulfill({status:409,contentType:"application/json",body:JSON.stringify({error:"La proposition a changé. Veuillez la revoir."})});
              const s=current.sessions.find(s=>s.id===action.sessionId);current.scheduleHistory=[{sessionId:s.id,oldStartAt:s.startAt,oldEndAt:s.endAt,startAt:s.proposal.startAt,endAt:s.proposal.endAt,reason:s.proposal.reason,changedAt:"2027-01-05T14:10:00Z"}];s.startAt=s.proposal.startAt;s.endAt=s.proposal.endAt;s.proposal=null;
            }
            if(action.action==="decline_reschedule"){current.sessions.find(s=>s.id===action.sessionId).proposal=null;}
            if(action.action==="report_issue"){current.status="disputed";current.dispute={reason:action.reason,openedAt:"2027-01-04T12:02:00Z",openedBy:"learner",sessionId:action.sessionId};current.payableInstallment=null;}
            if(action.action==="accept_reassignment"){current.status="reassignment_pending";current.dispute.proposal.learnerAcceptedAt="2027-01-08T12:30:00Z";}
          }
          return response({enrollment:wrongAccount?{...current,learnerId:"other"}:current});
        }
        if(url.pathname.startsWith("/course/")||url.pathname.startsWith("/formation-accompagnee")||url.pathname.startsWith("/cart")||url.pathname==="/library")return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?'dark':'light')+'" '+(native?'data-android="true"':'')+'><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px system-ui}input,textarea,button{font:inherit}button{cursor:pointer}a{color:inherit}'+coreCss+nativeCss+css+'</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>'});
        return route.abort();
      });
      const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
      await page.goto(base+"/course/c1");
      await page.getByRole("heading",{name:"Choisissez votre formule"}).waitFor();
      assert.ok(await page.getByRole("button",{name:"Ajouter au panier"}).isVisible());
      assert.equal(await page.locator('a[href*="meet.google"]').count(),0);
      await page.getByRole("radio",{name:/Direct du soir/}).check();
      assert.ok(await page.getByText(/vendredi.*17 h 30/).first().isVisible());
      assert.equal(await page.getByRole("radio",{name:/Direct du soir/}).getAttribute("type"),"radio");
      await page.getByRole("radio",{name:/Formule hybride premium/}).check();
      await page.getByText(/lundi.*10 h 30.*Africa\/Lome/).first().waitFor();
      assert.equal(await page.getByRole("button",{name:"Réserver cette formule (test)"}).isDisabled(),true);
      assert.equal(await page.getByRole("button",{name:"Ajouter au panier"}).count(),0);
      assert.ok(await overflow());
      await page.getByRole("checkbox").check();
      await page.getByRole("button",{name:"Réserver cette formule (test)"}).click();
      await page.getByRole("heading",{name:"Mon calendrier"}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Ouvrir un litige",exact:true}).count(),0);
      assert.deepEqual(requests[0],{offerId:"o1",version:7,acceptTerms:true});
      assert.equal(await page.locator('a[href*="meet.google"]').count(),0);
      assert.equal(await page.getByRole("progressbar",{name:"Progression des séances accompagnées"}).getAttribute("value"),"0");
      await page.getByRole("button",{name:"Simuler le paiement"}).click();
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByRole("link",{name:"Rejoindre la séance"}).waitFor();
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).count(),1);
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).getAttribute("href"),link1);
      assert.deepEqual(requests.at(-1),{action:"sandbox_pay",installment:1});
      assert.ok(await page.getByRole("button",{name:"Ouvrir un litige",exact:true}).isVisible());
      await page.getByRole("button",{name:"Ouvrir un litige",exact:true}).click();await page.getByLabel("Motif du litige").waitFor();await page.getByRole("button",{name:"Annuler",exact:true}).click();
      assert.equal(await page.getByRole("progressbar",{name:"Progression des vidéos et supports"}).getAttribute("value"),"25");
      assert.equal(await page.getByRole("link",{name:"Vidéos et supports"}).getAttribute("href"),"/course/c1/learn");
      assert.equal(await page.getByRole("button",{name:"Confirmer la séance reçue"}).count(),0);
      assert.ok(await overflow());
      current.sessions[0].teacherConfirmedAt="2027-01-04T12:00:00Z";current.sessions[0].evidence="Justificatif test";current.sessions[0].evidenceVerifiedAt="2027-01-04T13:00:00Z";current.sessions[0].autoConfirmAfter="2027-01-07T14:00:00Z";
      await page.reload();
      await page.getByText("Fin du délai annoncé :", {exact:false}).waitFor();
      await page.getByRole("button",{name:"Confirmer la séance reçue"}).click();
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByText("50 %",{exact:true}).waitFor();
      assert.equal(await page.getByRole("progressbar",{name:"Progression des séances accompagnées"}).getAttribute("value"),"50");
      assert.deepEqual(requests.at(-1),{action:"learner_confirm",sessionId:"s1"});
      // Completion-only policy: tranche 1 remains reserved but tranche 2 becomes payable.
      await page.getByRole("button",{name:"Simuler le paiement"}).click();
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByRole("link",{name:"Rejoindre la séance"}).waitFor();
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).getAttribute("href"),link2);
      current.sessions[1].proposal={startAt:"2027-01-07T15:00:00Z",endAt:"2027-01-07T16:30:00Z",reason:"Test d'horaire",proposedAt:"2027-01-05T14:00:00Z"};
      await page.reload();
      await page.getByText("Test d'horaire",{exact:false}).waitFor();
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).count(),0);
      await page.getByRole("button",{name:"Accepter le report",exact:true}).click();
      current.sessions[1].proposal.proposedAt="2027-01-05T14:05:00Z";current.sessions[1].proposal.reason="Nouveau motif du report";
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByText("Nouveau motif du report",{exact:false}).waitFor();
      await page.getByText("La proposition a changé.",{exact:false}).waitFor();
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).count(),0);
      await page.getByRole("button",{name:"Accepter le report",exact:true}).click();
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByRole("link",{name:"Rejoindre la séance"}).waitFor();
      assert.deepEqual(requests.at(-1),{action:"accept_reschedule",sessionId:"s2",proposalId:"2027-01-05T14:05:00Z"});
      await page.getByText("Historique des reports (1)").click();await page.getByText("Ancien créneau :",{exact:false}).waitFor();
      await page.getByRole("button",{name:"Ouvrir un litige pour cette séance",exact:true}).click();
      await page.getByLabel("Motif du litige").fill("La prestation annoncée manque.");
      await page.getByRole("button",{name:"Déclarer le litige"}).click();
      await page.getByRole("link",{name:"Suivre mon dossier d'assistance"}).waitFor();
      assert.match(await page.getByRole("link",{name:"Suivre mon dossier d'assistance"}).getAttribute("href"),/enrollmentId=e1&dispute=1/);
      assert.equal(await page.getByRole("link",{name:"Rejoindre la séance"}).count(),0);
      assert.deepEqual(requests.at(-1),{action:"report_issue",sessionId:"s2",reason:"La prestation annoncée manque."});
      assert.ok(await overflow());
      current.status="reassignment_pending";current.dispute.proposal={decision:"reassign",reason:"Solution proposée",proposedBy:"admin",proposedAt:"2027-01-08T09:00:00Z",approvedAt:"2027-01-08T10:00:00Z",newTeacherName:"Formateur de remplacement"};
      await page.reload();
      await page.getByRole("button",{name:"Accepter la réaffectation"}).click();
      await page.getByRole("button",{name:"Confirmer l'action"}).click();
      await page.getByText("Votre action a été enregistrée.").waitFor();
      assert.deepEqual(requests.at(-1),{action:"accept_reassignment",proposalId:"2027-01-08T09:00:00Z"});
      await page.goto(base+"/library");
      await page.getByRole("link",{name:/Mes formations accompagnées.*1/}).click();
      await page.getByRole("link",{name:"Ouvrir mon parcours"}).waitFor();
      await page.getByRole("link",{name:"Ouvrir mon parcours"}).click();
      await page.getByRole("heading",{name:"Formation Web"}).waitFor();
      wrongAccount=true;
      await page.reload();
      await page.getByText("Ce parcours n'est pas accessible à votre compte.").waitFor();
      assert.equal(await page.getByRole("heading",{name:"Formation Web"}).count(),0);
      await page.goto(base+"/formation-accompagnee/e1?guest");
      await page.getByRole("link",{name:"Me connecter"}).waitFor();
      assert.equal(await page.getByRole("heading",{name:"Formation Web"}).count(),0);
      wrongAccount=false;sandbox=false;
      await page.goto(base+"/course/c1");
      await page.getByRole("radio",{name:/Formule directe/}).check();
      await page.getByText("Aucun encaissement réel n’est possible.",{exact:false}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Réserver cette formule (test)"}).count(),0);
      feature=false;
      await page.reload();
      await page.getByRole("button",{name:"Ajouter au panier"}).waitFor();
      await page.waitForTimeout(120);
      assert.equal(await page.getByRole("heading",{name:"Choisissez votre formule"}).count(),0);
      await page.goto(base+"/library");await page.waitForTimeout(120);assert.equal(await page.getByRole("link",{name:/Mes formations accompagnées/}).count(),0);
      assert.ok(await overflow());assert.deepEqual(errors,[]);
      // Direct-only catalogue entry stays fail-closed even when offers unavailable.
      feature=false;directOnly=true;sandbox=true;
      await page.goto(base+"/course/c1?directOnly");await page.getByText("Aucun créneau actuellement disponible à la réservation.",{exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Ajouter au panier"}).count(),0);
      feature=true;await page.reload();
      await page.getByRole("radio",{name:/Direct du soir/}).check();
      assert.equal(await page.getByRole("radio",{name:/Formation à son rythme/}).count(),0);
      assert.equal(await page.getByRole("button",{name:"Ajouter au panier"}).count(),0);
      await page.getByRole("checkbox").check();await page.getByRole("button",{name:"Réserver cette formule (test)"}).click();
      await page.getByRole("heading",{name:"Mon calendrier"}).waitFor();
      assert.deepEqual(requests.at(-1),{offerId:"o3",version:7,acceptTerms:true});
      assert.ok(await overflow());assert.deepEqual(errors,[]);
      await page.goto(base+"/course/reader");await page.waitForTimeout(120);assert.equal(await page.getByRole("link",{name:"Ouvrir un litige"}).count(),0);
      purchaseEligible=true;await page.reload();const purchaseCTA=page.getByRole("link",{name:"Ouvrir un litige"});await purchaseCTA.waitFor();
      assert.match(await purchaseCTA.getAttribute("href"),/section=assistance&courseId=33333333-3333-4333-8333-333333333333&purchaseIssue=1/);
      await page.context().setOffline(true);await purchaseCTA.waitFor({state:"detached"});await page.context().setOffline(false);
      success++;
      console.log(width,dark?"dark":"light",native?"Android":"web","PASS: offer, protected schedule, checkout disabled/legacy, installments, confirmation, dispute, reassignment, account isolation");
      await page.close();
    }
  }finally{await browser.close();}
  console.log(success+" isolated learner browser scenarios passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
