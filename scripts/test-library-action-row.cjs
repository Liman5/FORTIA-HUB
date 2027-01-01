const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {LibraryPage} from "./components/pages/LibraryPage";
createRoot(document.getElementById("root")).render(<LibraryPage/>);
`;
const fixtureData=`
const course={id:"course-1",slug:"formation-test",title:"Maîtrise en développement web",categoryLabel:"Développement web",category:"developpement-web",description:"Construire un site",isPublished:true,price:15,rating:4.5,reviewsCount:3,studentsCount:4,level:"Débutant",durationHours:8,image:"/cover.svg",instructorName:"Formateur Test"};
const product={id:"product-1",slug:"guide-test",title:"Guide numérique",type:"ebook",typeLabel:"Ebook",price:5,originalPrice:10,rating:4.6,reviewsCount:2,salesCount:3,isPublished:true,isApproved:true,image:"/cover.svg",fileFormat:"PDF",storeName:"Boutique Test"};
const courses=[course],marketplaceProducts=[product],empty=[];
const member={id:"member",name:"Ibrahim Test",email:"fixture@example.invalid",accountType:"buyer",enrolledCourseIds:["course-1"],purchasedProductIds:["product-1"],earnedCertificates:[],kycStatus:"non_demande"};
export function useMarketplace(){return {marketplaceProducts,freelances:empty,stores:empty}}
export function useCatalog(){return {courses,courseCategories:empty,trainingCenters:empty,ensureCoursesByIds:async()=>{}}}
export function useAuth(){return {isUserLoggedIn:true,sessionChecking:false,userProfile:member,myOrders:empty}}
`;
const mocks={
"next/image":'export default function Image({fill,priority,unoptimized,sizes,src,alt,...rest}){return <img src={typeof src==="string"?src:src?.src} alt={alt||""} {...rest}/>}',
"next/link":'export default function Link({href,children,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
"next/navigation":'export function usePathname(){return location.pathname} export function useRouter(){return {push(v){location.assign(v)},back(){history.back()}}}',
"@/lib/store/ThemeProvider":'export function useTheme(){return {isDarkMode:document.documentElement.classList.contains("dark"),toggleTheme(){}}}',
"@/lib/store/AppStore":'const data={platformLoaded:true,siteContent:{},siteBanners:[]};export function useAppStore(){return data}',
"@/lib/store/domains/contexts":fixtureData,
"@/lib/store/useDisplayCurrency":'export function useDisplayCurrency(){return {currency:"XOF"}};export function useDisplayMoneyConfig(){return {currency:"XOF",usdToXof:600,displayCurrency:"XOF"}}',
"@/lib/store/favoritesStore":'export function useFavorites(){return {count:2}}',
"./FloatingAiAssistant":'import styles from "./components/layout/FortiaNavigation.module.css";export function FloatingAiAssistant(){return <button className={styles.utility} aria-label="Assistant"><svg width="18" height="18"/></button>}',
"./campaign/Runtime":'export function HeaderSeason(){return null}',
"@/lib/services/messagingClient":'export async function fetchUnreadSummary(){return {total:3}};export async function openCourseConversation(){return {success:true,conversationId:"example"}};export const openDirectConversation=openCourseConversation,openProductConversation=openCourseConversation',
"@/lib/services/receiptsClient":'export async function fetchReceipts(){return {success:true,receipts:[]}};export async function downloadOrderReceipt(){}',
"@/components/ui/FavoriteButton":'export function FavoriteButton({resourceId,className}){return <button aria-label={"Favori "+resourceId} className={className} style={{position:"absolute",right:6,top:6,borderRadius:"50%",background:"white",color:"#173b60"}}>♡</button>}',
"@/components/ui/CurrencySelector":'export function CurrencySelector(){return <div>Devise d’affichage</div>}',
"@/components/ui/QrCodeImage":'export function QrCodeImage(){return null}',
"@/components/learning/LibraryTools":'export function LibraryTools({mode,change}){return <div>{["En cours","Archives","Hors connexion"].map(x=><button key={x} onClick={()=>change(x)}>{x}</button>)}</div>} export function CourseActions(){return <button>Actions</button>}'
};
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"mock",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,moduleCss=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const css=await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")});
 const nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try{
 for(const width of [320,390,430,768,1280])for(const dark of [false,true]){
  for(const native of [false,true]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:width<768,hasTouch:width<768,userAgent:"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36"+(native?" FortiaAndroid/1":""),reducedMotion:"reduce"});
    const page=await context.newPage(),errors=[];page.on("pageerror",e=>{errors.push(String(e));console.error("PAGE",e.stack)});
    await page.route("https://fixture.invalid/**",async route=>{
      const url=new URL(route.request().url()),p=url.pathname;
      if(["/","/member","/library"].includes(p))return route.fulfill({contentType:"text/html",body:`<!doctype html><html class="${dark?"dark":"light"}" ${native?'data-android="true"':""}><head><meta name=viewport content="width=device-width,initial-scale=1"><style>${css.css}${nativeCss}${moduleCss}</style></head><body><div id=root></div><script src=/fixture.js></script></body></html>`});
      if(p==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
      if(p==="/api/academy/library")return route.fulfill({contentType:"application/json",body:'{"owner":"member","states":{}}'});
      if(p==="/cover.svg")return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340"><rect width="100%" height="100%" fill="#345b8b"/></svg>'});
      if(p==="/fortia-banners/fortia-accueil-personnes.webp")return route.fulfill({contentType:"image/webp",body:fs.readFileSync(path.join(root,"public/fortia-banners/fortia-accueil-personnes.webp"))});
      if(p==="/pwa-96x96.png"||p.includes("/fortia-banners/")||p.includes("/atelier/"))return route.fulfill({status:200,contentType:"image/png",body:fs.readFileSync(path.join(root,"public/pwa-96x96.png"))});
      return route.abort();
    });
    const over=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
    await page.goto("https://fixture.invalid/library");
    const group=page.getByRole("group",{name:/Actions : Ma/});
    await group.waitFor();
    const buttons=[group.getByRole("link",{name:"Commencer"}),group.getByRole("button",{name:"Formateur"}),group.getByRole("link",{name:"Mon avis"})];
    const boxes=await Promise.all(buttons.map(button=>button.boundingBox()));
    assert.ok(boxes.every(Boolean));
    for (const box of boxes) {assert.ok(Math.abs(box.y-boxes[0].y)<=1);assert.ok(box.height>=44);assert.ok(box.x>=0&&box.x+box.width<=width+1);}
    for(let i=1;i<boxes.length;i++)assert.ok(boxes[i-1].x+boxes[i-1].width<=boxes[i].x);
    assert.ok(await over());
    assert.deepEqual(errors,[]);
    console.log("PASS",width,dark?"dark":"light",native?"APK":"web","aligned three course actions; no clipping");
    await context.close();
  }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
