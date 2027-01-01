const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const { chromium }=require(process.env.FORTIA_PLAYWRIGHT_CORE || require.resolve("playwright-core",{paths:[root,path.join(root,"fortia-campaign-tools")]}));
const {jsPDF}=require("jspdf");
const files=new Set(["/sw.js","/offline-library.html","/offline-library.js","/offline-reader/pdf.min.mjs","/offline-reader/pdf.worker.min.mjs","/manifest.json","/favicon.svg","/favicon.png","/pwa-192x192.png","/pwa-512x512.png","/maskable-icon-512x512.png","/apple-touch-icon.png"]);
const content={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".mjs":"application/javascript; charset=utf-8",".json":"application/json",".png":"image/png",".svg":"image/svg+xml"};
let account="fixtureA", denyMedia=false, transportDown=false;
const server=http.createServer((req,res)=>{
  // Chrome context emulation does not always apply to service-worker fetches.
  // Close the fixture transport too; an offline response cannot come from the server.
  if(transportDown){req.socket.destroy();return;}
  const pathname=new URL(req.url,"http://127.0.0.1").pathname;
  if(pathname==="/setup"||pathname==="/library"||pathname==="/member"){
    res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"private, no-store"});
    return res.end("<!doctype html><title>Private fixture</title><h1>PRIVATE-PAGE-FIXTURE</h1>");
  }
  if(pathname==="/api/auth/session"){
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"private,no-store"});
    return res.end(JSON.stringify({success:true,user:{id:account}}));
  }
  if(pathname.startsWith("/api/academy/lessons/media/")){
    res.writeHead(denyMedia?403:200,{"Content-Type":"application/json","Cache-Control":"private,no-store"});
    return res.end(JSON.stringify(denyMedia?{error:"Denied"}:{success:true,owner:account,offline:true,courseId:"course",protected:false}));
  }
  if(!files.has(pathname)){res.writeHead(404);return res.end();}
  const file=path.join(root,"public",pathname.slice(1));
  try{res.writeHead(200,{"Content-Type":content[path.extname(file)]||"application/octet-stream","Cache-Control":"public,max-age=60"});res.end(fs.readFileSync(file));}catch{res.writeHead(404);res.end();}
});
(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
    const context=await browser.newContext({viewport:{width:390,height:844}});
    const page=await context.newPage();
    await page.goto(base+"/setup");
    const doc=new jsPDF();doc.text("Fichier PDF de test",15,20);
    const pdf=Array.from(new Uint8Array(doc.output("arraybuffer")));
    await page.evaluate(async(pdf)=>{
      function lease(id){
        localStorage.setItem("fortia_user_logged_in","true");
        localStorage.setItem("fortia_user_profile",JSON.stringify({id}));
        localStorage.setItem("fortia:offline-owner-v1",JSON.stringify({owner:id,checkedAt:Date.now()}));
      }
      lease("fixtureA");
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("fortia-offline-videos",2);r.onupgradeneeded=()=>{const s=r.result.createObjectStore("lessons",{keyPath:"key"});s.createIndex("userId","userId");r.result.createObjectStore("chunks");};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const wav=new Uint8Array(44+3200),view=new DataView(wav.buffer);const label=(at,s)=>{for(let i=0;i<s.length;i++)wav[at+i]=s.charCodeAt(i);};
      label(0,"RIFF");view.setUint32(4,wav.length-8,true);label(8,"WAVE");label(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,8000,true);view.setUint32(28,16000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);label(36,"data");view.setUint32(40,3200,true);
      const b64=a=>btoa(String.fromCharCode(...a));
      const rows=[["fixtureA","ready","Audio disponible",wav,"audio/wav",false,0],["fixtureA","protected","Audio protégé",wav,"audio/wav",true,0],["fixtureA","expired","Audio expiré",wav,"audio/wav",false,49],["fixtureA","pdf","PDF disponible",new Uint8Array(pdf),"application/pdf",false,0],["fixtureA","legacy","Ancienne copie",wav,"audio/wav",false,0],["fixtureB","other","SECRET COMPTE B",wav,"audio/wav",false,0]];
      for(const [userId,lessonId,title,file,contentType,videoProtected,age] of rows){
        const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
        const secret=videoProtected?"CODE1234":"fortia::offline::"+userId;
        const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),"PBKDF2",false,["deriveKey"]);
        const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:150000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt"]);
        const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,file);
        const tx=db.transaction("lessons","readwrite");tx.objectStore("lessons").put({key:"fh_"+userId+"_course_"+lessonId,userId,courseId:"course",lessonId,title,courseTitle:"Formation de test",videoUrl:"",contentType,videoProtected,salt:b64(salt),iv:b64(iv),data,size:file.byteLength,grantVersion:lessonId==="legacy"?undefined:1,authorizedAt:Date.now()-age*3600000-1,source:"https://fixture.invalid/media/"+lessonId,savedAt:Date.now()-age*3600000});
        await new Promise((r,j)=>{tx.oncomplete=r;tx.onerror=()=>j(tx.error);});
      }
      const tx=db.transaction("lessons","readwrite");tx.objectStore("lessons").put({key:"fh_fixtureA_course_partial",userId:"fixtureA",courseId:"course",lessonId:"partial",title:"Audio partiel",courseTitle:"Formation de test",contentType:"audio/wav",videoProtected:false,salt:"",iv:"",data:new ArrayBuffer(0),size:500,received:250,chunks:1,savedAt:Date.now()});
      await new Promise((r,j)=>{tx.oncomplete=r;tx.onerror=()=>j(tx.error);});db.close();
      await navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"});await navigator.serviceWorker.ready;
      if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener("controllerchange",r,{once:true}));
    },pdf);
    await page.goto(base+"/library");assert.match(await page.locator("body").innerText(),/PRIVATE-PAGE-FIXTURE/);
    const cacheKeys=await page.evaluate(async()=>{const result=[];for(const name of await caches.keys()){const c=await caches.open(name);for(const r of await c.keys())result.push(new URL(r.url).pathname);}return result;});
    assert.ok(cacheKeys.includes("/offline-library.html"));assert.ok(cacheKeys.includes("/offline-reader/pdf.worker.min.mjs"));assert.ok(!cacheKeys.includes("/library"));assert.ok(!cacheKeys.some(s=>s.startsWith("/api/")));
    transportDown=true;await context.setOffline(true);
    await page.goto(base+"/library?mode=offline",{waitUntil:"domcontentloaded"});
    await page.getByRole("heading",{name:"Mes téléchargements"}).waitFor({timeout:5000}).catch(async error=>{ console.error("Offline page:",page.url(),await page.locator("body").innerText()); throw error; });
    const audio=page.locator("article").filter({hasText:"Audio disponible"});
    await audio.getByRole("button",{name:"Lire",exact:true}).waitFor();
    assert.equal(await page.getByText("SECRET COMPTE B",{exact:true}).count(),0);
    assert.equal(await page.locator("article").filter({hasText:"Audio partiel"}).getByRole("button",{name:"Lire",exact:true}).count(),0);
    assert.equal(await page.locator("article").filter({hasText:"Audio expiré"}).getByRole("button",{name:"Lire",exact:true}).count(),0);
    assert.equal(await page.locator("article").filter({hasText:"Ancienne copie"}).getByRole("button",{name:"Lire",exact:true}).count(),0);
    await audio.getByRole("button",{name:"Lire",exact:true}).click();
    await page.locator("#reader audio").waitFor();
    await page.waitForFunction(()=>document.querySelector("#reader audio")?.readyState>=1);
    await page.getByRole("button",{name:"Fermer le lecteur"}).click();
    const protectedCard=page.locator("article").filter({hasText:"Audio protégé"});
    await protectedCard.getByLabel("Code de la formation").fill("bad-code");
    await protectedCard.getByRole("button",{name:"Lire",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("déchiffrer"));
    await protectedCard.getByLabel("Code de la formation").fill("CODE1234");
    await protectedCard.getByRole("button",{name:"Lire",exact:true}).click();
    await page.locator("#reader audio").waitFor();
    await page.getByRole("button",{name:"Fermer le lecteur"}).click();
    await page.locator("article").filter({hasText:"PDF disponible"}).getByRole("button",{name:"Lire",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#reader canvas")?.width>0&&document.querySelector("#reader .controls span")?.textContent==="1 / 1",{timeout:15000});
    await page.getByRole("button",{name:"Verrouiller les copies locales"}).click();
    assert.equal(await page.locator("article").count(),0);assert.equal(await page.locator("#reader canvas").count(),0);
    await page.evaluate(()=>{localStorage.setItem("fortia_user_logged_in","true");localStorage.setItem("fortia_user_profile",JSON.stringify({id:"fixtureB"}));localStorage.setItem("fortia:offline-owner-v1",JSON.stringify({owner:"fixtureB",checkedAt:Date.now()}));});
    await page.reload({waitUntil:"domcontentloaded"});await page.getByText("SECRET COMPTE B",{exact:true}).waitFor();
    assert.equal(await page.getByText("Audio disponible",{exact:true}).count(),0);
    account="fixtureB";denyMedia=true;transportDown=false;await context.setOffline(false);
    await page.goto(base+"/offline-library.html");await page.getByText("SECRET COMPTE B",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Lire",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("retirée"));
    assert.equal(await page.locator("#reader audio").count(),0);
    console.log("Browser fixture passed: private page not cached; cold offline /library, audio, protected code, PDF, partial/expired denial, local lock, other account, live revocation.");
    await context.close();
  }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
