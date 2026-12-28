const assert=require("node:assert/strict"),path=require("node:path"),http=require("node:http"),esbuild=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
(async()=>{
  const bundle=await esbuild.build({stdin:{contents:`
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {RegistrationPhone} from "./components/auth/RegistrationPhone";
function App(){const [phone,setPhone]=useState("");const [submitted,done]=useState(false);return <form onSubmit={e=>{e.preventDefault();done(true)}}><RegistrationPhone phone={phone} onChange={setPhone}/><button>Créer mon compte</button><output data-testid="phone">{phone}</output><output data-testid="submitted">{String(submitted)}</output></form>}
createRoot(document.getElementById("root")!).render(<App/>);
`,sourcefile:"registration-phone-fixture.tsx",loader:"tsx",resolveDir:root},absWorkingDir:root,bundle:true,jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"}});
  const files=Object.fromEntries(bundle.outputFiles.map(f=>[path.basename(f.path),f.text]));
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,"http://127.0.0.1");
    if(files[url.pathname.slice(1)]){res.writeHead(200,{"Content-Type":url.pathname.endsWith(".js")?"application/javascript":"text/css"});res.end(files[url.pathname.slice(1)]);return}
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end('<!doctype html><html '+(url.searchParams.has("dark")?'class="dark"':"")+'><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:12px;font:16px Arial;--ink:#132847;--paper:#fff;--soft:#f4f7fb;--line:#bdcbdc;--error:#922b27;--focus:#11598b;--muted:#4a5d73;--ok:#18573b}html.dark body{background:#142337;--ink:#f2f6fc;--paper:#142337;--soft:#1b2e45;--line:#5a708b;--error:#ffbcb2;--focus:#a2d1ff;--muted:#bac8db;--ok:#a2e3b6;color:white;color-scheme:dark}form{max-width:550px;display:grid;gap:10px;margin:auto}input,button,select{font:inherit}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>')
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));const base="http://127.0.0.1:"+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
    for(const width of [320,390,1280])for(const dark of [false,true]){
      const page=await browser.newPage({viewport:{width,height:800}});
      await page.route("**/*",route=>{if(route.request().url().startsWith(base))return route.continue();return route.abort()});
      await page.goto(base+(dark?"?dark":""));
      const select=page.getByLabel("Pays et indicatif téléphonique"),input=page.getByRole("textbox",{name:"Téléphone"});
      assert.equal(await select.inputValue(),"TG");
      assert.ok(await select.locator("option").count()>200);
      await page.getByRole("button",{name:"Créer mon compte"}).click();
      assert.equal(await page.getByTestId("submitted").innerText(),"false");
      await input.fill("1234");
      assert.equal(await input.getAttribute("aria-invalid"),"true");
      await page.getByRole("button",{name:"Créer mon compte"}).click();
      assert.equal(await page.getByTestId("submitted").innerText(),"false");
      await input.fill("90 12 34 56");
      assert.equal(await page.getByTestId("phone").innerText(),"+22890123456");
      assert.equal(await input.getAttribute("aria-invalid"),"false");
      await input.fill("+33 6 12 34 56 78");
      assert.equal(await select.inputValue(),"FR");
      assert.equal(await page.getByTestId("phone").innerText(),"+33612345678");
      assert.match(await page.locator("p[role=status]").innerText(),/Format valide/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await page.getByRole("button",{name:"Créer mon compte"}).click();
      assert.equal(await page.getByTestId("submitted").innerText(),"true");
      await page.close();
    }
    console.log("PASS: phone registration, 6 responsive light/dark configurations; validation, international paste, required gate");
  }finally{await browser?.close();await new Promise(r=>server.close(r))}
})().catch(e=>{console.error(e);process.exitCode=1});
