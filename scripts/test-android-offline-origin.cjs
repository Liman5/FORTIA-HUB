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
const {jsPDF}=require("jspdf");const doc=new jsPDF();doc.text("Produit PDF fixture",15,20);const productPdf=Buffer.from(doc.output("arraybuffer"));
const video=fs.readFileSync(path.join(root,"tests/fixtures/offline-test.mp4"));
const storage="https://fixture-storage.invalid/fixture.mp4";
const assets={"/offline-library.html":"text/html","/offline-library.js":"application/javascript",
"/offline-reader/pdf.min.mjs":"application/javascript","/offline-reader/pdf.worker.min.mjs":"application/javascript","/pwa-192x192.png":"image/png"};
const headers={"cache-control":"no-store"};
const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob:; media-src blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
let ctx;
let offline=false,owner="fixtureA",allowed=true,grantOwner="fixtureA",responseOwner="fixtureA",downloads=0,grants=0,scriptFetches=0;
const nativeFile=process.env.FORTIA_NATIVE_READER;
(async()=>{
 const bundle=(await build({stdin:{contents:"export {saveLessonOffline,listOffline} from './lib/services/offlineVideo'; export {saveOfflineSnapshot,readOfflineSnapshot} from './lib/services/offlineSnapshots'; export {saveProductOffline} from './lib/services/offlineProduct'; export {fetchConversations,fetchMessages} from './lib/services/messagingClient'; export {fetchReceipts} from './lib/services/receiptsClient';",resolveDir:root,loader:"ts"},bundle:true,format:"esm",platform:"browser",write:false})).outputFiles[0].text;
 const setup=async()=>{
  ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,args:["--no-sandbox"],serviceWorkers:"block",viewport:{width:390,height:844}});
  await ctx.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===site&&!url.search&&req.method()==="GET"&&assets[url.pathname]){
    const h={...headers,"content-type":assets[url.pathname]};
    if(url.pathname==="/offline-library.js")scriptFetches++;
    if(url.pathname.endsWith(".html") && nativeFile)return route.fulfill({status:200,headers:h,body:fs.readFileSync(nativeFile,"utf8").replace('data-initial-view="auto"','data-initial-view="home"')});
    if(url.pathname.endsWith(".html"))h["content-security-policy"]=csp;
    return route.fulfill({status:200,headers:h,body:fs.readFileSync(path.join(root,"public",url.pathname.slice(1)))});
   }
   if(offline)return route.abort("internetdisconnected");
   if(url.href===site+"/library?onglet=courses")return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Bibliothèque en ligne</title><h1>Online library fixture</h1>"});
   if(url.href===site+"/setup")return route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Test fixture</title>"});
   if(url.href===site+"/download-fixture.js")return route.fulfill({status:200,contentType:"application/javascript",body:bundle});
   if(url.href===site+"/api/products/offline")return route.fulfill({status:allowed?200:403,json:allowed?{success:true,owner:grantOwner,productId:"p1",fileId:"f1",title:"Produit fixture A",fileName:"Produit PDF fixture.pdf",cover:"/pwa-192x192.png",kind:"pdf",url:"https://fixture-storage.invalid/product.pdf"}:{error:"Denied"},headers});
   if(url.href==="https://fixture-storage.invalid/product.pdf")return route.fulfill({status:200,headers:{"content-type":"application/pdf","content-length":String(productPdf.length),"access-control-allow-origin":site},body:productPdf});
   if(url.pathname==="/api/messages/conversations")return route.fulfill({status:200,json:{success:true,data:{owner:responseOwner,conversations:[{id:"c1",other:{name:"Contact fixture A"},lastMessagePreview:"Oui",lastMessageAt:new Date().toISOString()}]}},headers});
   if(url.pathname==="/api/messages/conversations/c1/messages")return route.fulfill({status:200,json:{success:true,data:{owner:responseOwner,messages:[{id:"m1",mine:true,body:"Conversation privée fixture A",createdAt:new Date().toISOString()}]}},headers});
   if(url.pathname==="/api/payments/receipts")return route.fulfill({status:200,json:{success:true,data:{owner:responseOwner,receipts:[{orderNumber:"Recu fixture A",paidAt:new Date().toISOString(),currency:"XOF",totalMinor:1500,titles:["Achat fixture A"],providerLabel:"Test"}]}},headers});
   if(url.href===site+"/api/auth/session")return route.fulfill({status:200,json:{success:true,user:{id:owner}},headers});
   if(url.href===site+"/api/academy/lessons/media/lesson"){
    if(req.method()==="POST")grants++;
    return route.fulfill({status:allowed?200:403,json:allowed?{success:true,owner,offline:true,courseId:"course",protected:false,kind:"video",url:storage,title:"Vidéo formation test",courseTitle:"Formation test"}:{error:"Denied"},headers});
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
  const saved=await m.saveLessonOffline({userId:"fixtureA",courseId:"course",lessonId:"lesson",videoUrl:"",videoProtected:false,courseCover:"/pwa-192x192.png"});
  await m.saveOfflineSnapshot("fixtureA","profile",{name:"Profil fixture A",accountType:"buyer"});
  await m.fetchReceipts();await m.fetchConversations();await m.fetchMessages("c1");
  // Wait for optional encrypted background writes before process shutdown.
  for(const scope of ["receipts","conversations","messages:c1"]){for(let i=0;i<40&&!await m.readOfflineSnapshot("fixtureA",scope);i++)await new Promise(r=>setTimeout(r,25));}
  await m.saveProductOffline({owner:"fixtureA",productId:"p1",fileId:"f1"});
  return {saved,rows:await m.listOffline("fixtureA")};
 });
 assert.equal(result.saved,true);assert.equal(result.rows[0].status,"ready");assert.equal(result.rows[0].received,video.length);
 assert.equal(downloads,1);assert.equal(grants,1);
 // Fail closed when the server responds for a different account or denies the file.
 grantOwner="fixtureB";responseOwner="fixtureB";
 const mismatch=await page.evaluate(async()=>{
   const m=await import("/download-fixture.js");
   let productRejected=false;try{await m.saveProductOffline({owner:"fixtureA",productId:"p1",fileId:"f1"});}catch{productRejected=true;}
   const [receipts,conversations,messages]=await Promise.all([m.fetchReceipts(),m.fetchConversations(),m.fetchMessages("c1")]);
   return {productRejected,receipts:receipts.success,conversations:conversations.success,messages:messages.success};
 });
 assert.deepEqual(mismatch,{productRejected:true,receipts:false,conversations:false,messages:false});
 grantOwner="fixtureA";responseOwner="fixtureA";allowed=false;
 assert.equal(await page.evaluate(async()=>{try{await (await import("/download-fixture.js")).saveProductOffline({owner:"fixtureA",productId:"p1",fileId:"f1"});return false;}catch{return true;}}),true);
 allowed=true;
 const expiry=await page.evaluate(async()=>{const m=await import("/download-fixture.js");const realNow=Date.now,advanced=realNow()+49*3600000;const previous=localStorage.getItem("fortia:offline-owner-v1");try{Date.now=()=>advanced;localStorage.setItem("fortia:offline-owner-v1",JSON.stringify({owner:"fixtureA",checkedAt:advanced}));return await m.readOfflineSnapshot("fixtureA","profile");}finally{Date.now=realNow;localStorage.setItem("fortia:offline-owner-v1",previous);}});
 assert.equal(expiry,null);
 // Refill valid snapshots after testing the mismatch.
 await page.evaluate(async()=>{const m=await import("/download-fixture.js");await m.fetchReceipts();await m.fetchConversations();await m.fetchMessages("c1");for(const scope of ["receipts","conversations","messages:c1"]){for(let i=0;i<40&&!await m.readOfflineSnapshot("fixtureA",scope);i++)await new Promise(r=>setTimeout(r,25));}});

 // Actual interrupted process, not just switching a tab. No service worker is present.
 await ctx.close();ctx=null;offline=true;
 page=await setup();
 await page.goto(origin,{waitUntil:"domcontentloaded"});
 assert.equal(await page.evaluate(()=>location.origin),site);
 // Test navigation with transport unavailable and protected data from the actual encrypted cache.
 await page.getByRole("button",{name:"Accueil",exact:true}).click();await page.getByRole("heading",{name:"Accueil",exact:true}).waitFor();
 await page.getByRole("button",{name:"Compte",exact:true}).click();await page.getByText("Profil fixture A",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Messages",exact:true}).click();await page.getByRole("button",{name:/Contact fixture A/}).click();await page.getByText("Conversation privée fixture A",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();
 await page.getByRole("button",{name:"Reçus",exact:true}).click();await page.getByText("Achat fixture A",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Produits",exact:true}).click();await page.getByText("Produit fixture A",{exact:true}).waitFor();
 if(process.env.FORTIA_CAPTURE_FIXTURE==="1"){
   await page.evaluate(()=>Object.defineProperty(navigator,"userAgent",{configurable:true,value:navigator.userAgent+" FortiaAndroid/1"}));
   await page.getByRole("button",{name:"Lire",exact:true}).click();await page.getByText(/Mettez à jour l'application Fortia Hub/).waitFor();
   assert.equal(await page.locator("#reader canvas,#reader video").count(),0);
   await page.evaluate(()=>{
     window.__captureEvents=[];window.__autoCaptureAck=false;
     window.FortiaCaptureBridge={onmessage:null,postMessage(message){
       window.__captureEvents.push({message,content:document.querySelectorAll("#reader canvas,#reader video,#reader audio").length});
       if(message.startsWith("begin:")&&window.__autoCaptureAck)queueMicrotask(()=>this.onmessage({data:message.slice(6)+":ready"}));
     }};
   });
   await page.getByRole("button",{name:"Lire",exact:true}).click();
   await page.waitForFunction(()=>window.__captureEvents.some(e=>e.message.startsWith("begin:")));
   assert.equal(await page.locator("#reader canvas,#reader video").count(),0,"no content before ACK");
   await page.evaluate(()=>{const begin=window.__captureEvents.find(e=>e.message.startsWith("begin:"));window.FortiaCaptureBridge.onmessage({data:"ffffffffffffffffffffffffffffffff:ready"});window.__autoCaptureAck=true;});
   assert.equal(await page.locator("#reader canvas,#reader video").count(),0,"foreign token ignored");
   await page.evaluate(()=>{const begin=window.__captureEvents.find(e=>e.message.startsWith("begin:"));window.FortiaCaptureBridge.onmessage({data:begin.message.slice(6)+":ready"});});
 }else await page.getByRole("button",{name:"Lire",exact:true}).click();
 await page.locator("#reader canvas").waitFor();
 await page.getByRole("button",{name:"Fermer le lecteur",exact:true}).click();
 if(process.env.FORTIA_CAPTURE_FIXTURE==="1"){
   await page.waitForFunction(()=>window.__captureEvents.some(e=>e.message.startsWith("end:")));
   const events=await page.evaluate(()=>window.__captureEvents);
   assert.equal(events.find(e=>e.message.startsWith("end:")).content,0,"content removed before native release");
   // Reloads reset this mock; complete remaining existing tests with the browser reader.
   await page.evaluate(()=>Object.defineProperty(navigator,"userAgent",{configurable:true,value:navigator.userAgent.replace(" FortiaAndroid/1","")}));
 }
 await page.getByRole("button",{name:"Formations",exact:true}).click();
 await page.locator("#copies img.course-cover").waitFor();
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
 await page.reload();await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();await page.getByText(/L'autorisation locale manque/).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 offline=false;await page.reload();await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();await page.getByText("Vidéo formation test",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("fortia:offline-owner-v1")).owner),"fixtureA");
 await page.getByRole("button",{name:"Verrouiller les copies locales"}).click();
 await page.reload();await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();await page.getByText(/Vos téléchargements sont verrouillés/).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Vérifier mon accès"}).click();
 await page.getByText("Vidéo formation test",{exact:true}).waitFor();
 offline=true;
 // A separate disposable account cannot see the real downloaded file.
 await page.getByRole("button",{name:"Verrouiller les copies locales"}).click();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 await page.evaluate(()=>{localStorage.setItem("fortia_user_logged_in","true");localStorage.setItem("fortia_user_profile",JSON.stringify({id:"fixtureB"}));localStorage.setItem("fortia:offline-owner-v1",JSON.stringify({owner:"fixtureB",checkedAt:Date.now()}));});
 await page.reload();await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();await page.getByText("Aucun support téléchargé sur cet appareil.",{exact:true}).waitFor();
 assert.equal(await page.getByText("Vidéo formation test",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Compte",exact:true}).click();assert.equal(await page.getByText("Profil fixture A",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Messages",exact:true}).click();assert.equal(await page.getByText("Contact fixture A",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Bibliothèque",exact:true}).click();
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
