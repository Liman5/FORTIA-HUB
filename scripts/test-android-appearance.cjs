const assert = require("node:assert/strict");
const path = require("node:path"), fs = require("node:fs");
const root = path.resolve(__dirname, "..");
const {build} = require("esbuild");
const {chromium} = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const mocks = {
 "next/link": 'export default function Link({href,children,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
 "next/navigation": 'export function usePathname(){return "/library"}',
 "@/lib/pwa/pwaStore": 'export function usePwaInstall(){return {isInstalled:true,isIOS:false}}; export async function promptInstall(){return false}; export async function getInstallDiagnostics(){return {}}',
 "@/lib/services/appVersion": 'export async function checkForUpdate(){return false}; export async function applyUpdate(){}',
 "@/lib/services/messagingClient": 'export async function fetchUnreadSummary(){return {total:101}}'
};
const source = `import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {Sidebar} from "./components/layout/Sidebar";
import {BottomNavbar} from "./components/BottomNavbar";
import {ThemeProvider,useTheme} from "./lib/store/ThemeProvider";
import styles from "./components/layout/FortiaNavigation.module.css";
function App(){
const [open,setOpen]=useState(false);const {toggleTheme,setStatusBarColor}=useTheme();
return <main className={styles.shellSpaced}><button onClick={()=>setOpen(true)}>Menu test</button><button onClick={toggleTheme}>Changer thème</button><button onClick={()=>setStatusBarColor("#FF0000")}>Couleur page</button><div style={{height:950}}></div><div id="last">Fin</div><Sidebar isOpen={open} onClose={()=>setOpen(false)} isUserLoggedIn={true}/><BottomNavbar isUserLoggedIn={true} cartCount={12}/></main>}
createRoot(document.getElementById("root")!).render(<ThemeProvider><App/></ThemeProvider>);`;
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const css=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8")+bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try {
 for(const native of [true,false])for(const width of [320,390,430])for(const dark of [false,true]){
 const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce",userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1":"Mozilla/5.0 Android"});
 const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==="/library")return route.fulfill({contentType:"text/html",body:'<!doctype html><html '+(native?'data-android="true"':'')+'><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px Arial}button,input{font:inherit}button{border:0;background:none;cursor:pointer}h1,h2,h3,p{margin:0}a{text-decoration:none;color:inherit}.sr-only{position:absolute;width:1px;height:1px;clip:rect(0,0,0,0);overflow:hidden}'+css+'</style><script>if(localStorage.getItem("fortia_theme_dark")===null)localStorage.setItem("fortia_theme_dark","'+dark+'");window.themeCalls=[];window.Capacitor={Plugins:{FortiaStatusTheme:{setTheme:async x=>window.themeCalls.push(x.dark)}}};</script><div id=root></div><script src="/fixture.js"></script>'});
  if(url.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
  return route.abort();
 });
 await page.goto("http://fixture.invalid/library");
 await page.getByRole("button",{name:"Menu test"}).waitFor();
 await page.waitForFunction(d=>document.documentElement.classList.contains(d?"dark":"light"),dark);
 const nav=page.getByRole("navigation",{name:"Navigation principale"});
 const geometry=await nav.evaluate(el=>{
  const r=el.getBoundingClientRect(), items=[...el.querySelectorAll("a")];
  return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,radius:parseFloat(getComputedStyle(el).borderRadius),items:items.map(a=>{const ar=a.getBoundingClientRect(), l=a.lastElementChild.getBoundingClientRect();return {w:ar.width,h:ar.height,labelFits:l.left>=ar.left-.5&&l.right<=ar.right+.5};}),active:el.querySelector('[aria-current="page"]')?.textContent};
 });
 assert.equal(geometry.items.length,5); assert.ok(geometry.active.includes("Biblioth"));
 if(native) {
  assert.ok(geometry.left>=5 && geometry.right<=width-5 && geometry.bottom<=836 && geometry.radius>20);
  assert.ok(geometry.items.every(x=>x.w>=44&&x.h>=44&&x.labelFits),JSON.stringify(geometry));
  const expectedTheme=dark;await page.waitForFunction(v=>window.themeCalls.at(-1)===v,expectedTheme);
  await page.getByRole("button",{name:"Couleur page"}).click();
  assert.equal(await page.evaluate(()=>window.themeCalls.at(-1)),dark);
 } else { assert.equal(geometry.left,0); assert.equal(geometry.right,width); assert.equal(geometry.bottom,844); }
 await page.getByRole("button",{name:"Changer thème"}).click();
 await page.waitForFunction(d=>document.documentElement.classList.contains(d?"dark":"light"),!dark);
 if(native)await page.waitForFunction(d=>window.themeCalls.at(-1)===d,!dark);
 else assert.deepEqual(await page.evaluate(()=>window.themeCalls),[]);
 await page.getByRole("button",{name:"Menu test"}).click(); const drawer=page.getByRole("dialog");
 await drawer.waitFor();
 const drawerGeometry=await drawer.evaluate(el=>{const r=el.getBoundingClientRect();return {width:r.width,right:r.right,rows:[...el.querySelectorAll("nav a")].map(a=>({h:a.getBoundingClientRect().height,overflow:a.scrollWidth>a.clientWidth+1})),overflow:el.scrollWidth>el.clientWidth+1};});
 assert.equal(drawerGeometry.right,width);
 assert.ok(!drawerGeometry.overflow && drawerGeometry.rows.every(r=>!r.overflow&&r.h>=44));
 assert.ok(native?drawerGeometry.width<=width*.80+.5:drawerGeometry.width>=width*.89);
 await page.mouse.click(2,400);await drawer.waitFor({state:"hidden"});
 await page.getByRole("button",{name:"Menu test"}).click();await drawer.waitFor();await page.keyboard.press("Escape");await drawer.waitFor({state:"hidden"});
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); const last=await page.locator("#last").boundingBox(); assert.ok(last.y+last.height<geometry.top);
 assert.deepEqual(errors,[]);
 console.log("PASS",native?"APK":"web",width,dark?"dark":"light","drawer, 5 tabs, badges, backdrop, scroll space, themes");
 await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
