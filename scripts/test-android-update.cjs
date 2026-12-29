const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root = path.resolve(__dirname, "..");
const apk = "https://github.com/Liman5/FORTIA-HUB/releases/download/v1.0.7-test.1/FORTIA-HUB-test-1.0.7.apk";
const release = {
  available: true, versionName: "1.0.7", versionCode: 8, minimumVersionCode: 8,
  releaseNotes: "Barres système et recherche améliorées.", downloadUrl: apk,
  store: "github", sha256: "a".repeat(64)
};
const mocks = {
  "@/lib/store/domains/contexts": "export function useAuth(){return {isUserLoggedIn:false,userProfile:null,sessionChecking:false}}",
  "@/lib/services/appNotifications": "export function getNotifSettings(){return {enabled:false}}",
};
const source = "import React from 'react';import { createRoot } from 'react-dom/client';import { AndroidRuntime } from './components/AndroidRuntime';import { ThemeProvider } from './lib/store/ThemeProvider';import * as check from './lib/services/mobileUpdate';window.fixtureCheck=check;createRoot(document.getElementById('root')).render(<ThemeProvider><button id='underlying' onClick={()=>window.underlyingCalls++}>Ouvrir le contenu</button><AndroidRuntime/></ThemeProvider>);";
(async()=>{
  const bundle=await build({
    stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",
    jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},
    plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]
  });
  const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
  const css=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8")+bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
  let passed=0;
  const fixture=async ({native=true,legacy=false,build=7,appId="com.fortiahub.app",dark=false,width=320,response=release,offline=false,fail=false,seen=0,noInfo=false}={})=>{
    let manifest=response;
    let shouldFail=fail;
    let calls=0;
    const page=await browser.newPage({viewport:{width,height:700},isMobile:true,hasTouch:true,
      userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1"+(legacy?"":" FortiaBuild/"+build)+" FCMReady":"Mozilla/5.0 Android"});
    const errors=[];page.on("pageerror",e=>errors.push(String(e)));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if (u.pathname==="/api/mobile/update") {
        calls++;
        assert.equal(u.searchParams.get("versionCode"),String(build));
        assert.equal(route.request().method(),"GET");
        return shouldFail?route.fulfill({status:503,body:"Unavailable"}):route.fulfill({contentType:"application/json",body:JSON.stringify(manifest)});
      }
      if(u.pathname==="/") {
        const config=JSON.stringify({dark,build,appId,offline,seen,noInfo});
        return route.fulfill({contentType:"text/html",body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button,input,a{font:inherit}'+css+'</style><script>const config='+config+';localStorage.setItem("fortia_theme_dark",String(config.dark));if(config.seen)localStorage.setItem("fortia:android-update:last-optional",String(config.seen));window.nativeListeners={};window.exitCalls=0;window.underlyingCalls=0;window.clickedHref="";window.onlineFixture=!config.offline;Object.defineProperty(navigator,"onLine",{get:()=>window.onlineFixture});const subscribe=async(name,callback)=>{window.nativeListeners[name]=callback;return {remove:()=>delete window.nativeListeners[name]}};window.Capacitor={Plugins:{App:{addListener:subscribe,exitApp:async()=>{window.exitCalls++},getInfo:config.noInfo?undefined:async()=>({id:config.appId,build:String(config.build),version:"1.0.6"})},PushNotifications:{addListener:subscribe,checkPermissions:async()=>({receive:"granted"})}}};document.addEventListener("click",event=>{const a=event.target.closest("a");if(a&&a.href.startsWith("https://github.com")){window.clickedHref=a.href;event.preventDefault();}});</script></head><body><div id=root></div><script src="/fixture.js"></script></body></html>'});
      }
      if(u.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
      return route.abort();
    });
    await page.goto("https://fixture.invalid/");
    await page.waitForFunction(()=>document.querySelector("#underlying"));
    return {page,errors,getCalls:()=>calls,respond:v=>{manifest=v},fail:()=>{shouldFail=true},fix:()=>{shouldFail=false}};
  };
  const dialog=(p)=>p.locator("dialog[open]");

  const noModal=async(f)=>{
    await f.page.waitForTimeout(400);
    assert.equal(await dialog(f.page).count(),0);
  };
  try{
    for(const dark of [false,true]){
      const f=await fixture({dark,width:dark?390:320});
      await dialog(f.page).waitFor();
      assert.match(await dialog(f.page).innerText(),/Mise à jour requise/);
      assert.equal(await f.page.getByRole("button",{name:"Plus tard"}).count(),0);
      const box=await dialog(f.page).boundingBox();
      assert.ok(box.width<= (dark?390:320)-16 && box.height<=700);
      await f.page.keyboard.press("Escape");
      assert.equal(await dialog(f.page).count(),1);
      await f.page.waitForFunction(()=>window.nativeListeners.backButton);
      await f.page.evaluate(()=>window.nativeListeners.backButton({canGoBack:false}));
      assert.equal(await dialog(f.page).count(),1);
      assert.equal(await f.page.evaluate(()=>window.exitCalls),0);
      assert.equal(await f.page.getByRole("link",{name:"Télécharger la mise à jour"}).getAttribute("href"),apk);
      if(process.env.FORTIA_UPDATE_SCREENSHOTS){fs.mkdirSync(process.env.FORTIA_UPDATE_SCREENSHOTS,{recursive:true});await f.page.screenshot({path:path.join(process.env.FORTIA_UPDATE_SCREENSHOTS,dark?"update-dark.png":"update-light.png")});}
      await f.page.getByRole("link",{name:"Télécharger la mise à jour"}).click();
      assert.equal(await f.page.evaluate(()=>window.clickedHref),apk);
      // Removing network/failed server availability must release even a mandatory gate.
      await f.page.evaluate(()=>{window.onlineFixture=false;window.dispatchEvent(new Event("offline"))});
      await dialog(f.page).waitFor({state:"hidden"});
      await f.page.locator("#underlying").click();
      assert.equal(await f.page.evaluate(()=>window.underlyingCalls),1);
      assert.deepEqual(f.errors,[]);
      await f.page.close();passed++;console.log("PASS mandatory, Android back, external approved download, offline fail-open",dark?"dark":"light");
    }

    {
      const f=await fixture({response:{...release,minimumVersionCode:7}});
      await dialog(f.page).waitFor();
      assert.equal(await f.page.getByRole("button",{name:"Plus tard"}).count(),1);
      await f.page.getByRole("button",{name:"Plus tard"}).click();
      await dialog(f.page).waitFor({state:"hidden"});
      await f.page.evaluate(()=>window.dispatchEvent(new Event("fortia:native-foreground")));
      await noModal(f);
      assert.equal(await f.page.evaluate(()=>localStorage.getItem("fortia:android-update:last-optional")),"8");
      assert.ok(f.getCalls()>=2);assert.deepEqual(f.errors,[]);
      await f.page.close();passed++;console.log("PASS optional dismissed, once per release across foreground events");
    }

    {
      const f=await fixture({legacy:true,build:7});
      await dialog(f.page).waitFor();
      assert.match(await dialog(f.page).innerText(),/1\.0\.7/);
      assert.ok(f.getCalls()>=1);assert.deepEqual(f.errors,[]);
      await f.page.close();passed++;console.log("PASS installed 1.0.6 build 7, legacy UA with no FortiaBuild marker");
    }
    for(const input of [
      {native:false}, {build:8}, {offline:true}, {fail:true}, {appId:"com.fake.app"}, {noInfo:true},
      {response:{...release,downloadUrl:"https://evil.example/FORTIA-HUB-test-1.0.7.apk"}},
      {response:{...release,downloadUrl:apk+"?evil=true"}},
      {response:{...release,sha256:"unknown"}},
      {response:{...release,minimumVersionCode:9}},
      {response:{...release,store:"play"}}
    ]){
      const f=await fixture(input);await noModal(f);
      if(!input.native&&input.native===false||input.offline||input.noInfo||input.appId)assert.equal(f.getCalls(),0);
      assert.deepEqual(f.errors,[]);await f.page.close();passed++;console.log("PASS fail-open",JSON.stringify(input));
    }
    {
      const f=await fixture({response:{available:false}});
      await noModal(f);f.respond(release);
      await f.page.waitForFunction(()=>window.nativeListeners.pushNotificationReceived);
      await f.page.evaluate(()=>window.nativeListeners.pushNotificationReceived({data:{kind:"mobile-update",url:"/?fortia-update=1"}}));
      await dialog(f.page).waitFor();
      f.fail();
      await f.page.getByRole("button",{name:"Vérifier à nouveau"}).click();
      await dialog(f.page).waitFor({state:"hidden"});
      f.fix();await f.page.evaluate(()=>window.nativeListeners.pushNotificationActionPerformed({notification:{data:{url:"/?fortia-update=1"}}}));
      await dialog(f.page).waitFor();
      assert.equal(await f.page.evaluate(()=>location.pathname),"/");
      assert.deepEqual(f.errors,[]);await f.page.close();passed++;
      console.log("PASS foreground and tapped push recheck, delivery outage unlock, no navigation");
    }
    console.log("ALL",passed,"update fixture scenarios passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
