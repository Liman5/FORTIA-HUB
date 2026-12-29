const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {build}=require("esbuild"),{chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE||"playwright-core");
const root=path.resolve(__dirname,"..");
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {Navbar} from "./components/Navbar";
import {BottomNavbar} from "./components/BottomNavbar";
import {HomePage} from "./components/pages/HomePage";
import {MemberOverview} from "./components/member/MemberOverview";
import {LibraryPage} from "./components/pages/LibraryPage";
import {PullToRefresh} from "./components/layout/PullToRefresh";
const member={id:"member",name:"Ibrahim Test",email:"fixture@example.invalid",accountType:"buyer",enrolledCourseIds:["course-1"],purchasedProductIds:["product-1"],earnedCertificates:[],kycStatus:"non_demande"};
function App(){return <div className="fortia-app-shell min-h-screen"><Navbar activeTab="home" setActiveTab={()=>{}} isAdmin={false} setIsAdmin={()=>{}} searchQuery="" setSearchQuery={()=>{}} isUserLoggedIn userName="Ibrahim Test" notifications={[]} hideSearch={location.pathname!=="/"}/><PullToRefresh pathname={location.pathname} enabled>{location.pathname==="/member"?<MemberOverview user={member} kycStatus="non_demande" orders={[]} products={[]} stores={[]} providerEligible={false} freelanceEligible={false} isAdmin={false} openKyc={()=>{}} openVendor={()=>{}} openInstructor={()=>{}}/>:location.pathname==="/library"?<LibraryPage/>:<HomePage/>}</PullToRefresh><BottomNavbar isUserLoggedIn cartCount={2}/></div>}
createRoot(document.getElementById("root")).render(<App/>);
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
"@/lib/services/messagingClient":'export async function fetchUnreadSummary(){return {total:3}}',
"@/lib/services/receiptsClient":'export async function fetchReceipts(){return {success:true,receipts:[]}};export async function downloadOrderReceipt(){}',
"@/components/ui/FavoriteButton":'export function FavoriteButton({resourceId,className}){return <button aria-label={"Favori "+resourceId} className={className} style={{position:"absolute",right:6,top:6,borderRadius:"50%",background:"white",color:"#173b60"}}>♡</button>}',
"@/components/ui/CurrencySelector":'export function CurrencySelector(){return <div>Devise d’affichage</div>}',
"@/components/messaging/ContactInstructorButton":'export function ContactInstructorButton(){return null}',
"@/components/ui/QrCodeImage":'export function QrCodeImage(){return null}',
"@/components/learning/LibraryTools":'export function LibraryTools({mode,change}){return <div>{["En cours","Archives","Hors connexion"].map(x=><button key={x} onClick={()=>change(x)}>{x}</button>)}</div>} export function CourseActions(){return <button>Actions</button>}'
};
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"mock",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text,moduleCss=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const css=await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")});
 const nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
 const layout=fs.readFileSync(path.join(root,"app/layout.tsx"),"utf8");
 const boot=layout.match(/__html:'([^']+FortiaAndroid[^']+)'/)[1];
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 try{
 for(const width of [320,390,768])for(const dark of [false,true]){
  for(const native of [false,true]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,userAgent:"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36"+(native?" FortiaAndroid/1":""),reducedMotion:"reduce"});
    const page=await context.newPage(),errors=[];page.on("pageerror",e=>{errors.push(String(e));console.error("PAGE",e.stack)});
    await page.route("https://fixture.invalid/**",async route=>{
      const url=new URL(route.request().url()),p=url.pathname;
      if(["/","/member","/library"].includes(p))return route.fulfill({contentType:"text/html",body:`<!doctype html><html class="${dark?"dark":"light"}"><head><meta name=viewport content="width=device-width,initial-scale=1"><script>${boot}</script><style>${css.css}${nativeCss}${moduleCss}</style></head><body><div id=root></div><script src=/fixture.js></script></body></html>`});
      if(p==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:js});
      if(p==="/api/academy/library")return route.fulfill({contentType:"application/json",body:'{"owner":"member","states":{}}'});
      if(p==="/cover.svg")return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="340"><rect width="100%" height="100%" fill="#345b8b"/></svg>'});
      if(p==="/fortia-banners/fortia-accueil-personnes.webp")return route.fulfill({contentType:"image/webp",body:fs.readFileSync(path.join(root,"public/fortia-banners/fortia-accueil-personnes.webp"))});
      if(p==="/pwa-96x96.png"||p.includes("/fortia-banners/")||p.includes("/atelier/"))return route.fulfill({status:200,contentType:"image/png",body:fs.readFileSync(path.join(root,"public/pwa-96x96.png"))});
      return route.abort();
    });
    const over=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
    await page.goto("https://fixture.invalid/");await page.getByRole("heading",{name:"Développez vos compétences"}).waitFor({timeout:12000});
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.android),native?"true":undefined);
    const headerStyle=await page.locator("#app-header").evaluate(e=>getComputedStyle(e).backgroundColor);
    assert.equal(headerStyle,native?(dark?"rgb(18, 38, 62)":"rgb(255, 255, 255)"):"rgb(8, 35, 68)");
    assert.equal(await page.getByText("Apprendre. Bâtir. Réussir.",{exact:true}).isVisible(),!native&&width>345);
    const nav=page.getByRole("navigation",{name:"Navigation principale"});
    assert.equal(await nav.getByRole("link").count(),5);
    const active=nav.getByRole("link",{name:"Accueil"});assert.equal(await active.getAttribute("aria-current"),"page");
    assert.equal(await active.evaluate(e=>getComputedStyle(e.firstElementChild).borderRadius),native?"20px":"0px");
    const actions=page.getByRole("navigation",{name:"Explorer Fortia Hub"});assert.equal(await actions.getByRole("link").count(),4);
    assert.ok(await over());
    const card=page.locator("[data-fortia-content-card]").first();await card.waitFor();
    assert.equal(await card.evaluate(e=>getComputedStyle(e).borderTopWidth),native?"0px":"1px");
    assert.equal(await card.evaluate(e=>getComputedStyle(e.firstElementChild).aspectRatio),native?"4 / 3":"16 / 9");
    const links=await page.locator("#app-header button:visible, #app-header a:visible").evaluateAll(els=>els.map(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})));
    for(const link of links)assert.ok(link.left>=-1&&link.right<=width+1,JSON.stringify({width,native,link}));
    if(native&&width===390&&!dark&&process.env.FORTIA_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.FORTIA_SCREENSHOT_DIR,"fortia-native-home.png")});
    await nav.getByRole("link",{name:"Compte"}).click();await page.getByRole("heading",{name:"Mon compte"}).waitFor();
    assert.ok(await over());assert.ok(await page.getByRole("link",{name:/Conditions d.utilisation/}).isVisible());assert.ok(await page.getByRole("link",{name:"Politique de confidentialité"}).isVisible());
    assert.ok(await page.getByRole("button",{name:"Devenir vendeur",exact:false}).isVisible());
    const profileHeader=page.getByRole("heading",{name:"Mon compte"}).locator("..");assert.equal(await profileHeader.locator("p").isVisible(),!native);
    if(native&&width===390&&!dark&&process.env.FORTIA_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.FORTIA_SCREENSHOT_DIR,"fortia-native-profile.png")});
    await nav.getByRole("link",{name:"Bibliothèque"}).click();await page.getByRole("heading",{name:"Ma bibliothèque"}).waitFor();
    assert.ok(await over());assert.equal(await page.getByRole("tab").count(),4);assert.ok(await page.getByRole("link",{name:"Supports téléchargés hors connexion"}).isVisible());
    const products=page.getByRole("tab",{name:/Produits numériques/});await products.click();assert.equal(await products.getAttribute("aria-selected"),"true");
    await page.getByRole("tab",{name:/Formations/}).click();assert.ok(await page.getByRole("heading",{name:"Mes formations"}).isVisible());
    assert.deepEqual(errors,[]);
    console.log("PASS",width,dark?"dark":"light",native?"APK":"Android web/PWA","same links and actions, distinct presentation, no overflow");
    await context.close();
  }
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
