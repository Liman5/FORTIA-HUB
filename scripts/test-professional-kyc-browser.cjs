// Isolated Chromium: actual profile, professional dashboard and identity dialog components.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const base="http://kyc-fixture.invalid";
const source=`import React,{useState,useEffect} from "react";
import {createRoot} from "react-dom/client";
import {MemberOverview} from "./components/member/MemberOverview";
import {Professional} from "./components/professional/Professional";
import {KycModal} from "./components/KycModal";
const p=new URLSearchParams(location.search),verified=p.has("verified"),pending=p.has("pending"),enterprise=p.has("enterprise");
const user={id:"11111111-1111-4111-8111-111111111111",name:"Fixture membre",email:"fixture@example.invalid",phone:"+22890000000",avatar:"",accountType:enterprise?"enterprise":"buyer",kycStatus:verified?"approuve":pending?"en_attente":"non_soumis",badge:verified?"green":"none",verificationKind:verified?(enterprise?"enterprise":"freelance"):null,enrolledCourseIds:[],purchasedProductIds:[],earnedCertificates:[]};
window.fixtureUser=user;
const fee={freelanceFeeUsd:0,freelanceFeeFcfa:0,enterpriseFeeUsd:0,enterpriseFeeFcfa:0,feeEnabled:false,buyerFeeUsd:0};
function App(){const [view,setView]=useState("member"),[open,setOpen]=useState(false);useEffect(()=>{window.fixtureOpen=()=>setOpen(true);window.fixtureNav=()=>setView("professional");},[]);return <>{view==="member"?<MemberOverview user={user} kycStatus={user.kycStatus} badgeType={user.badge} orders={[]} products={[]} stores={[]} providerEligible={verified} freelanceEligible={verified} isAdmin={false} openKyc={()=>setOpen(true)} openVendor={()=>{}} openInstructor={()=>{}}/>:<Professional tab="home"/>}<KycModal isOpen={open} onClose={()=>setOpen(false)} feeConfig={fee} onSubmitKyc={async()=>({success:false,error:"Fixture"})} userId={user.id} initialApplicantType={enterprise?"enterprise":"freelance"} existingSubmission={pending?{id:"fixture",applicantId:user.id,applicantType:"freelance",status:"En attente",submittedAt:"2026-12-31",documentType:"CNI"}:null}/></>}
createRoot(document.getElementById("root")).render(<App/>);`;
const mocks={
 "next/link":'export default function Link({href,children,...rest}){return <a href={href} {...rest} onClick={e=>{if(href==="/professional"){e.preventDefault();window.fixtureNav()}}}>{children}</a>}',
 "next/image":'export default function Image({src,width,height,alt,unoptimized,...rest}){return <img src={src} width={width} height={height} alt={alt} {...rest}/>}',
 "next/navigation":'export const useRouter=()=>({push(){}});',
 "next/dynamic":'export default function dynamic(){return function Stub(){return null}}',
 "@/lib/store/domains/contexts":'export const useAuth=()=>({isUserLoggedIn:true,userProfile:window.fixtureUser,sessionChecking:false});export const useUi=()=>({setKycModalOpen:()=>window.fixtureOpen()});',
 "@/lib/store/favoritesStore":'export const useFavorites=()=>({count:0});',
 "@/lib/store/useDisplayCurrency":'export const useDisplayCurrency=()=>({currency:"XOF",setCurrency(){}});',
 "@/components/ui/CurrencySelector":'export function CurrencySelector(){return <p>Devise d’affichage</p>}',
 "@/components/pages/InstructorPage":'export const InstructorPage=()=>null;',
 "@/components/pages/VendorPage":'export const VendorPage=()=>null;',
 "@/components/reviews/ReviewsManagerPanel":'export const ReviewsManagerPanel=()=>null;',
 "./WalletActions":'export default function WalletActions(){return null}',
 "../lib/services/clientUpload":'export async function uploadFileToR2(){return {success:false,error:"Fixture uniquement"}}',
};
(async()=>{
const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}))}}]});
const files=Object.fromEntries(bundle.outputFiles.map(f=>[path.basename(f.path),f.text]));
// Existing generated site utility CSS (local build only); new component module CSS is bundled above.
const chunks=path.join(root,".next/static/chunks");
const siteCss=fs.existsSync(chunks)?fs.readdirSync(chunks).filter(x=>x.endsWith(".css")).map(x=>fs.readFileSync(path.join(chunks,x),"utf8")).join("\n"):"";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
let count=0;
try{
 for(const [width,dark] of [[320,false],[320,true],[390,false],[390,true],[1280,false],[1280,true]]){
  for(const state of ["unverified","pending","verified","enterprise"]){
   const page=await browser.newPage({viewport:{width,height:800}});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==base)return route.abort();
    if(u.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:files["fixture.js"]});
    if(u.pathname==="/fixture.css")return route.fulfill({contentType:"text/css",body:siteCss+"\n"+files["fixture.css"]});
    if(u.pathname==="/api/professional")return route.fulfill({json:{name:"Fixture",kyc:state==="verified",rate:600,stores:[],centers:[],counts:{course:0,product:0,students:0},storage:{capacity:0,used:0,products:0,retained:0,files:0},rows:[],publications:[]}});
    if(u.pathname.startsWith("/atelier/"))return route.fulfill({contentType:"image/svg+xml",body:fs.readFileSync(path.join(root,"public",u.pathname),"utf8")});
    if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="fr" class="'+(dark?"dark":"light")+'" data-android="true"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>'});
    return route.abort();
   });
   await page.goto(base+"/?"+state+"=1");
   const card=page.getByRole("link",{name:/Mon espace professionnel/});
   await card.waitFor();
   assert.equal(await card.count(),1);
   assert.equal(await page.getByRole("button",{name:/Devenir (vendeur|formateur|freelance)/}).count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"member width");
   await card.click();
   if(state==="verified"){
    const activities=page.getByRole("heading",{name:"Mes activités"});
    await activities.waitFor();
    for(const label of ["Produits numériques","Formations","Prestations freelance"])assert.ok(await page.getByRole("link",{name:label,exact:true}).count()>=1);
   }else{
    await page.getByRole("heading",{name:state==="pending"?"Vérification en cours":"Vérifiez votre identité professionnelle"}).waitFor();
    await page.getByRole("button",{name:state==="pending"?"Suivre mon dossier":"Commencer la vérification"}).click();
    const dialog=page.getByRole("dialog");await dialog.waitFor();
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"dialog width");
    if(state==="pending"){
     await dialog.getByText("Dossier en cours de vérification",{exact:true}).waitFor();
     assert.equal(await dialog.getByRole("button",{name:"Envoyer mon dossier"}).count(),0);
     assert.equal(await dialog.getByText("Dossier KYC Transmis avec Succès !").count(),0);
    }else{
     const person=dialog.getByRole("button",{name:/Particulier/}),company=dialog.getByRole("button",{name:/Entreprise \/ Agence/});
     assert.equal(await company.isVisible(),true);
     if(state==="enterprise"){assert.equal(await person.isDisabled(),true);assert.equal(await company.getAttribute("aria-pressed"),"true");}
     else{assert.equal(await person.getAttribute("aria-pressed"),"true");await company.click();assert.equal(await company.getAttribute("aria-pressed"),"true");}
     assert.equal(await dialog.getByText("Nom officiel de l'entreprise *",{exact:true}).isVisible(),true);
     assert.equal(await dialog.getByRole("button",{name:"Envoyer mon dossier"}).count(),1);
     assert.equal(await dialog.getByText("Dossier KYC Transmis avec Succès !").count(),0);
    }
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"dialog expanded width");
    assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().height<=innerHeight*.93),"viewport height");
   }
   assert.deepEqual(errors,[]);
   await page.close();count++;
  }
 }
 console.log("Professional identity browser scenarios:",count);
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
