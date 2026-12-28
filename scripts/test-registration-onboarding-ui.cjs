// Headless browser fixture for the actual standalone onboarding component. All requests mocked.
const assert=require("node:assert/strict");
const path=require("node:path");
const {build}=require("esbuild");
const root=path.resolve(__dirname,"..");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const source=`
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import RegistrationOnboarding from "./components/auth/RegistrationOnboarding";
function App(){const [finish,setFinish]=useState(null);return finish===null?<RegistrationOnboarding onFinish={setFinish}/>:<h1>{finish?"Vérification choisie":"Espace membre"}</h1>};
createRoot(document.getElementById("root")!).render(<App/>);
`;
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture-link",setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:"next/link",namespace:"mock"}));b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:"export default function Link({children,href,...props}){return <a href={href} {...props}>{children}</a>}",resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,headless:true,args:["--no-sandbox"]});
 try{
  for(const width of [320,390,1280])for(const dark of [false,true]){
   let requests=[];
   const page=await browser.newPage({viewport:{width,height:844},reducedMotion:dark?"reduce":"no-preference"});
   await page.route("https://fixture.invalid/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/api/auth/onboarding"){
     requests.push({body:route.request().postDataJSON(),header:route.request().headers()["x-fortia-onboarding"]});
     // Simulate an unavailable endpoint; no onboarding path may block.
     return route.fulfill({status:503,body:"{}"});
    }
    if(url.pathname==="/fixture"){return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="fr" class="${dark?"dark":""}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button{font:inherit}a{color:inherit;text-decoration:none}h1,h2,p{margin:0}${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`});}
    return route.fulfill({status:404,body:""});
   });
   async function home(){await page.goto("https://fixture.invalid/fixture");await page.getByRole("heading",{name:"Bienvenue sur Fortia Hub !"}).waitFor();}
   async function noOverflow(){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
   async function choose(name){await page.getByRole("radio",{name}).check();}
   await home();await noOverflow();assert.equal(await page.getByRole("button",{name:"Continuer"}).isDisabled(),true);
   await page.getByRole("button",{name:"Passer",exact:true}).click();await page.getByRole("heading",{name:"Espace membre"}).waitFor();assert.equal(requests.length,0);
   await home();await choose(/Devenir vendeur/);await choose(/Vérifier maintenant/);
   await page.getByRole("button",{name:"Continuer"}).click();await page.getByRole("heading",{name:"Un dernier petit détail"}).waitFor();await noOverflow();
   await choose("TikTok");
   await page.getByRole("button",{name:"Commencer ma vérification"}).click();
   await page.getByRole("heading",{name:"Vérification choisie"}).waitFor();
   await page.waitForFunction(()=>true);await new Promise(r=>setTimeout(r,80));assert.deepEqual(requests.at(-1),{body:{intent:"seller",source:"tiktok"},header:"1"});
   await home();await choose(/Devenir vendeur/);await page.getByRole("button",{name:"Continuer"}).click();
   await page.getByRole("button",{name:"Ignorer cette question"}).click();await page.getByRole("heading",{name:"Espace membre"}).waitFor();
   await new Promise(r=>setTimeout(r,80));assert.deepEqual(requests.at(-1).body,{intent:"seller"});
   await home();await choose(/Être client/);await page.getByRole("button",{name:"Continuer"}).click();
   await choose("WhatsApp");await page.getByRole("button",{name:"Retour"}).click();await page.getByRole("button",{name:"Continuer"}).click();
   assert.equal(await page.getByRole("radio",{name:"WhatsApp"}).isChecked(),true);
   await page.getByRole("button",{name:"Accéder à mon espace",exact:true}).click();await page.getByRole("heading",{name:"Espace membre"}).waitFor();
   await new Promise(r=>setTimeout(r,80));assert.deepEqual(requests.at(-1).body,{intent:"client",source:"whatsapp"});
   console.log("PASS",width,dark?"dark/reduced motion":"light",": skip, seller verification now/later, return and source, unavailable API, no horizontal overflow");
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
