const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`import React from "react";import{createRoot}from"react-dom/client";import LoginPage from "./app/login/page";createRoot(document.getElementById("root")).render(<LoginPage/>);`;
const mocks={
"next/link":'export default function Link({href,children,...p}){return <a href={href} {...p}>{children}</a>}',
"@/services/api":'export async function apiLoginUser(){window.loginCalls=(window.loginCalls||0)+1;return {success:true,data:{needsTwoFactor:true,twoFactorToken:"fixture-verified-challenge"}}} export async function apiVerifyTwoFactor(token,otp){window.lastVerification={token,otp};return otp==="654321"?{success:true,data:{user:{id:"fixture"}}}:{success:false,error:"Code Authenticator incorrect."}}',
"@/lib/store/domains/contexts":'export function useAuth(){return {isUserLoggedIn:false,loginUser(){window.loggedIn=true}}}'
};
(async()=>{
 const b=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(x){x.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);x.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=b.outputFiles.find(f=>f.path.endsWith(".js")).text,css=b.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try{for(const width of [320,390,1280])for(const dark of [false,true]){
  const page=await browser.newPage({viewport:{width,height:844},reducedMotion:"reduce"}),errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.route("**/*",r=>{
   const u=new URL(r.request().url());if(u.hostname!=="fortia-auth.invalid")return r.abort();
   if(u.pathname==="/fixture.js")return r.fulfill({contentType:"application/javascript",body:js});
   if(u.pathname==="/pwa-192x192.png")return r.fulfill({contentType:"image/png",body:fs.readFileSync(path.join(root,"public/pwa-192x192.png"))});
   return r.fulfill({contentType:"text/html",body:`<!doctype html><html class="${dark?"dark":"light"}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px system-ui}${css}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`});
  });
  await page.goto("https://fortia-auth.invalid/login");
  await page.getByLabel("Adresse e-mail",{exact:true}).fill("fixture@example.invalid");
  await page.locator("#login-password").fill("Fixture!123");
  await page.getByRole("button",{name:"Se connecter"}).click();
  await page.getByText("Aucun code n’est envoyé par e-mail.",{exact:false}).waitFor();
  assert.equal(await page.getByRole("button",{name:/renvoyer/i}).count(),0);
  await page.getByLabel("Code Authenticator").fill("000000");
  await page.getByRole("button",{name:"Valider le code"}).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.evaluate(()=>window.loginCalls),1);
  await page.getByLabel("Code Authenticator").fill("654321");
  await page.getByRole("button",{name:"Valider le code"}).click();
  await page.getByText("Code validé. Redirection…").waitFor();
  assert.deepEqual(await page.evaluate(()=>window.lastVerification),{token:"fixture-verified-challenge",otp:"654321"});
  assert.equal(await page.evaluate(()=>window.loggedIn),true);
  await page.getByRole("button",{name:"Revenir à la connexion"}).click();
  assert.equal(await page.locator("#login-password").inputValue(),"");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  console.log("PASS login TOTP",width,dark?"dark":"light");await page.close();
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
