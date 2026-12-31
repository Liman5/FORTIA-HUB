// Actual admin shell and domain panels; browser-only synthetic state, no production APIs.
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const { build } = require("esbuild");
const postcss = require("postcss");
const tailwind = require("@tailwindcss/postcss");
const { chromium } = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root = path.resolve(__dirname, "..");
const base = "http://admin-fixture.invalid";
const source = `
import React from "react";
import {createRoot} from "react-dom/client";
import {AdminModernPage} from "./components/admin/AdminModernPage";
import {ThemeProvider} from "./lib/store/ThemeProvider";
createRoot(document.getElementById("root")).render(<ThemeProvider><div className="admin-page-shell fortia-flat"><AdminModernPage/></div></ThemeProvider>);
`;
const storeMock = `
const noop=()=>{}, arrays="notifications courses marketplaceProducts services serviceQuotes kycSubmissions stores vendorApplications marketplaceOrders payoutRequests postPurchaseSubmissions trainingCenters courseCategories instructorCommissions instructorStoragePurchases siteBanners blogPosts".split(" ");
const fixture=Object.fromEntries(arrays.map(a=>[a,[]]));
fixture.notifications=[{id:"test",title:"Notification de test",message:"Une notification fictive",date:"Aujourd’hui",read:false}];
fixture.kycSubmissions=[{id:"kyc-fixture",applicantId:"fixture-user",applicantName:"Compte de test",email:"fixture@example.invalid",applicantType:"freelance",status:"En attente",documentType:"CNI",submittedAt:"2026-12-31",documentNumber:"TEST-001"}];
fixture.vendorApplications=[{id:"old-fixture",userId:"fixture-user",applicantName:"Compte de test",status:"En attente",storeName:"Boutique de test"}];
fixture.stores=[{id:"store-fixture",name:"Boutique de test",ownerName:"Membre de test",ownerEmail:"fixture@example.invalid",slug:"test",logo:"/pwa-96x96.png",status:"active",salesCount:0,totalRevenueUsd:0}];
fixture.siteContent={fcfaRate:600};fixture.feeConfig={freelanceFeeUsd:0,enterpriseFeeUsd:0,freelanceFeeFcfa:0,enterpriseFeeFcfa:0,feeEnabled:false,buyerFeeUsd:0};fixture.marketplaceConfig={commissionPercent:10};
const p=new URLSearchParams(location.search);
const value=new Proxy({...fixture,isAdmin:!p.has("login"),isUserLoggedIn:true,userProfile:null,sessionChecking:false,adminRole:p.get("role")||"superadmin"},{get(o,k){return k in o?o[k]:noop}});
export const useAppStore=()=>value; export const useCatalog=()=>value; export const useAuth=()=>value; export const useUi=()=>value; export const useMarketplace=()=>value; export const useCommerce=()=>value;
`;
const mocks={
  "@/lib/store/AppStore":storeMock,
  "@/lib/store/domains/contexts":storeMock,
  "next/link":'export default function Link({href,children,...rest}){return <a href={href} {...rest}>{children}</a>}',
  "next/navigation":'const r={push(){},replace(){},refresh(){}};export const useRouter=()=>r;export const usePathname=()=>"/admin";export const useSearchParams=()=>new URLSearchParams(location.search);',
  "next/image":'export default function Image({src,width,height,alt,unoptimized,...rest}){return <img src={src} width={width} height={height} alt={alt} {...rest}/>}',
  "next/dynamic":'export default function dynamic(){return function Stub(){return null}}',
  "@/components/FloatingAiAssistant":'export function FloatingAiAssistant(){return null}',
  "../FloatingAiAssistant":'export function FloatingAiAssistant(){return null}',
};
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}))}}]});
 const files=Object.fromEntries(bundle.outputFiles.map(x=>[path.basename(x.path),x.text]));
 const siteCss=(await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")})).css;
 const css=siteCss+"\n"+fs.readFileSync(path.join(root,"app/admin/admin-workspace.css"),"utf8")+"\n"+(files["fixture.css"]||"");
 const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});
 let count=0;
 const modules=["Vérification professionnelle","Historique boutiques","Centres et formateurs","Boutiques et finances","Formations","Produits Numériques","Utilisateurs","Fortia Protection","Services Agence","Demandes de Devis","Support Post-Achat","Modération","Avis & Signalements","Campagnes & Événements","Bannières du Site","Contenu du Site (CMS)","Blog & Articles","Tarifs KYC","Documents juridiques","Administrateurs","Données de démonstration","Vue d’ensemble"];
 try {
 for(const width of (process.env.FORTIA_ADMIN_WIDTHS||"320,390,768,1280").split(",").map(Number))for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.route("**/*",async route=>{
   const u=new URL(route.request().url());if(u.origin!==base)return route.abort();
   if(u.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:files["fixture.js"]});
   if(u.pathname==="/fixture.css")return route.fulfill({contentType:"text/css",body:css});
   if(u.pathname==="/api/admin/session")return route.fulfill({json:{isAdmin:true,admin:{role:new URL(page.url()).searchParams.get("role")||"superadmin"}}});
   if(u.pathname==="/api/admin/professional-history")return route.fulfill({json:{success:true,page:1,total:0,counts:{},rows:[]}});
   if(u.pathname==="/pwa-96x96.png")return route.fulfill({contentType:"image/png",body:fs.readFileSync(path.join(root,"public/pwa-96x96.png"))});
   if(u.pathname.startsWith("/api/"))return route.fulfill({status:503,json:{success:false,error:"Données indisponibles dans ce test isolé."}});
   if(u.pathname==="/admin")return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="fr"><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><link rel=stylesheet href="/fixture.css"><div id=root></div><script>localStorage.setItem("fortia_theme_dark",'+JSON.stringify(String(dark))+')</script><script src="/fixture.js"></script>'});
   return route.abort();
  });
  await page.goto(base+"/admin");
  const drawer=page.locator("#admin-navigation"), menu=page.getByRole("button",{name:"Ouvrir la navigation"});
  await page.getByRole("heading",{name:"Vue d’ensemble",exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector("html").classList.contains(localStorage.fortia_theme_dark==="true"?"dark":"light"));
  const widthCheck=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width} ${label}: document overflow`);
    assert.ok(await page.locator(".admin-topbar-inner").evaluate(e=>e.scrollWidth<=e.clientWidth+1),`${width} header overflow`);
    assert.ok(await page.locator(".admin-main").evaluate(e=>e.scrollWidth<=e.clientWidth+1),`${width} ${label}: main overflow`);
  };
  await widthCheck("stats");
  assert.equal(await menu.isVisible(),width<1024,"mobile menu visibility");
  if(width>=1024)assert.equal(await drawer.getByRole("button",{name:"Fermer la navigation"}).count(),0);
  if(process.env.FORTIA_ADMIN_SCREENSHOTS&&(width===320||width===1280))await page.screenshot({path:path.join(process.env.FORTIA_ADMIN_SCREENSHOTS,`admin-${width}-${dark?"dark":"light"}.png`)});
  await page.getByRole("button",{name:"Notifications",exact:true}).click();
  const pop=page.locator(".admin-notif-popover");
  await pop.waitFor();let box=await pop.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);
  await page.getByRole("button",{name:"Notifications",exact:true}).click();
  if(width<1024){
   await menu.click();await drawer.getByRole("searchbox").waitFor();
   assert.equal(await menu.getAttribute("aria-expanded"),"true");
   await drawer.getByRole("searchbox").fill("verification");assert.equal(await drawer.getByRole("button",{name:/Vérification professionnelle/}).count(),1);
   await page.keyboard.press("Escape");assert.equal(await menu.getAttribute("aria-expanded"),"false");
  }
  for(const label of modules){
   if(width<1024)await menu.click();
   await drawer.getByRole("button",{name:label,exact:false}).first().click();
   await page.locator(".admin-module-title").waitFor();
   if(width<1024){assert.equal(await menu.getAttribute("aria-expanded"),"false");await drawer.getByRole("searchbox").waitFor({state:"hidden"});}
   await page.waitForTimeout(40);
   await widthCheck(label);
   if(process.env.FORTIA_ADMIN_SCREENSHOTS&&width===390&&!dark&&label==="Vérification professionnelle")await page.screenshot({path:path.join(process.env.FORTIA_ADMIN_SCREENSHOTS,"admin-390-kyc.png")});
   assert.deepEqual(errors,[],label);
   count++;
  }
  console.log(width+"px "+(dark?"dark":"light")+": "+modules.length+" modules OK");
  // Confirm restricted role menus use the real server role, never a stale default.
  if(width===390&&!dark){
    for(const [role,allowed,denied] of [["kyc",["Vue d’ensemble","Vérification professionnelle"],["Boutiques et finances","Utilisateurs","Administrateurs"]],["financier",["Vue d’ensemble","Boutiques et finances","Fortia Protection"],["Vérification professionnelle","Utilisateurs","Administrateurs"]],["superviseur",["Vue d’ensemble"],["Historique boutiques","Administrateurs","Utilisateurs"]]]){
      await page.goto(base+"/admin?role="+role);
      await page.getByRole("heading",{name:"Vue d’ensemble",exact:true}).waitFor();
      await menu.click();
      await drawer.getByRole("searchbox").waitFor();
      for(const name of allowed)assert.equal(await drawer.getByRole("button",{name,exact:false}).count(),1,`${role} absent ${name}`);
      for(const name of denied)assert.equal(await drawer.getByRole("button",{name,exact:false}).count(),0,`${role} unexpected ${name}`);
      await page.keyboard.press("Escape");
      count++;
    }
    await page.goto(base+"/admin?login=1");
    await page.getByRole("heading",{name:"Espace Administration Sécurisé"}).waitFor();
    assert.equal(await drawer.count(),0);
    const pwd=page.getByLabel("Mot de passe",{exact:true});
    await pwd.fill("fixture-test-1234");
    await page.getByRole("button",{name:"Afficher le mot de passe"}).click();
    assert.equal(await pwd.getAttribute("type"),"text");
    await page.getByRole("button",{name:"Masquer le mot de passe"}).click();
    assert.equal(await pwd.getAttribute("type"),"password");
    count++;
  }
  await page.close();
 }
 }finally{await browser.close()}
 console.log("Admin workspace navigation and shell checks:",count);
})().catch(e=>{console.error(e);process.exitCode=1});
