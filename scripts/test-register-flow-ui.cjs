const assert=require("node:assert/strict"),path=require("node:path"),{build}=require("esbuild");
const root=path.resolve(__dirname,".."),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const native=process.env.FORTIA_NATIVE_UI==="1",nativeCss=require("node:fs").readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
(async()=>{
 const bundle=await build({stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import RegisterPage from "./app/register/page";createRoot(document.getElementById("root")!).render(<RegisterPage/>);`,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){
 b.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"mock"}));
 b.onResolve({filter:/^@\/lib\/store\/domains\/contexts$/},()=>({path:"auth",namespace:"mock"}));
 b.onLoad({filter:/.*/,namespace:"mock"},args=>({contents:args.path==="link"?"export default function Link({children,href,...props}){return <a href={href} {...props}>{children}</a>}":"export const useAuth=()=>({loginUser:()=>{}});",resolveDir:root,loader:"tsx"}));
 }}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try{
  for(const [width,dark,enterprise,otp] of [[320,false,false,false],[390,true,false,true],[1280,false,true,false]]){
   const page=await browser.newPage({viewport:{width,height:850},reducedMotion:dark?"reduce":"no-preference"});let registrations=[],answers=[];
   await page.route("https://fixture.invalid/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/api/legal")return route.fulfill({json:{version:"internal-test-v1",terms:"test",privacy:"test"}});
    if(url.pathname==="/api/auth/config")return route.fulfill({json:{emailVerificationRequired:otp}});
    if(url.pathname==="/api/auth"){
     const p=route.request().postDataJSON();
     if(p.action==="check-email")return route.fulfill({json:{available:true}});
     if(p.action==="send-otp")return route.fulfill({json:{success:true,sender:"Synthetic fixture",message:"sent"}});
     if(p.action==="verify-otp")return route.fulfill({json:{success:true,verificationToken:"synthetic-verification-token-example"}});
     if(p.action==="register"){registrations.push(p);return route.fulfill({status:201,json:{user:{id:"fixture",accountType:p.accountType,name:p.name,email:p.email,phone:p.phone}}});}
    }
    if(url.pathname==="/api/auth/onboarding"){answers.push(route.request().postDataJSON());return route.fulfill({json:{success:true}});}
    if(url.pathname==="/member")return route.fulfill({contentType:"text/html",body:"<h1>Member fixture</h1>"});
    if(url.pathname==="/register")return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="fr" class="${dark?"dark":""}" ${native?'data-android="true"':""}><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button,input,select{font:inherit}a{color:inherit;text-decoration:none}h1,h2,p{margin:0}${nativeCss}${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`});
    return route.fulfill({status:404,body:""});
   });
   await page.goto("https://fixture.invalid/register");
   assert.equal(await page.getByRole("radio").count(),2);
   assert.ok(await page.getByRole("radio",{name:/Compte personnel/}).isChecked());
   if(enterprise)await page.getByRole("radio",{name:/Entreprise/}).check();
   await page.getByLabel("Nom complet").fill("Synthetic test");
   await page.getByLabel("Adresse e-mail").fill("sample@example.invalid");
   await page.getByLabel("Mot de passe",{exact:true}).fill("Example!123");
   await page.getByLabel("Confirmer le mot de passe").fill("Example!123");
   const phone=page.getByRole("textbox",{name:"Téléphone"});
   await phone.fill("1234");
   const submit=page.getByRole("button",{name:otp?"Recevoir le code de vérification":"Créer mon compte",exact:true});
   await submit.click();assert.equal(registrations.length,0);
   await phone.fill("90 12 34 56");
   await page.getByRole("checkbox",{name:/Conditions d’utilisation/}).check();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await submit.click();
   if(otp){await page.getByLabel("Code de vérification").fill("123456");await page.getByRole("button",{name:"Valider et créer mon compte"}).click();}
   if(enterprise){await page.waitForURL("**/member");}
   else{
    await page.getByRole("heading",{name:"Bienvenue sur Fortia Hub !"}).waitFor();
    await page.getByRole("radio",{name:/Devenir vendeur/}).check();
    await page.getByRole("radio",{name:/Vérifier maintenant/}).check();
    await page.getByRole("button",{name:"Continuer"}).click();
    await page.getByRole("radio",{name:"WhatsApp"}).check();
    await page.getByRole("button",{name:"Commencer ma vérification"}).click();
    await page.waitForURL("**/member?verify=1");
    assert.deepEqual(answers.at(-1),{intent:"seller",source:"whatsapp"});
   }
   assert.equal(registrations.length,1);assert.equal(registrations[0].accountType,enterprise?"enterprise":"buyer");assert.equal(registrations[0].phone,"+22890123456");assert.equal(registrations[0].acceptedLegal,true);assert.equal(registrations[0].legalVersion,"internal-test-v1");if(otp)assert.ok(registrations[0].verificationToken);
   console.log("PASS registration entry",width,dark?"dark":"light",enterprise?"enterprise":"personal",otp?"OTP":"direct");
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});