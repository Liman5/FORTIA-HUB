const assert=require("node:assert/strict");
const path=require("node:path");
const http=require("node:http");
const esbuild=require("esbuild");
const root=path.resolve(__dirname,"..");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const source=`
import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import WalletActions from "./components/professional/WalletActions";
import s from "./components/professional/Professional.module.css";
const live=new URLSearchParams(location.search).get("live")==="1";
const base={kyc:true,withdrawalsEnabled:live,stores:[{id:"11111111-1111-4111-8111-111111111111",name:"Boutique test",status:"active",available:live?5000:0,reconciliationRequired:false,historicalExcluded:0,destination:live?{provider:"Flooz",lastFour:"0000",revision:"2026-12-28T16:00:00.000Z"}:null}]};
function App(){const [data,set]=useState(base);useEffect(()=>{const refresh=()=>fetch("/fixture").then(r=>r.json()).then(v=>set({...base,stores:[{...base.stores[0],destination:v}]}));window.addEventListener("fortia:wallet",refresh);return()=>window.removeEventListener("fortia:wallet",refresh)},[]);return <main className={s.scope}><header className={s.bank}><WalletActions data={data} courseOnly={false}/></header></main>}
createRoot(document.getElementById("root")!).render(<App/>);
`;
(async()=>{
const bundle=await esbuild.build({stdin:{contents:source,resolveDir:root,loader:"tsx",sourcefile:"wallet-fixture.tsx"},absWorkingDir:root,bundle:true,write:false,outfile:"wallet-fixture.js",loader:{".module.css":"local-css"},jsx:"automatic"});
const files=Object.fromEntries(bundle.outputFiles.map(f=>[path.basename(f.path),f.text]));
let configured=null,requests=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/api/platform/write"){
  let raw="";for await(const b of req)raw+=b;const body=JSON.parse(raw);requests.push(body);
  if(body.action==="configure-wallet-destination")configured={provider:body.data.provider,lastFour:body.data.accountNumber.slice(-4),revision:"2026-12-28T16:00:00.000Z"};
  res.writeHead(200,{"Content-Type":"application/json"});return res.end(JSON.stringify({success:true,id:"mock"}));
 }
 if(url.pathname==="/fixture"){res.writeHead(200,{"Content-Type":"application/json"});return res.end(JSON.stringify(configured));}
 if(url.pathname==="/wallet-fixture.js"||url.pathname==="/wallet-fixture.css"){res.writeHead(200,{"Content-Type":url.pathname.endsWith(".js")?"application/javascript":"text/css"});return res.end(files[url.pathname.slice(1)]);}
 res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
 res.end('<!doctype html><html '+(url.searchParams.has("dark")?'class="dark"':"")+'><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/wallet-fixture.css"><style>*{box-sizing:border-box}body{font:14px Arial;margin:0}button,select,input{font:inherit}button{cursor:pointer}h1,h2,p{margin:0}</style></head><body><div id="root"></div><script src="/wallet-fixture.js"></script></body></html>');
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const base="http://127.0.0.1:"+server.address().port;
let browser;
try{
 browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 for(const [width,dark] of [[320,false],[390,true],[1280,false]]){
  const page=await browser.newPage({viewport:{width,height:820}});
  await page.goto(base+(dark?"?dark":""));await page.getByRole("button",{name:"Retirer",exact:true}).click();
  assert.equal(await page.getByRole("dialog").isVisible(),true);
  assert.match(await page.getByRole("dialog").innerText(),/désactivés/);
  assert.equal(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await page.getByRole("button",{name:"Fermer",exact:true}).click();
  await page.getByRole("button",{name:"Conditions de retrait"}).click();
  assert.equal(await page.getByRole("heading",{name:"Conditions de retrait"}).isVisible(),true);
  await page.keyboard.press("Escape");assert.equal(await page.getByRole("dialog").count(),0);
  assert.equal(await page.getByRole("button",{name:"Historique",exact:true}).count(),0);
  await page.getByRole("button",{name:"Mobile Money",exact:true}).click();
  await page.getByLabel("Opérateur").selectOption("Flooz");
  await page.getByLabel("Nom du titulaire").fill("Synthetic fixture");
  await page.getByLabel("Numéro Mobile Money").fill("+228 90 00 00 00");
  await page.getByRole("button",{name:"Enregistrer le Mobile Money"}).click();
  await page.getByText("•••• 0000",{exact:false}).waitFor();
  assert.equal(requests.at(-1).data.accountNumber,"+22890000000");
  await page.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:820}});
 await page.goto(base+"?live=1");await page.getByRole("button",{name:"Retirer",exact:true}).click();
 const submit=page.getByRole("button",{name:"Envoyer le code par e-mail"});assert.equal(await submit.isEnabled(),true);
 await page.getByLabel("Montant à retirer (USD)").fill("51");assert.equal(await submit.isDisabled(),true);
 await page.getByLabel("Montant à retirer (USD)").fill("20");await submit.click();
 await page.getByLabel("Code de confirmation par e-mail").fill("123456");
 await page.getByRole("button",{name:"Confirmer le retrait"}).click();
 await page.getByText("Demande de retrait enregistrée.",{exact:false}).waitFor();
 assert.equal(await submit.isDisabled(),true);
 assert.deepEqual(requests.filter(r=>r.action==="submit-payout"),[{action:"submit-payout",data:{storeId:"11111111-1111-4111-8111-111111111111",amountUsd:20,payoutRevision:"2026-12-28T16:00:00.000Z",phase:"request-code"}},{action:"submit-payout",data:{storeId:"11111111-1111-4111-8111-111111111111",amountUsd:20,payoutRevision:"2026-12-28T16:00:00.000Z",phase:"confirm",challengeId:"mock",otpCode:"123456"}}]);
 console.log("PASS: 3 viewports, sandbox disabled, mobile money persisted/masked, one mocked withdrawal and over-balance refusal");
 await page.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
