// Actual switch component in Chromium with isolated fixture only.
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const postcss=require("postcss"),tailwind=require("@tailwindcss/postcss"),{build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await build({stdin:{contents:'import React from "react";import{createRoot}from"react-dom/client";import{InternalSandboxControl}from"./components/admin/InternalSandboxControl";createRoot(document.getElementById("root")).render(<InternalSandboxControl/>);',resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js"});
 const js=bundle.outputFiles[0].text,css=(await postcss([tailwind({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")})).css;
 const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});
 let checks=0;
 try{for(const width of [320,390,1280])for(const theme of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:800}});
  let enabled=false,configured=true,denied=false,writes=0;const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.route("https://fixture.invalid/**",async r=>{
   const p=new URL(r.request().url()).pathname;
   if(p==="/")return r.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+theme+'"><meta name=viewport content="width=device-width,initial-scale=1"><style>'+css+'</style><div class=admin-page-shell id=root></div><script src=/fixture.js></script></html>'});
   if(p==="/fixture.js")return r.fulfill({contentType:"application/javascript",body:js});
   if(p==="/api/admin/internal-sandbox"){
    if(denied)return r.fulfill({status:403,json:{error:"Réservé au superadministrateur."}});
    if(r.request().method()==="PUT"){
      assert.equal(r.request().headers()["x-fortia-internal"],"sandbox-control");writes++;enabled=r.request().postDataJSON().enabled;
    }
    return r.fulfill({json:{success:true,configured,enabled,requested:enabled,allUsers:true}});
   }
   return r.abort();
  });
  await page.goto("https://fixture.invalid/");
  const activate=page.getByRole("button",{name:"Activer les tests"}),stop=page.getByRole("button",{name:"Arrêter tous les tests"});
  await activate.waitFor();assert.equal(await activate.isEnabled(),true);
  await activate.click();await stop.waitFor();assert.equal(writes,1);
  assert.ok(await page.getByText("Activé",{exact:true}).isVisible());
  await stop.click();await activate.waitFor();assert.equal(writes,2);assert.equal(enabled,false);
  configured=false;await page.getByRole("button",{name:"Actualiser"}).click();await page.getByText(/serveur ne permet pas/).waitFor();assert.equal(await activate.isDisabled(),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  denied=true;await Promise.all([page.waitForResponse(r=>r.url().includes("internal-sandbox")&&r.status()===403),page.reload()]);await page.getByRole("region",{name:"Mode test de la plateforme"}).waitFor({state:"detached"});
  assert.deepEqual(errors,[]);await page.close();checks++;
 }}finally{await browser.close()}
 console.log("Internal sandbox control UI:",checks);
})().catch(e=>{console.error(e);process.exitCode=1});
