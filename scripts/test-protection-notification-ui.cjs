// Offline browser fixture; no authentication, push provider or real data.
const assert=require("node:assert/strict");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const native=process.env.FORTIA_NATIVE_UI==="1",nativeCss=require("node:fs").readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const source="import React,{useState} from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {NotificationCenter} from './components/NotificationCenter';\nimport {Navbar} from './components/Navbar';\nimport {NotificationHeadsUp} from './components/NotificationHeadsUp';\nconst today=new Date().toISOString(), yesterday=new Date(Date.now()-86400000).toISOString();\nconst rows=[{id:\"global\",title:\"Annonce commune\",message:\"Information de la plateforme\",date:yesterday,read:false,type:\"info\",isGlobal:true},{id:\"message\",title:\"Nouveau message\",message:\"Vous avez reçu un message du formateur.\",date:today,read:false,type:\"info\",isGlobal:false,linkTab:\"messages:fixture-thread\"},{id:\"order\",title:\"Commande confirmée\",message:\"Un paiement est validé.\",date:yesterday,read:true,type:\"success\",isGlobal:false,linkTab:\"protection:fixture-enrollment\"},{id:\"unknown\",title:\"Date inconnue\",message:\"Annonce historique.\",date:\"bad\",read:false,type:\"warning\",linkTab:\"assistance:fixture-case\"}];\nfunction App(){const [items,setItems]=useState(rows);const [tab,setTab]=useState(\"\");const [heads,setHeads]=useState(false);return <><Navbar activeTab={tab} setActiveTab={v=>{setTab(v);window.__route=v}} isAdmin={false} setIsAdmin={()=>{}} searchQuery=\"\" setSearchQuery={()=>{}} isUserLoggedIn={true} userName=\"Fixture\" userEmail=\"fixture@example.invalid\" notifications={items} hideSearch={true}/><NotificationCenter notifications={items} onMarkAsRead={id=>setItems(p=>p.map(r=>r.id===id?{...r,read:true}:r))} onMarkAllAsRead={()=>setItems(p=>p.map(r=>r.isGlobal===false?{...r,read:true}:r))} onDeleteNotification={id=>setItems(p=>p.filter(r=>r.id!==id))} onNavigateTab={v=>{window.__route=v}}/><button type=\"button\" onClick={()=>setHeads(true)}>Simuler une alerte</button>{heads&&<NotificationHeadsUp title=\"Alerte de test\" message=\"Message de test isolé\" onOpen={()=>{setHeads(false);window.__route=\"/fixture-target\"}} onDismiss={()=>setHeads(false)}/>}</>}\ncreateRoot(document.getElementById(\"root\")!).render(<App/>);\n";
const mocks={
  "next/navigation": 'export function usePathname(){return location.pathname}',
  "next/link": 'import React from "react";export default function Link({href,children,onClick,...rest}){return <a {...rest} href={href} onClick={e=>{e.preventDefault();onClick?.(e);window.__route=href}}>{children}</a>}',
  "@/lib/store/ThemeProvider": 'export function useTheme(){return {isDarkMode:false,toggleTheme(){}}}',
  "./FloatingAiAssistant": 'export function FloatingAiAssistant(){return null}',
  "./campaign/Runtime": 'export function HeaderSeason(){return null}',
  "@/lib/services/appNotifications": 'export function getNotificationPermission(){return "granted"} export async function requestNotificationPermission(){throw Error("No live push")}',
  "@/lib/services/pushDevice": 'export async function connectPushDevice(){throw Error("No live push")}',
  "@/lib/services/nativePush": 'export const nativePermissionEvent="fixture-native"; export function isNativeAndroid(){return document.documentElement.dataset.android==="true";}'
};
(async()=>{
  const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"tsx"}));}}]});
  const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
  const css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
  const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  try{
    for(const width of [320,390,1280])for(const dark of [false,true]){
      const page=await browser.newPage({viewport:{width,height:844}});
      const errors=[];page.on("pageerror",e=>errors.push(String(e)));
      const calls=[];
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.pathname==="/"){return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?'dark':'')+'" '+(native?'data-android="true"':'')+'><meta name=viewport content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:'+(dark?'#071b36':'#f2f4f8')+';font:16px Arial}button,input,select{font:inherit}button{border:0;background:transparent;cursor:pointer}h1,h2,h3,p{margin:0}a{text-decoration:none;color:inherit}'+nativeCss+css+'</style><div id=root></div><script src="/fixture.js"></script>'});}
        if(url.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
        if(url.pathname==="/pwa-96x96.png")return route.fulfill({status:404,body:""});
        calls.push(url.pathname);return route.abort();
      });
      await page.goto("http://fixture.invalid/");
      await page.getByRole("heading",{name:"Notifications",exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:"Notifications, 1 non lues"}).count(),1);
      await page.getByRole("button",{name:"Notifications, 1 non lues"}).click();
      const tray=page.getByRole("region",{name:"Notifications récentes"});await tray.waitFor();
      const box=await tray.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width+.5&&box.y>=0&&box.y+box.height<=844);
      assert.equal(await tray.getByText("Annonce commune").count(),1);
      const trayColor=await tray.evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(trayColor,dark?"rgb(16, 38, 65)":"rgb(255, 255, 255)");
      assert.equal(await tray.getByRole("link").filter({hasText:"Commande confirmée"}).getAttribute("href"),"/formation-accompagnee/fixture-enrollment");
      assert.equal(await tray.getByRole("link").filter({hasText:"Date inconnue"}).getAttribute("href"),"/assistance?c=fixture-case");
      await tray.getByRole("link").filter({hasText:"Nouveau message"}).click();
      assert.equal(await page.evaluate(()=>window.__route),"/messages?c=fixture-thread");
      assert.equal(await tray.count(),0);
      await page.getByRole("button",{name:"Notifications, 1 non lues"}).click();await page.keyboard.press("Escape");
      assert.equal(await tray.count(),0);
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute("aria-label")),"Notifications, 1 non lues");
      await page.getByRole("button",{name:"Non lues 1"}).click();
      assert.equal(await page.getByText("Annonce commune").count(),0);
      await page.getByRole("button",{name:"Tout marquer comme lu"}).click();
      await page.getByText("Vous avez tout lu").waitFor();
      await page.getByRole("button",{name:"Toutes",exact:true}).click();
      await page.getByRole("listitem").filter({hasText:"Commande confirmée"}).getByRole("link",{name:"Ouvrir"}).click();
      assert.equal(await page.evaluate(()=>window.__route),"/formation-accompagnee/fixture-enrollment");
      await page.getByRole("listitem").filter({hasText:"Date inconnue"}).getByRole("link",{name:"Ouvrir"}).click();
      assert.equal(await page.evaluate(()=>window.__route),"/assistance?c=fixture-case");
      assert.equal(await page.getByRole("button",{name:/Supprimer la notification : Annonce commune/}).count(),0);
      assert.equal(await page.getByRole("button",{name:/Supprimer la notification : Date inconnue/}).count(),0);
      const action=page.getByRole("button",{name:"Supprimer la notification : Commande confirmée"});
      const size=await action.boundingBox();assert.ok(size.height>=44&&size.width>=44);
      await action.click();assert.equal(await page.getByText("Commande confirmée").count(),0);
      assert.equal(await page.getByText("Envoyer un test").isVisible(),false);
      await page.getByText("Alertes sur cet appareil").click();
      assert.equal(await page.getByText("Envoyer un test").isVisible(),true);
      await page.getByRole("button",{name:"Simuler une alerte"}).click();
      const dismiss=page.getByRole("button",{name:"Fermer la notification",exact:true});
      const dismissBox=await dismiss.boundingBox();assert.ok(dismissBox.x>=0&&dismissBox.x+dismissBox.width<=width+.5&&dismissBox.width>=44&&dismissBox.height>=44);
      await dismiss.click();assert.equal(await dismiss.count(),0);
      await page.getByRole("button",{name:"Simuler une alerte"}).click();
      await page.getByRole("button").filter({hasText:"Alerte de test"}).click();
      assert.equal(await page.evaluate(()=>window.__route),"/fixture-target");
      assert.equal(await dismiss.count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);assert.deepEqual(calls,[]);
      console.log(width+"px "+(dark?"sombre":"clair")+": OK");
      await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
