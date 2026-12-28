// Synthetic end-to-end test: real saveLessonOffline() transfer, process restart,
// exact HTTPS origin fallback, and media playback. No internet or real account.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const { chromium }=require(process.env.FORTIA_PLAYWRIGHT_CORE||'playwright-core');
const { build }=require(process.env.FORTIA_ESBUILD||'esbuild');
const site="https://www.fortiahub.com";
const origin=site+"/offline-library.html";
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"fortia-offline-fixture-"));
const video=fs.readFileSync(path.join(root,"tests/fixtures/offline-test.mp4"));
const storage="https://fixture-storage.invalid/fixture.mp4";
const assets={"/offline-library.html":"text/html","/offline-library.js":"application/javascript",
"/offline-reader/pdf.min.mjs":"application/javascript","/offline-reader/pdf.worker.min.mjs":"application/javascript","/pwa-192x192.png":"image/png"};
const headers={"cache-control":"no-store"};
const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:; media-src blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
let ctx;
let offline=false,owner="fixtureA",allowed=true,downloads=0,grants=0,scriptFetches=0;
const nativeFile=process.env.FORTIA_NATIVE_READER;
(async()=>{
 const bundle=(await build({stdin:{contents:"export {saveLessonOffline,listOffline} from './lib/services/offlineVideo';",resolveDir:root,loader:"ts"},bundle:true,format:"esm",platform:"browser",write:false})).outputFiles[0].text;
 const setup=async()=>{
  ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,args:["--no-sandbox"],serviceWorkers:"block",viewport:{width:390,height:844}});
  await ctx.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===site&&!url.search&&req.method()==="GET"&&assets[url.pathname]){
    const h={...headers,"content-type":assets[url.pathname]};
    if(url.pathname==="/offline-library.js")scriptFetches++;
    if(url.pathname.endsWith(".html") && nativeFile)return route.fulfill({status:200,headers:h,body:fs.readFileSync(nativeFile)});
    if(url.pathname.endsWith(".html"))h["content-security-policy"]=csp;
    return route.fulfill({status:200,headers:h,body:fs.readFileSync(path.join(root,"public",url.pathname.slice(1)))});
   }
   if(offline)return route.abort("internetdisconnected");
   if(url.href===site+"/library?onglet=courses")return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Bibliothèque en ligne</title><h1>Online library fixture</h1>"});
   if(url.href===site+"/setup")return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Test fixture</title>"});
   if(url.href===site+"/download-fixture.js")return route.fulfill({status:200,contentType:"application/javascript",body:bundle});
   if(url.href===site+"/api/auth/session")return route.fulfill({status:200,json:{success:true,user:{id:owner}},headers});
   if(url.href===site+"/api/academy/lessons/media/lesson"){
    if(req.method()==="POST")grants++;
    return route.fulfill({status:allowed?200:403,json:allowed?{success:true,offline:true,courseId:"course",protected:false,kind:"video",url:storage,title:"Vidéo formation test",courseTitle:"Formation test"}:{error:"Denied"},headers});
   }
   if(url.href===storage){downloads++;return route.fulfill({status:200,headers:{"content-type":"video/mp4","content-length":String(video.length),"access-control-allow-origin":site},body:video});}
   return route.abort();
  });
  return ctx.pages()[0]||ctx.newPage();
 };
 let page=await setup();
 await page.goto(site+"/setup");
 await page.evaluate(()=>{localStorage.setItem("fortia_user_logged_in","true");localStorage.setItem("fortia_user_profile",JSON.stringify({id:"fixtureA"}));});
 const result=await page.evaluate(async()=>{
  const m=await import("/download-fixture.js");
  const saved=await m.saveLessonOffline({userId:"fixtureA",courseId:"course",lessonId:"lesson",videoUrl:"",videoProtected:false});
  return {saved,rows:await m.listOffline("fixtureA")};
 });
 assert.equal(result.saved,true);assert.equal(result.rows[0].status,"ready");assert.equal(result.rows[0].received,video.length);
 assert.equal(downloads,1);assert.equal(grants,1);
 // Actual interrupted process, not just switching a tab. No service worker is present.
 await ctx.close();ctx=null;offline=true;
 page=await setup();
 await page.goto(origin,{waitUntil:"domcontentloaded"});
 assert.equal(await page.evaluate(()=>location.origin),site);
 await page.getByText("Vidéo formation test",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Lire",exact:true}).click();
 await page.locator("#reader video").waitFor();
 await page.waitForFunction(()=>document.querySelector("#reader video")?.readyState>=1);
 const info=await page.locator("#reader video").evaluate(async element=>{await element.play();return {width:element.videoWidth,duration:element.duration};});
 assert.equal(info.width,160);assert.ok(info.duration>=.9);
 await page.waitForFunction(()=>document.querySelector("#reader video")?.currentTime>0.1);
 assert.equal(downloads,1);
 // Removal of the local lease is not a server revocation or a deleted file.
 // Offline identity alone stays denied; returning online can restore the loan
 // only through the exact account verified by the actual session endpoint.
 await page.getByRole("button",{name:"Fermer le lecteur"}).click();
 await page.evaluate(()=>localStorage.removeItem("fortia:offline-owner-v1"));
 await page.reload();await page.getByText(/L'autorisation locale manque/).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 offline=false;await page.reload();await page.getByText("Vidéo formation test",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("fortia:offline-owner-v1")).owner),"fixtureA");
 await page.getByRole("button",{name:"Verrouiller les copies locales"}).click();
 await page.reload();await page.getByText(/Vos téléchargements sont verrouillés/).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Vérifier mon accès"}).click();
 await page.getByText("Vidéo formation test",{exact:true}).waitFor();
 offline=true;
 // A separate disposable account cannot see the real downloaded file.
 await page.getByRole("button",{name:"Verrouiller les copies locales"}).click();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 await page.evaluate(()=>{localStorage.setItem("fortia_user_logged_in","true");localStorage.setItem("fortia_user_profile",JSON.stringify({id:"fixtureB"}));localStorage.setItem("fortia:offline-owner-v1",JSON.stringify({owner:"fixtureB",checkedAt:Date.now()}));});
 await page.reload();await page.getByText("Aucun support téléchargé sur cet appareil.",{exact:true}).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 // A native WebView may still expose navigator.onLine=false during handoff,
 // even after transport has recovered. The retry must navigate normally.
 offline=false;
 await page.evaluate(()=>{
   Object.defineProperty(navigator,"onLine",{configurable:true,value:false});
   Object.defineProperty(navigator,"userAgent",{configurable:true,value:navigator.userAgent+" FortiaAndroid/1"});
 });
 await Promise.all([
   page.waitForURL(site+"/library?onglet=courses"),
   page.getByRole("link",{name:"Réessayer en ligne"}).click(),
 ]);
 await page.getByRole("heading",{name:"Online library fixture"}).waitFor();
 assert.equal(downloads,1);
 if(nativeFile)assert.equal(scriptFetches,0,"Packaged native shell must not fetch JS");
 console.log("PASS: real encrypted MP4 download, same HTTPS-origin cold launch without SW, playback, missing lease denied offline and restored online, explicit lock, account isolation, stale navigator.onLine retry to real page, "+(nativeFile?"packaged inline reader":"web reader")+".");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(ctx)await ctx.close();fs.rmSync(profile,{recursive:true,force:true});});
