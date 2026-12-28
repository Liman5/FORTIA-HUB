// Actual Chromium touch gestures, no real data or network.
const assert=require("node:assert/strict"), path=require("node:path");
const root=path.resolve(__dirname,"..");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const source=`import React from "react";
import {createRoot} from "react-dom/client";
import {Navbar} from "./components/Navbar";
import {PullToRefresh} from "./components/layout/PullToRefresh";
function App(){return <><Navbar activeTab="member" setActiveTab={()=>{}} isAdmin={false} setIsAdmin={()=>{}} searchQuery="" setSearchQuery={()=>{}} isUserLoggedIn={true} notifications={[]} hideSearch={true}/><PullToRefresh pathname={location.pathname} enabled={location.pathname!=="/register"}><div id="ready" style={{height:200,background:"#eaeef4"}}>Prêt</div><form onSubmit={e=>e.preventDefault()}><label>Nom de test<input aria-label="Nom de test" defaultValue=""/></label></form><div id="nested" style={{height:120,overflowY:"auto"}}><div style={{height:500}}>Liste interne</div></div><div style={{height:1300}}>Longue page</div></PullToRefresh></>}
createRoot(document.getElementById("root")!).render(<App/>);`;
const mocks={
  "next/link":'export default function Link({href,children,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
  "@/lib/store/ThemeProvider":'export function useTheme(){return {isDarkMode:document.documentElement.classList.contains("dark"),toggleTheme(){}}}',
  "./FloatingAiAssistant":'import styles from "./components/layout/FortiaNavigation.module.css";export function FloatingAiAssistant(){return <div><button type="button" className={styles.utility} aria-label="Assistant"><svg width="18" height="18"/></button></div>}',
  "./campaign/Runtime":'export function HeaderSeason(){return null}'
};
(async()=>{
const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"tsx"}));}}]});
const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
const browser=await chromium.launch({channel:"chrome",executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,headless:true,args:["--no-sandbox"]});
try{
 for(const width of [320,390])for(const dark of [false,true]){
   const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true}),ctx=page.context(),cdp=await ctx.newCDPSession(page);
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));let docs=0;
   await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(["/member","/register"].includes(url.pathname)){docs++;return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?'dark':'')+'"><meta name=viewport content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button,input{font:inherit}button{border:0;background:none;cursor:pointer}h1,h2,h3,p{margin:0}a{text-decoration:none;color:inherit}'+css+'</style><div id=root></div><script src="/fixture.js"></script>'});}
    if(url.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
    if(url.pathname==="/pwa-96x96.png")return route.fulfill({status:404,body:""});
    return route.abort();
   });
   const url="http://fixture.invalid/member?view=summary#fixture";
   async function ready(){await page.locator("#ready").waitFor();await page.waitForFunction(()=>document.documentElement.hasAttribute("data-fortia-pull"))}
   async function gesture({dx=0,dy=150,release=true,target="#ready",x=36,y}={}){
    const r=await page.locator(target).boundingBox();const startY=y??r.y+18;
    const point=(ratio)=>({x:x+dx*ratio,y:startY+dy*ratio,id:1});
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point(0)]});
    for(let i=1;i<=8;i++){await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[point(i/8)]});await page.waitForTimeout(16)}
    if(release)await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
   }
   await page.goto(url);await ready();
   assert.equal(await page.getByRole("button",{name:"Actualiser la page actuelle",exact:true}).count(),0);
   const controls=await page.locator("#app-header button:visible, #app-header a:visible").evaluateAll(els=>els.map(el=>({x:el.getBoundingClientRect().x,right:el.getBoundingClientRect().right,label:el.getAttribute("aria-label")})));
   for(const control of controls)assert.ok(control.x>=-.5&&control.right<=width+.5,JSON.stringify(control));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.evaluate(async()=>{
     localStorage.setItem("fixture-session","owner-a");sessionStorage.setItem("fixture-draft","draft-a");
     const db=await new Promise((ok,no)=>{const r=indexedDB.open("fixture-downloads",1);r.onupgradeneeded=()=>r.result.createObjectStore("files");r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
     await new Promise((ok,no)=>{const tx=db.transaction("files","readwrite");tx.objectStore("files").put("download-a","id");tx.oncomplete=ok;tx.onerror=()=>no(tx.error);});db.close();
   });
   await gesture({dy:40});await page.waitForTimeout(350);assert.equal(docs,1);assert.equal(await page.getByRole("status").count(),0);
   await gesture({dx:150,dy:10});await page.waitForTimeout(350);assert.equal(docs,1);
   await gesture({target:"#nested",dy:150});await page.waitForTimeout(350);assert.equal(docs,1);
   await page.evaluate(()=>scrollTo(0,400));await page.waitForTimeout(200);await gesture({y:300,dy:150});await page.waitForTimeout(350);assert.equal(docs,1);
   await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(200);
   await gesture({release:false});await page.getByText("Relâchez pour actualiser").waitFor();assert.equal(docs,1);
   await Promise.all([page.waitForEvent("load"),cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]})]);await ready();
   assert.equal(docs,2);assert.equal(page.url(),url);assert.equal(await page.evaluate(()=>performance.getEntriesByType("navigation")[0].type),"reload");
   const field=page.getByRole("textbox",{name:"Nom de test"});await field.fill("brouillon non enregistré");await page.evaluate(()=>scrollTo(0,0));
   const cancel=page.waitForEvent("dialog").then(async d=>{assert.equal(d.type(),"confirm");await d.dismiss()});await gesture();await cancel;assert.equal(docs,2);assert.equal(await field.inputValue(),"brouillon non enregistré");
   const accept=page.waitForEvent("dialog").then(d=>d.accept());await Promise.all([accept,page.waitForEvent("load"),gesture()]);await ready();assert.equal(docs,3);assert.equal(page.url(),url);
   await ctx.setOffline(true);assert.equal(await page.evaluate(()=>navigator.onLine),false);
   await Promise.all([page.waitForEvent("load"),gesture()]);await ready();assert.equal(docs,4);
   const persisted=await page.evaluate(async()=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open("fixture-downloads",1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const stored=await new Promise((ok,no)=>{const r=db.transaction("files").objectStore("files").get("id");r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});db.close();return [localStorage.getItem("fixture-session"),sessionStorage.getItem("fixture-draft"),stored]});
   assert.deepEqual(persisted,["owner-a","draft-a","download-a"]);
   await ctx.setOffline(false);await page.goto("http://fixture.invalid/register");await ready();await gesture();await page.waitForTimeout(350);assert.equal(docs,5);
   assert.deepEqual(errors,[]);console.log("PASS",width,dark?"sombre":"clair","gestes courts, latéraux, imbriqués, défilement, relâchement, session, confirmation, hors ligne et inscription");await page.close();
 }
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
