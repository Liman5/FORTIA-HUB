const assert = require("node:assert/strict");
const path = require("node:path"), fs = require("node:fs");
const root = path.resolve(__dirname,"..");
const {build} = require("esbuild");
const {chromium} = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const mocks = {
 "next/link": 'export default function Link({href,children,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
 "next/navigation": 'export function useRouter(){return {push(path){window.fixturePath=path}}}; export function usePathname(){return "/"}',
 "./FloatingAiAssistant": 'export function FloatingAiAssistant(){return null}',
 "./campaign/Runtime": 'export function HeaderSeason(){return null}',
 "@/lib/store/AppStore": 'export function useAppStore(){return {siteContent:{}}}',
 "@/lib/store/useDisplayCurrency": 'export function useDisplayMoneyConfig(){return {currency:"XOF"}}',
 "@/lib/services/appNotifications": 'export function getNotifSettings(){return {enabled:false}}',
 "@/lib/store/domains/contexts": `import React,{createContext,useContext,useState} from 'react';
 const Ui=createContext(null);
 export function MockUi({children}){const [searchQuery,setSearchQuery]=useState("");return <Ui.Provider value={{searchQuery,setSearchQuery}}>{children}</Ui.Provider>}
 export function useUi(){return useContext(Ui)};
 export function useAuth(){return {isAdmin:false,isUserLoggedIn:false,userProfile:null,sessionChecking:false}};
 export function useCatalog(){return {courses:[{id:"course-1",slug:"canva-design",title:"Canva pour les débutants",categoryLabel:"Design",description:"Créer une affiche",instructor:{name:"Équipe Fortia"}}]}};
 export function useMarketplace(){return {marketplaceProducts:[
 {id:"1",slug:"kit-canva",title:"Kit de modèles Canva professionnels",description:"Pack graphique",typeLabel:"PDF",storeName:"Studio test",isPublished:true,isApproved:true},
 {id:"2",slug:"guide-canva",title:"Guide Canva : créer des visuels",description:"Guide",typeLabel:"PDF",storeName:"Studio test",isPublished:true,isApproved:true},
 {id:"3",slug:"secret",title:"Canva secret non publié",description:"",typeLabel:"PDF",storeName:"Studio test",isPublished:false,isApproved:true},
 ],stores:[],services:[],freelances:[],enterprises:[],blogPosts:[]}}`,
};
const source = `import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {Navbar} from "./components/Navbar";
import {SearchResultsModal} from "./components/SearchResultsModal";
import {AndroidRuntime} from "./components/AndroidRuntime";
import {ThemeProvider} from "./lib/store/ThemeProvider";
import {MockUi,useUi} from "@/lib/store/domains/contexts";
function App(){
 const [open,setOpen]=useState(false); const {searchQuery,setSearchQuery}=useUi();
 return <><Navbar activeTab="home" setActiveTab={()=>{}} isAdmin={false} setIsAdmin={()=>{}} onOpenSearch={()=>setOpen(true)} searchQuery={searchQuery} setSearchQuery={setSearchQuery}/><main style={{height:"150vh"}}>Page de test</main><div id="mock-bottom" style={{position:"fixed",bottom:8}}>Navigation inchangée</div>{open && <SearchResultsModal onClose={()=>{setOpen(false);setSearchQuery("")}} onNavigate={()=>setOpen(false)}/>}<AndroidRuntime/><output id="state">{searchQuery}</output></>
}
createRoot(document.getElementById("root")).render(<ThemeProvider><MockUi><App/></MockUi></ThemeProvider>);`;
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const css=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8")+bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try {
  for(const native of [true,false]) for(const width of [320,390]) for(const dark of [false,true]){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce",userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1 FCMReady":"Mozilla/5.0 Android"});
   const err=[];page.on("pageerror",e=>err.push(String(e)));
   await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html '+(native?'data-android="true"':'')+'><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button,input{font:inherit}button{border:0;background:none;cursor:pointer}h1,h2,h3,p{margin:0}a{text-decoration:none;color:inherit}.hidden{display:none}'+css+'</style><script>localStorage.setItem("fortia_theme_dark","'+dark+'");window.nativeListeners={};window.exitCalls=0; window.Capacitor={Plugins:{App:{addListener:async(name,callback)=>{window.nativeListeners[name]=callback;return {remove:()=>delete window.nativeListeners[name]}},exitApp:async()=>{window.exitCalls++}}}};</script></head><body><div id=root></div><script src="/fixture.js"></script></body></html>'});
    if(url.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
    return route.abort();
   });
   await page.goto("https://fixture.invalid/");
   await page.waitForFunction(d=>document.documentElement.classList.contains(d?"dark":"light"),dark);
   const trigger=page.locator("#app-search-trigger-android");
   if(native){
    await trigger.waitFor();
    let header=await trigger.boundingBox();assert.ok(header.width<=width&&header.height>=44);
    await trigger.tap();
    const dialog=page.getByRole("dialog",{name:"Recherche Fortia Hub"});
    await dialog.waitFor();
    const input=dialog.getByRole("searchbox");await input.waitFor();
    assert.equal(await input.evaluate(el=>document.activeElement===el),true);
    await dialog.getByText("Explorer Fortia Hub",{exact:true}).waitFor();
    const layout=()=>dialog.evaluate(el=>({w:el.clientWidth,h:el.getBoundingClientRect().height,overflow:el.scrollWidth>el.clientWidth+1,bg:getComputedStyle(el).backgroundColor}));
    const geom=await layout();assert.equal(geom.w,width);assert.equal(geom.h,844);assert.equal(geom.overflow,false);assert.equal(geom.bg,dark?"rgb(7, 20, 38)":"rgb(243, 245, 248)");
    await input.fill("Canva");
    await dialog.getByText("Kit de modèles Canva professionnels",{exact:true}).waitFor();
    assert.equal(await dialog.getByText("Canva secret non publié").count(),0);
    assert.equal(await dialog.getByText("Canva pour les débutants",{exact:true}).count(),1);
    const rows=await dialog.getByRole("button").evaluateAll(els=>els.filter(x=>x.textContent.includes("Canva")).map(x=>({overflow:x.scrollWidth>x.clientWidth+1,height:x.getBoundingClientRect().height})));
    assert.ok(rows.every(x=>!x.overflow&&x.height>=44),JSON.stringify(rows));
    if(width===390&&process.env.FORTIA_SEARCH_SCREENSHOTS){fs.mkdirSync(process.env.FORTIA_SEARCH_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.FORTIA_SEARCH_SCREENSHOTS,dark?"search-dark.png":"search-light.png")});}
    // Simulated keyboard resize (Chromium, not the actual Android IME).
    await page.setViewportSize({width,height:440});
    await page.waitForFunction(()=>document.querySelector('[aria-label="Recherche Fortia Hub"]').getBoundingClientRect().height<=440.5);
    assert.equal((await layout()).overflow,false);
    await dialog.getByRole("button",{name:"Effacer la recherche"}).click();
    assert.equal(await input.inputValue(),"");assert.equal(await input.evaluate(el=>document.activeElement===el),true);
    await input.fill("aucun-resultat-fixture");
    await dialog.getByText("Aucun résultat",{exact:true}).waitFor();
    await input.fill("Canva");
    await page.waitForFunction(()=>window.nativeListeners.backButton);
    await page.evaluate(()=>window.nativeListeners.backButton({canGoBack:false}));
    await dialog.waitFor({state:"hidden"});
    assert.equal(await page.evaluate(()=>window.exitCalls),0);
    assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
    assert.equal(await page.locator("#state").textContent(),"");
    await page.evaluate(()=>window.nativeListeners.backButton({canGoBack:false}));
    assert.equal(await page.evaluate(()=>window.exitCalls),1);
    await trigger.tap();await input.fill("Canva");
    await dialog.getByRole("button",{name:/Kit de modèles Canva professionnels/}).click();
    await dialog.waitFor({state:"hidden"});assert.equal(await page.evaluate(()=>window.fixturePath),"/product/kit-canva");
    assert.equal(await page.locator("#state").textContent(),"Canva");
    await trigger.tap();await input.fill("Canva");await input.press("Enter");
    await dialog.waitFor({state:"hidden"});assert.equal(await page.evaluate(()=>window.fixturePath),"/course/canva-design");
    await trigger.tap();await input.fill("Canva");await dialog.getByRole("button",{name:"Voir tout dans la boutique"}).click();
    await dialog.waitFor({state:"hidden"});assert.equal(await page.evaluate(()=>window.fixturePath),"/marketplace");
    assert.equal(await page.locator("#state").textContent(),"Canva");
    await trigger.tap();await dialog.getByRole("button",{name:"Fermer la recherche"}).click();await dialog.waitFor({state:"hidden"});
    assert.equal(await page.evaluate(()=>document.body.style.overflow),"");
   } else {
    const input=page.locator("#app-search-input-mobile");await input.waitFor();
    assert.equal(await trigger.count(),0);await input.focus();
    await page.getByRole("dialog",{name:"Résultats de recherche"}).waitFor();
    assert.equal(await page.getByRole("dialog",{name:"Recherche Fortia Hub"}).count(),0);
    await input.fill("Canva");
    await page.getByText("Kit de modèles Canva professionnels",{exact:true}).waitFor();
    assert.equal(await page.getByText("Canva secret non publié").count(),0);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog",{name:"Résultats de recherche"}).waitFor({state:"hidden"});
   }
   assert.deepEqual(err,[]);
   console.log("PASS",native?"APK":"web/PWA",width,dark?"dark":"light");await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
