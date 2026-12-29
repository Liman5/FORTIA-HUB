const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root = path.resolve(__dirname, "..");
const native = fs.readFileSync(path.join(root, "mobile/android/app/src/main/res/raw/fortia_appearance.js"), "utf8");
const activity = fs.readFileSync(path.join(root, "mobile/android/app/src/main/java/com/fortiahub/app/MainActivity.java"), "utf8");
// Execute exactly the Java fallback JS, not a test copy.
const readDeclaration = activity.match(/private static final String READ_WEB_THEME\s*=([\s\S]*?\)\(\)";)/);
assert.ok(readDeclaration);
const read = [...readDeclaration[1].matchAll(/"(?:\\.|[^"\\])*"/g)].map(m => JSON.parse(m[0])).join("");
assert.ok(read.includes("fortiaTheme"));
const source = `import React from "react";
import {createRoot} from "react-dom/client";
import {ThemeProvider,useTheme} from "./lib/store/ThemeProvider";
function App(){const t=useTheme();return <><button onClick={t.toggleTheme}>Changer le thème</button><button onClick={()=>t.setStatusBarColor("#ff0000")}>Couleur de page</button></>}
createRoot(document.getElementById("root")!).render(<ThemeProvider><App/></ThemeProvider>);`;
(async()=>{
  const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false});
  const js=bundle.outputFiles[0].text;
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
  try{
   for(const saved of ["true","false"]) for(const bridge of [true,false]){
    const page=await browser.newPage({viewport:{width:390,height:844},userAgent:"Mozilla/5.0 Android FortiaAndroid/1"});
    const errs=[];page.on("pageerror",e=>errs.push(String(e)));
    await page.route("**/*",async route=>{
      const url=new URL(route.request().url());
      if(url.pathname==="/fixture.js")return route.fulfill({contentType:"text/javascript",body:js});
      if(url.pathname==="/native.js")return route.fulfill({contentType:"text/javascript",body:native});
      if(url.pathname==="/online"||url.pathname==="/offline-library.html")return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="dark" data-android="true"><meta name="viewport" content="width=device-width"><script>if(localStorage.getItem("fortia_theme_dark")===null)localStorage.setItem("fortia_theme_dark","'+saved+'");window.nativeMessages=[];'+(bridge?'window.FortiaAppearanceBridge={postMessage:mode=>window.nativeMessages.push(mode)};':'')+'</script><script src="/native.js"></script><body><div id="root"></div>'+(url.pathname==="/online"?'<script src="/fixture.js"></script>':'')+'</body></html>'});
      return route.abort();
    });
    await page.goto("http://fixture.invalid/online");
    let current=saved==="true"?"dark":"light";
    await page.waitForFunction(mode=>document.documentElement.dataset.fortiaTheme===mode,current);
    if(bridge) await page.waitForFunction(mode=>window.nativeMessages.at(-1)===mode,current);
    assert.equal(await page.evaluate(src=>eval(src),read),String(current==="dark"));
    for(let i=0;i<3;i++){
      await page.getByRole("button",{name:"Changer le thème"}).click();
      current=current==="dark"?"light":"dark";
      await page.waitForFunction(mode=>document.documentElement.dataset.fortiaTheme===mode,current);
      if(bridge) await page.waitForFunction(mode=>window.nativeMessages.at(-1)===mode,current);
      assert.equal(await page.evaluate(src=>eval(src),read),String(current==="dark"));
    }
    await page.getByRole("button",{name:"Couleur de page"}).click();
    assert.equal(await page.evaluate(src=>eval(src),read),String(current==="dark"));
    if(bridge) assert.equal(await page.evaluate(()=>window.nativeMessages.at(-1)),current);
    await page.evaluate(()=>window.dispatchEvent(new Event("fortia:native-foreground")));
    if(bridge) await page.waitForFunction(mode=>window.nativeMessages.at(-1)===mode,current);
    await page.reload();
    await page.waitForFunction(mode=>document.documentElement.dataset.fortiaTheme===mode,current);
    assert.equal(await page.evaluate(src=>eval(src),read),String(current==="dark"));
    if(bridge) await page.waitForFunction(mode=>window.nativeMessages.at(-1)===mode,current);
    // Packaged local-library equivalent: same origin + stored preference, no React/Capacitor.
    await page.goto("http://fixture.invalid/offline-library.html");
    assert.equal(await page.evaluate(src=>eval(src),read),String(current==="dark"));
    if(bridge) await page.waitForFunction(mode=>window.nativeMessages.at(-1)===mode,current);
    assert.deepEqual(errs,[]);
    console.log("PASS",saved,bridge?"native observer without Capacitor":"native fallback without any bridge","toggle/reopen/offline/foreground/page override");
    await page.close();
   }
   const web=await browser.newPage({userAgent:"Mozilla/5.0"});
   await web.route("**/*",async route=>route.request().url().endsWith("/fixture.js")?route.fulfill({contentType:"text/javascript",body:js}):route.fulfill({contentType:"text/html",body:'<!doctype html><html><div id="root"></div><script src="/fixture.js"></script></html>'}));
   await web.goto("http://fixture.invalid/web");
   await web.getByRole("button",{name:"Changer le thème"}).click();
   await web.waitForFunction(()=>document.documentElement.classList.contains("light"));
   assert.equal(await web.evaluate(()=>document.documentElement.dataset.fortiaTheme),undefined);
   console.log("PASS browser/PWA no native marker");
   await web.close();
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
