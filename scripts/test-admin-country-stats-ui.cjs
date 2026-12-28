// Isolated browser fixture: no production data or credentials.
const assert=require("node:assert/strict"),path=require("node:path"),{build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {AdminCountryStats} from "./components/admin/users/AdminCountryStats";
createRoot(document.getElementById("root")).render(<AdminCountryStats/>);
`;
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"}});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,headless:true,args:["--no-sandbox"]});
 try{for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});
  let calls=0,fail=false;const errors=[];page.on("pageerror",e=>errors.push(String(e)));
  await page.route("**/*",async route=>{
   const {pathname}=new URL(route.request().url());
   if(pathname==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang=fr><meta name=viewport content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:8px;font:16px Arial;background:#071b36}button{font:inherit}'+css+'</style><div id=root></div><script src="/fixture.js"></script>'});
   if(pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
   if(pathname==="/api/admin/platform-users/countries"){
    calls++;
    return route.fulfill({status:fail?403:200,contentType:"application/json",body:JSON.stringify(fail?{success:false,error:"Accès refusé."}:{success:true,data:{total:4,identified:3,unknown:1,countries:[{country:"TG",name:"Togo",count:2},{country:"FR",name:"France",count:1}],discovery:{answered:2,unanswered:2,sources:[{source:"facebook",name:"Facebook",count:2}]}}})});
   }
   return route.abort();
  });
  await page.goto("http://fixture.invalid/");
  const button=page.getByRole("button",{name:/Inscriptions par pays/});await button.waitFor();
  assert.equal(calls,0);assert.equal(await button.getAttribute("aria-expanded"),"false");
  await button.click();await page.getByText("Togo",{exact:false}).waitFor();assert.equal(calls,1);
  assert.equal(await button.getAttribute("aria-expanded"),"true");
  assert.ok(await page.getByText("Pays non déterminé",{exact:false}).isVisible());
  assert.ok(await page.getByText("Facebook",{exact:true}).isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await button.click();assert.equal(await page.getByText("Togo",{exact:false}).count(),0);
  await button.click();assert.equal(calls,1);
  fail=true;await page.getByRole("button",{name:"Actualiser la répartition par pays"}).click();
  await page.getByRole("alert").waitFor();assert.equal(calls,2);
  assert.equal(await page.getByRole("alert").innerText(),"Accès refusé.");
  fail=false;await page.getByRole("button",{name:"Actualiser la répartition par pays"}).click();await page.getByRole("alert").waitFor({state:"detached"});
  assert.equal(calls,3);assert.deepEqual(errors,[]);
  console.log(width+"px : OK");await page.close();
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
