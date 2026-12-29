const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root = path.resolve(__dirname, "..");
const native=process.env.FORTIA_NATIVE_UI==="1",nativeCss=fs.readFileSync(path.join(root,"app/android-appearance.css"),"utf8");
const source = `
import React from "react";
import {createRoot} from "react-dom/client";
import {CourseDetail} from "./components/pages/CourseDetail";
import {ProductDetail} from "./components/pages/ProductDetail";
const course = {id:"course-1",slug:"course-1",title:"Maîtrise en développement web",categoryLabel:"Développement web",description:"Développez votre maîtrise du web.",fullDescription:"Objectifs réels.",level:"Débutant",durationHours:8,lessonsCount:1,price:15,rating:4.5,reviewsCount:2,studentsCount:3,image:"/portrait.svg",badge:"",instructorName:"Formateur",instructorRole:"Développeur",instructorAvatar:"",outcomes:["Créer une page"],chapters:[{id:"1",title:"Module 1",lessons:[{id:"l1",title:"Introduction aux pages web",duration:"10 min",type:"video"}]}],contact:false,quizCount:1,certificate:true};
const product={id:"product-1",slug:"product-1",title:"Guide pratique de développement web",typeLabel:"Guide",description:"Guide de référence.",fullDescription:"Plus de détails.",price:15,originalPrice:20,rating:4.5,reviewsCount:2,salesCount:2,image:"/portrait.svg",bannerImage:"",images:["/landscape.svg"],fileFormat:"PDF",fileSize:"2 Mo",features:["Exemples"],storeName:"Boutique",storeLogo:"",createdAt:"",files:[]};
createRoot(document.getElementById("root")).render(location.pathname==="/product"?<ProductDetail product={product} canContactSeller={false}/>:<CourseDetail course={course} hasAccess={false} isLoggedIn={false}/>);
`;
const mocks={
 "next/navigation":'export function useRouter(){return {back(){},push(){}}}',
 "next/link":'export default function Link({children,href,...rest}){return <a href={href} {...rest}>{children}</a>}',
 "@/lib/store/domains/contexts":'export function useAuth(){return {isUserLoggedIn:false,userProfile:null}} export function useCommerce(){return {addToCart(){}}} export function useMarketplace(){return {marketplaceProducts:[]}}',
 "@/lib/store/AppStore":'export function useAppStore(){return {siteContent:{}}}',
 "@/lib/store/useDisplayCurrency":'export function useDisplayMoneyConfig(){return {currency:"XOF",usdToXof:600}}',
 "@/lib/data/currency":'export function formatPricePair(){return {primary:"9 000 FCFA",secondary:"15 USD"}} export function formatDisplayPrice(){return "12 000 FCFA"}',
 "@/lib/services/track":'export function trackProductEvent(){}',
 "@/lib/services/platformWrite":'export async function apiWritePlatform(){return {success:false}}',
 "@/lib/services/paymentsClient":'export async function requestSignedDownloadUrl(){return {ok:false}}',
 "@/components/ui/IbxLightbox":'export function IbxLightbox(){return null}',
 "@/components/ui/FavoriteButton":'export function FavoriteButton(){return null}',
 "@/components/messaging/ContactInstructorButton":'export function ContactInstructorButton(){return null}',
 "@/components/discovery/ContentCard":'export function ContentCard(){return null}',
 "@/components/reviews/ReviewsSection":'export function ReviewsSection(){return null}',
 "@/lib/data/explorer":'export function toProductItem(v){return v}',
};
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}));}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const moduleCss=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
 const globalCss=await require("postcss")([require("@tailwindcss/postcss")({base:root})]).process(fs.readFileSync(path.join(root,"app/globals.css"),"utf8"),{from:path.join(root,"app/globals.css")});
 const browser=await chromium.launch({channel:"chrome",executablePath:process.env.FORTIA_CHROME_EXECUTABLE||undefined,headless:true,args:["--no-sandbox"]});
 try{
  for(const width of [320,390,1280])for(const dark of [false,true]){
   const page=await browser.newPage({viewport:{width,height:844},reducedMotion:"reduce"});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   let media=0, previews=0, available=true;
   await page.route("https://fixture.invalid/**",async r=>{
    const url=new URL(r.request().url());
    if(["/course","/product"].includes(url.pathname))return r.fulfill({contentType:"text/html",body:`<!doctype html><html class="${dark?"dark":"light"}" ${native?'data-android="true"':""}><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${globalCss.css}${nativeCss}${moduleCss}</style></head><body><div id=root></div><script src="/fixture.js"></script></body></html>`});
    if(url.pathname==="/fixture.js")return r.fulfill({contentType:"text/javascript",body:js});
    if(url.pathname.endsWith(".svg"))return r.fulfill({contentType:"image/svg+xml",body:`<svg xmlns="http://www.w3.org/2000/svg" width="${url.pathname.includes("portrait")?300:600}" height="${url.pathname.includes("portrait")?500:300}"><rect width="100%" height="100%" fill="#a0b6c7"/></svg>`});
    if(url.pathname.includes("/api/academy/previews/")){previews++;return r.fulfill({status:available?200:404,contentType:"application/json",body:JSON.stringify(available?{url:"https://fixture.invalid/video.mp4"}:{error:"missing"})})}
    if(url.pathname==="/video.mp4"){media++;return r.fulfill({status:404,body:""})}
    return r.abort();
   });
   const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
   await page.goto("https://fixture.invalid/course");
   await page.getByRole("heading",{name:"Maîtrise en développement web"}).waitFor();
   await page.getByRole("heading",{name:"Démo vidéo"}).waitFor();
   assert.ok(await overflow());
   const banner=await page.locator("article header").evaluate(el=>({fg:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));
   assert.equal(banner.fg,native?(dark?"rgb(244, 247, 253)":"rgb(18, 42, 72)"):(dark?"rgb(241, 243, 246)":"rgb(34, 43, 56)"));
   assert.equal(banner.bg,native?(dark?"rgb(18, 38, 62)":"rgb(255, 255, 255)"):(dark?"rgb(42, 49, 60)":"rgb(240, 242, 245)"));
   const image=page.getByRole("img",{name:"Maîtrise en développement web"});
   await image.evaluate(img=>img.decode());
   const box=await image.boundingBox();assert.ok(Math.abs(box.width/box.height-.6)<.015);
   assert.equal(await page.locator("video").count(),0);
   await page.getByRole("button",{name:"Afficher la démo vidéo"}).click();
   await page.locator("video").waitFor();assert.equal(await page.locator("video").getAttribute("poster"),"/portrait.svg");assert.equal(await page.locator("video").getAttribute("autoplay"),null);
   assert.equal(media,0);assert.ok(previews>=2);assert.ok(await overflow());
   await page.getByRole("button",{name:"Masquer la démo"}).click();assert.equal(await page.locator("video").count(),0);
   await page.getByRole("button",{name:"Programme"}).click();await page.getByText("Module 1").click();await page.getByText("Introduction aux pages web").waitFor();assert.ok(await overflow());
   available=false;await page.reload();await page.getByRole("heading",{name:"Maîtrise en développement web"}).waitFor();await page.waitForTimeout(300);assert.equal(await page.getByRole("heading",{name:"Démo vidéo"}).count(),0);
   await page.goto("https://fixture.invalid/product");
   await page.getByRole("heading",{name:"Guide pratique de développement web"}).waitFor();
   const productImage=page.getByRole("img",{name:"Guide pratique de développement web"});await productImage.evaluate(img=>img.decode());
   const pbox=await productImage.boundingBox();assert.ok(Math.abs(pbox.width/pbox.height-.6)<.015);
   await page.getByRole("listitem",{name:"Afficher l'image 2 sur 2"}).click();await productImage.evaluate(img=>img.decode());const lbox=await productImage.boundingBox();assert.ok(Math.abs(lbox.width/lbox.height-2)<.03);
   assert.ok(await overflow());assert.deepEqual(errors,[]);
   console.log(width,dark?"dark":"light","PASS: contrast, portrait+landscape without crop, optional demo, no autoplay, program, product gallery, overflow");
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
