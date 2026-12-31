// Real test-wallet component, fixture network only; no real account or provider.
const assert=require("node:assert/strict"),path=require("node:path"),{build}=require("esbuild"),
 {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
(async()=>{
 const bundle=await build({stdin:{contents:'import React from "react";import{createRoot}from"react-dom/client";import W from "./components/professional/SandboxWallet";createRoot(document.getElementById("root")).render(<W/>);',resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"}});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({executablePath:process.env.FORTIA_CHROME_EXECUTABLE||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});
 let checks=0;
 try{for(const width of [320,390,1280])for(const theme of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:800}});const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  let enabled=true,posts=0;
  const data={enabled:true,balances:[{currency:"USD",earned:1000,available:1000,pending:0,paid:0,overdrawn:false},{currency:"XOF",earned:9000,available:9000,pending:0,paid:0,overdrawn:false}],credits:[],payouts:[]};
  await page.route("https://fixture.invalid/**",async route=>{
   const p=new URL(route.request().url()).pathname;
   if(p==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+theme+'"><meta name=viewport content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px Arial;color:'+(theme==="dark"?"white;background:#07182d":"#132b49;background:#f5f7fa")+'}'+css+'</style><div id=root></div><script src=/fixture.js></script></html>'});
   if(p==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
   if(p==="/api/professional/sandbox-wallet"){
    if(route.request().method()==="POST"){
      const body=route.request().postDataJSON();assert.equal(body.currency,"XOF");assert.equal(body.amountMinor,5000);assert.equal(body.simulation,true);assert.ok(body.requestId);posts++;
      data.balances[1].available=4000;data.balances[1].pending=5000;data.payouts=[{id:body.requestId,currency:"XOF",destination:body.destination,amountMinor:5000,status:"pending",requestedAt:new Date().toISOString()}];
    }
    return route.fulfill({json:{success:true,data:{...data,enabled}}});
   }
   return route.abort();
  });
  await page.goto("https://fixture.invalid/");
  await page.getByRole("heading",{name:"Portefeuille de test"}).waitFor();
  await page.getByRole("button",{name:"Retrait test"}).last().click();
  const amount=page.getByLabel("Montant de test (FCFA)"),confirm=page.getByRole("button",{name:"Confirmer le retrait de test"});
  await amount.fill("10 000");await page.getByRole("checkbox").check();assert.equal(await confirm.isDisabled(),true);
  await amount.fill("5 000");await page.getByRole("checkbox").check();assert.equal(await confirm.isEnabled(),true);
  await confirm.click();await page.getByText("Demande de retrait de test enregistrée.",{exact:false}).waitFor();assert.equal(posts,1);
  await page.getByText("En attente (test)",{exact:false}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  enabled=false;await page.getByRole("button",{name:"Actualiser le portefeuille de test"}).click();await page.getByRole("heading",{name:"Portefeuille de test"}).waitFor({state:"detached"});assert.deepEqual(errors,[]);
  await page.close();checks++;
 }}finally{await browser.close()}
 console.log("Sandbox wallet browser scenarios:",checks);
})().catch(e=>{console.error(e);process.exitCode=1});
