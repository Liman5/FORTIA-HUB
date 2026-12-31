// Actual campaign/auth entrypoint + native runtime and pre-paint bootstrap in
// isolated Chromium. No production APIs, accounts or physical Android device.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,".."), base="https://launch-order-fixture.invalid";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const brand=fs.readFileSync(path.join(root,"public/fortia-native-launch.webp"));
const poster=fs.readFileSync(path.join(root,"public/fortia-banners/launch-1.webp"));
const pwa=fs.readFileSync(path.join(root,"public/pwa-96x96.png"));
const source='import React from "react";import{hydrateRoot}from "react-dom/client";import{CampaignRuntime}from "./components/campaign/Runtime";import{AndroidRuntime}from "./components/AndroidRuntime";hydrateRoot(document.getElementById("root"),<><CampaignRuntime><main id="dashboard">Tableau de bord</main></CampaignRuntime><AndroidRuntime/></>);';
const metaSource='import{defaults}from "./lib/data/campaigns";import{nativeLaunchBootstrap,nativeLaunchStyle}from "./lib/services/nativeCampaignLaunch";module.exports={defaults,nativeLaunchBootstrap,nativeLaunchStyle};';
const mocks={
 "next/navigation":'export const usePathname=()=>location.pathname;',
 "@/lib/store/AppStore":'import{useEffect,useState}from "react";export function useAppStore(){const[sessionChecking,setChecking]=useState(window.fixtureChecking);useEffect(()=>{const ready=()=>setChecking(false);window.addEventListener("fixture:ready",ready);return()=>window.removeEventListener("fixture:ready",ready)},[]);return{userProfile:{},isUserLoggedIn:false,stores:[],courses:[],sessionChecking,isKycModalOpen:false,isVendorApplicationModalOpen:false,isAdminAuthModalOpen:false};}',
 "@/lib/store/ThemeProvider":'const theme={setStatusBarColor(){}};export const useTheme=()=>theme;',
 "@/lib/store/domains/contexts":'export const useAuth=()=>({isUserLoggedIn:false,userProfile:{},sessionChecking:false});',
 "@/lib/services/appNotifications":'export const getNotifSettings=()=>({enabled:false});',
 "./AndroidUpdateManager":'export const AndroidUpdateManager=()=>null;',
};
const sample='window.launchFrames=[];function sample(){const main=document.getElementById("dashboard"),launch=document.querySelector("[data-campaign-visible] [aria-label=Passer]");const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=="hidden";window.launchFrames.push({dashboard:visible(main),campaign:visible(launch),gate:document.documentElement.dataset.fortiaLaunch==="pending"});requestAnimationFrame(sample)}sample();';
(async()=>{
 const meta=await build({stdin:{contents:metaSource,resolveDir:root,loader:"ts"},bundle:true,platform:"node",format:"cjs",write:false});
 const moduleObj={exports:{}};new Function("module","exports","require",meta.outputFiles[0].text)(moduleObj,moduleObj.exports,require);
 const {defaults,nativeLaunchBootstrap,nativeLaunchStyle}=moduleObj.exports;
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"esm",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({...(process.env.FORTIA_CHROME_EXECUTABLE?{executablePath:process.env.FORTIA_CHROME_EXECUTABLE}:{channel:"chrome"}),headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
 let count=0;
 async function fixture(o={}){
  const conf=defaults();conf.launch=o.disabled!==true;Object.assign(conf.items[0],{duration:o.duration||2,title:"Campagne de lancement test",animated:false});
  const page=await browser.newPage({viewport:{width:o.width||390,height:844},userAgent:o.web?"Mozilla/5.0 Chrome":"Mozilla/5.0 Android FortiaAndroid/1",isMobile:!o.web,hasTouch:!o.web});
  const errors=[],impressions=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.route("https://**/*",async route=>{
   try{
    const url=new URL(route.request().url());if(url.origin!==base)return await route.abort();
    if(url.pathname==="/fixture.js"){await sleep(o.hydration||0);return await route.fulfill({contentType:"text/javascript",body:js});}
    if(url.pathname==="/fixture.css")return await route.fulfill({contentType:"text/css",body:css});
    if(url.pathname==="/api/campaigns"){
     if(route.request().method()==="POST"){impressions.push(route.request().postDataJSON());return await route.fulfill({contentType:"application/json",body:"{}"});}
     await sleep(o.apiDelay||0);return await route.fulfill({status:o.badApi?503:200,contentType:"application/json",body:JSON.stringify(conf)});
    }
    if(url.pathname==="/fortia-native-launch.webp")return await route.fulfill({contentType:"image/webp",body:brand});
    if(url.pathname===conf.items[0].image){await sleep(o.imageDelay||0);return await route.fulfill(o.badImage?{status:404,body:"missing"}:{contentType:"image/webp",body:poster});}
    if(url.pathname.startsWith("/pwa-"))return await route.fulfill({contentType:"image/png",body:pwa});
    return await route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="fr" class="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+nativeLaunchStyle+'</style><script>'+nativeLaunchBootstrap+'</script><link rel="stylesheet" href="/fixture.css"><style>*,*::before,*::after{box-sizing:border-box}body{margin:0}main{height:100vh}body:has([data-campaign-visible]){overflow:hidden}</style></head><body><div id="root"><div style="display:contents"><main id="dashboard">Tableau de bord</main></div></div><script>window.fixtureChecking='+!!o.authDelay+';window.nativeCallbacks={};window.Capacitor={Plugins:{App:{addListener:(name,cb)=>{window.nativeCallbacks[name]=cb;return{remove(){delete window.nativeCallbacks[name]}}},exitApp(){}}}};'+(o.authDelay?'setTimeout(()=>{window.fixtureChecking=false;window.dispatchEvent(new Event("fixture:ready"))},'+o.authDelay+');':'')+sample+'</script><script type="module" src="/fixture.js"></script></body></html>'});
   }catch{/* expired network route, or closed page */}
  });
  await page.goto(base+(o.pathname||"/member"),{waitUntil:"commit"});await page.waitForFunction(()=>Array.isArray(window.launchFrames));
  if(!o.web&&!o.pathname&&!o.disabled&&!o.badApi){
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),"pending");
    assert.equal(await page.locator("#dashboard").isVisible(),false,"SSR dashboard hidden before hydration");
  }
  return{page,errors,impressions,async done(label){assert.deepEqual(errors,[],label);await page.close();console.log("PASS",label);count++;}};
 }
 async function assertNoEarlyDashboard(page,from=0){
  const frames=await page.evaluate(from=>window.launchFrames.slice(from),from);
  const firstCampaign=frames.findIndex(f=>f.campaign);assert.ok(firstCampaign>=0,"campaign painted");
  assert.ok(frames.slice(0,firstCampaign+1).every(f=>!f.dashboard),"dashboard never painted before campaign");
  assert.ok(frames.every(f=>!(f.dashboard&&f.campaign)),"campaign never overlaps dashboard");
  assert.ok(frames.some(f=>f.gate&&!f.dashboard),"pre-paint cover visible");
 }
 async function waitCampaign(page){await page.getByRole("button",{name:"Passer"}).waitFor({state:"visible",timeout:4500});await page.waitForFunction(()=>window.launchFrames.some(f=>f.campaign));}
 async function waitDashboard(page){await page.locator("#dashboard").waitFor({state:"visible",timeout:6000});assert.equal(await page.getByRole("button",{name:"Passer"}).isVisible(),false);}
 try{
  for(const width of [320,390,430]){
   const f=await fixture({width,hydration:250,apiDelay:650,imageDelay:200,authDelay:500});
   await waitCampaign(f.page);await assertNoEarlyDashboard(f.page);
   await f.page.getByRole("button",{name:"Passer"}).click();await waitDashboard(f.page);
   await f.page.waitForTimeout(100);assert.equal(f.impressions.filter(x=>x.type==="view").length,1);
   await f.done("cold Android launch before dashboard "+width+"px");
  }
  {
   const f=await fixture({apiDelay:300,duration:2});
   await waitCampaign(f.page);await f.page.getByRole("button",{name:"Passer"}).click();await waitDashboard(f.page);
   await f.page.waitForFunction(()=>typeof window.nativeCallbacks.appStateChange==="function");
   await f.page.evaluate(()=>{window.nativeCallbacks.appStateChange({isActive:true});document.dispatchEvent(new Event("visibilitychange"));});
   await f.page.waitForTimeout(750);assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),"finished");
   assert.equal(await f.page.getByRole("button",{name:"Passer"}).isVisible(),false);
   const start=await f.page.evaluate(()=>{const start=window.launchFrames.length;window.dispatchEvent(new Event("fortia:native-foreground"));return start;});
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),"pending");
   await f.page.getByRole("button",{name:"Passer"}).waitFor({state:"visible"});
   await f.page.waitForFunction(start=>window.launchFrames.slice(start).some(f=>f.campaign),start);
   await assertNoEarlyDashboard(f.page,start);
   const opened=Date.now();await waitDashboard(f.page);assert.ok(Date.now()-opened>=1400,"two-second duration preserved");
   await f.page.waitForTimeout(100);assert.equal(f.impressions.filter(x=>x.type==="view").length,2);
   const sameRoute=new URL(f.page.url()).pathname;await f.page.reload({waitUntil:"domcontentloaded"});
   assert.equal(new URL(f.page.url()).pathname,sameRoute);await waitDashboard(f.page);await f.page.waitForTimeout(800);
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),undefined);
   assert.equal(f.impressions.filter(x=>x.type==="view").length,2);
   await f.done("warm foreground, permission focus no repeat, actual duration, same-session reload");
  }
  for(const [label,o] of [
   ["disabled campaign",{disabled:true}],
   ["API unavailable",{badApi:true}],
   ["API timeout",{apiDelay:3100}],
   ["broken image",{badImage:true}],
   ["slow image",{imageDelay:3100}],
   ["slow session",{authDelay:3100}],
   ["hydration watchdog",{hydration:4500}],
  ]){
   const f=await fixture(o);await waitDashboard(f.page);await f.page.waitForTimeout(o.hydration?1200:1400);
   const frames=await f.page.evaluate(()=>window.launchFrames);
   assert.ok(frames.some(f=>f.gate&&!f.dashboard));
   assert.ok(frames.every(f=>!f.campaign),"late campaign after fallback");
   assert.equal(f.impressions.filter(x=>x.type==="view").length,0);
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch==="pending"),false);
   await f.done(label+" fails open, no late campaign");
  }
  for(const pathname of ["/login","/admin","/offline-library.html"]){
   const f=await fixture({pathname,hydration:700});await waitDashboard(f.page);
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),undefined);
   await f.done("excluded route "+pathname+" accessible");
  }
  {
   const f=await fixture({web:true,duration:1,pathname:"/member"});await waitCampaign(f.page);await waitDashboard(f.page);
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.fortiaLaunch),undefined);
   assert.equal(await f.page.evaluate(()=>document.documentElement.dataset.android),undefined);
   await f.done("ordinary web/PWA campaign unchanged");
  }
 }finally{await browser.close();}
 console.log("Scenarios passed:",count);
})().catch(error=>{console.error(error);process.exitCode=1});
