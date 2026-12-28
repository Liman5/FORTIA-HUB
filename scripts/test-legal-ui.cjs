const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import AdminLegalPanel from "./components/admin/AdminLegalPanel";
import {MemberOverview} from "./components/member/MemberOverview";
import {LegalDocument} from "./components/legal/LegalDocument";
import {DEFAULT_LEGAL_BUNDLE} from "./lib/data/legalDefaults";
const bundle={...DEFAULT_LEGAL_BUNDLE,terms:DEFAULT_LEGAL_BUNDLE.terms+"\\n<img src=x onerror=alert(1)>"};
createRoot(document.getElementById("root")).render(location.pathname==="/admin"?<AdminLegalPanel/>:location.pathname==="/member"?<MemberOverview user={{id:"fixture",email:"member@example.invalid",name:"Test",accountType:"buyer"}} kycStatus="non_demandee" orders={[]} products={[]} stores={[]} providerEligible={false} freelanceEligible={false} isAdmin={false} openKyc={()=>{}} openVendor={()=>{}} openInstructor={()=>{}}/>:<LegalDocument kind={location.pathname==="/politique-confidentialite"?"privacy":"terms"} bundle={bundle}/>);
`;
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){const mocks={"next/link":'export default function Link({children,href,...rest}){return <a href={href} {...rest}>{children}</a>}',"@/lib/store/favoritesStore":'export function useFavorites(){return {count:0}}',"../Atelier":'export function Atelier(){return null}',"@/components/ui/CurrencySelector":'export function CurrencySelector(){return null}',"./ProfileHeader":'export function ProfileHeader(){return <h1>Mon profil</h1>}' };b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,moduleCss=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const globalCss=await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")});
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try { for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on("pageerror",e=>errors.push(String(e)));
  let draft={revision:"",terms:"Conditions initiales",privacy:"Confidentialité initiale",updatedAt:null};
  let published={version:"initial",publishedAt:null,terms:draft.terms,privacy:draft.privacy,internalTest:true};
  let history=[{version:published.version,publishedAt:null,internalTest:true}],requests=[];
  await page.route("https://fixture.invalid/**",async r=>{
   const pathname=new URL(r.request().url()).pathname;
   if(["/admin","/member","/conditions-utilisation","/politique-confidentialite"].includes(pathname))return r.fulfill({contentType:"text/html",body:'<!doctype html><html lang=fr class="'+(width===1280?"dark":"light")+'"><meta name=viewport content="width=device-width, initial-scale=1"><style>'+globalCss.css+moduleCss+'</style><body style="'+(pathname==="/admin"?"background:#061827;color:white;padding:8px":"")+'"><div id=root></div><script src=/fixture.js></script></body></html>'});
   if(pathname==="/fixture.js")return r.fulfill({contentType:"text/javascript",body:js});
   if(pathname==="/api/admin/legal"){
     if(r.request().method()==="PUT"){
       assert.equal(r.request().headers()["x-fortia"],"legal");const p=r.request().postDataJSON();requests.push(p);
       if(p.action==="save")draft={revision:"revision-1",terms:p.terms,privacy:p.privacy,updatedAt:"2026-12-28T18:00:00Z"};
       if(p.action==="publish"){assert.equal(p.confirmed,true);published={version:"published-2",publishedAt:draft.updatedAt,terms:draft.terms,privacy:draft.privacy,internalTest:p.internalTest};history.push({version:published.version,publishedAt:published.publishedAt,internalTest:true});draft.revision="revision-2";}
     }
     return r.fulfill({contentType:"application/json",body:JSON.stringify({draft,published,history})});
   }
   return r.abort();
  });
  await page.goto("https://fixture.invalid/member");
  const termsLink=page.getByRole("link",{name:"Conditions d’utilisation"}),privacyLink=page.getByRole("link",{name:"Politique de confidentialité"});
  await termsLink.waitFor();assert.equal(await termsLink.getAttribute("href"),"/conditions-utilisation");assert.equal(await privacyLink.getAttribute("href"),"/politique-confidentialite");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await termsLink.click();
  await page.getByRole("heading",{level:1}).waitFor();assert.equal(await page.getByRole("heading",{level:2}).count(),11);
  assert.ok(await page.getByText("Version de test interne",{exact:false}).isVisible());assert.equal(await page.locator("img").count(),0);assert.equal(await page.getByText("<img src=x onerror=alert(1)>",{exact:true}).count(),1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole("link",{name:"Politique de confidentialité"}).click();await page.getByRole("heading",{name:"Politique de confidentialité"}).waitFor();assert.equal(await page.getByRole("heading",{level:2}).count(),10);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto("https://fixture.invalid/admin");
  const terms=page.getByLabel(/Conditions générales d.utilisation/),privacy=page.getByLabel(/Politique de confidentialité/);
  await terms.waitFor();const publish=page.getByRole("button",{name:"Publier une nouvelle version"});
  assert.ok(await publish.isDisabled());await terms.fill("Nouvelles conditions <script>");await privacy.fill("Confidentialité en test");
  assert.ok(await publish.isDisabled());await page.getByRole("button",{name:"Enregistrer le brouillon"}).click();await page.getByRole("status").waitFor();assert.equal(requests.length,1);assert.equal(published.version,"initial");
  await publish.click();assert.ok(await page.getByRole("group",{name:"Confirmer la publication"}).isVisible());assert.equal(requests.length,1);
  await page.getByRole("button",{name:"Annuler"}).click();assert.equal(requests.length,1);
  await publish.click();await page.getByRole("button",{name:"Confirmer et publier"}).click();await page.getByText("published-2",{exact:false}).first().waitFor();assert.equal(requests.length,2);assert.equal(published.terms,"Nouvelles conditions <script>");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);await page.close();
  console.log(width+"px PASS: public headings, text escaping, cross-links, no overflow, admin draft save then explicit confirmation/cancel/publish and history");
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});