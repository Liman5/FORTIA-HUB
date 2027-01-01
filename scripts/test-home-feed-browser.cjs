// Render the actual HomePage and ContentCard components against an isolated browser fixture.
// HTTP route semantics are tested independently by test-home-feed-isolated.mjs.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {build}=require("esbuild");
const {chromium}=require(process.env.FORTIA_PLAYWRIGHT_CORE || "playwright-core");
const root=path.resolve(__dirname,"..");
const base="http://home-fixture.invalid";
const source=`
import React from "react";
import {createRoot} from "react-dom/client";
import {HomePage} from "./components/pages/HomePage";
createRoot(document.getElementById("root")).render(<HomePage/>);
`;
const mockStore=`
const courses=Array.from({length:8},(_,i)=>({id:"curated-course-"+i,slug:"curated-course-"+i,title:"Curated course "+i,categoryLabel:"Web",isPublished:true,moderationStatus:"ok",price:10,rating:4,studentsCount:2,reviewsCount:1,image:"",durationHours:2,instructor:{name:"Teacher"}}));
const marketplaceProducts=Array.from({length:8},(_,i)=>({id:"curated-product-"+i,slug:"curated-product-"+i,title:"Curated product "+i,type:"ebook",typeLabel:"Guide",isPublished:true,isApproved:true,moderationStatus:"ok",price:15,rating:4,salesCount:1,reviewsCount:1,image:"",fileFormat:"PDF",fileSize:"2 MB",storeName:"Store"}));
const value={courses,marketplaceProducts,platformLoaded:true,siteBanners:[],siteContent:{fcfaRate:600},stores:[],freelances:[],trainingCenters:[],courseCategories:[],isUserLoggedIn:false};
export const useAppStore=()=>value;
export const useCatalog=()=>value;
export const useMarketplace=()=>value;
export const useAuth=()=>value;
`;
const mocks={
  "next/link":'export default function Link({href,children,prefetch,...rest}){return <a href={href} {...rest}>{children}</a>}',
  "next/navigation":'export const useRouter=()=>({push(){}});',
  "@/lib/store/AppStore":mockStore,
  "@/lib/store/domains/contexts":mockStore,
  "@/lib/store/favoritesStore":'export const useFavorites=()=>({isFavorite:()=>false,toggle:async()=>{}});',
};
const item=(kind,id,title)=>({key:kind+"-"+id,kind,id,title,href:"/"+kind+"/"+id,image:"",description:"",price:10,priceAvailable:true,isFree:false,categoryLabel:"Web",categorySlug:"web",categoryHref:"/academy",rating:4,reviewsCount:2,meta:"2 h",author:"Teacher"});
(async()=>{
 const bundle=await build({stdin:{contents:source,resolveDir:root,loader:"tsx"},bundle:true,platform:"browser",format:"iife",jsx:"automatic",write:false,outfile:"fixture.js",loader:{".module.css":"local-css"},plugins:[{name:"fixture",setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:"fixture"}:null);b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:mocks[a.path],resolveDir:root,loader:"tsx"}))}}]});
 const files=Object.fromEntries(bundle.outputFiles.map(f=>[path.basename(f.path),f.text]));
 const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox"]});
 let successes=0;
 try {
   for(const [width,native] of [[320,true],[390,true],[1280,false]]) for(const dark of [false,true]) {
     const context=await browser.newContext({viewport:{width,height:800},userAgent:native?"Mozilla/5.0 Android FortiaAndroid/1":"Mozilla/5.0 Chrome"});
     const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(String(e)));
     let calls=0, failNext=false;
     await page.route("**/*",async route=>{
       const u=new URL(route.request().url());
       if(u.origin!==base)return route.abort();
       if(u.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:files["fixture.js"]});
       if(u.pathname==="/fixture.css")return route.fulfill({contentType:"text/css",body:files["fixture.css"]});
       if(u.pathname==="/api/catalog/home-feed"){
         calls++;
         if(failNext){failNext=false;return route.fulfill({status:503,json:{error:"fixture"}})}
         if(u.searchParams.has("cursor") && calls===2)return route.fulfill({status:503,json:{error:"fixture"}});
         if(!u.searchParams.has("cursor"))return route.fulfill({json:{items:[item("course","curated-course-0","Curated course 0"),...Array.from({length:12},(_,i)=>item(i%2?"product":"course","new-"+i,"New item "+i))],nextCursor:"fixture-next"}});
         return route.fulfill({json:{items:[item("course","new-0","New item 0"),item("product","new-last","Last item")],nextCursor:null}});
       }
       if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html class="'+(dark?"dark":"light")+'" '+(native?'data-android="true"':'')+'><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}a{color:inherit;text-decoration:none}img,svg{display:block}html{--ibx-surface:#fff;--ibx-fg:#172945;--ibx-fg-muted:#506174;--ibx-border:#dde3eb;--ibx-surface-muted:#e7edf3;--fa-bg:#f2f4f7;--fa-surface:#fff;--fa-soft:#e6ebf4;--fa-ink:#142746;--fa-muted:#526478;--fa-line:#dbe0e9;--fa-accent:#805b0c}html.dark{--ibx-surface:#13243b;--ibx-fg:#f2f7ff;--ibx-fg-muted:#b9c5d4;--ibx-border:#34455b;--ibx-surface-muted:#20344d;--fa-bg:#102033;--fa-surface:#1b3049;--fa-soft:#263a52;--fa-ink:#f1f5ff;--fa-muted:#bfcbe2;--fa-line:#34445b;--fa-accent:#e8bc6a}</style><div id="root"></div><script src="/fixture.js"></script></html>'});
       if(/\.(webp|png)$/.test(u.pathname)){const p=path.join(root,"public",u.pathname);if(fs.existsSync(p))return route.fulfill({path:p});}
       return route.abort();
     });
     await page.goto(base);
     const catalogue=page.getByRole("region",{name:"Explorer le catalogue"});
     await catalogue.waitFor();
     // The editorial sections above remain present.
     assert.ok(await page.getByRole("heading",{name:"Formations populaires"}).isVisible());
     assert.ok(await page.getByRole("heading",{name:"Produits numériques",exact:true}).isVisible());
     await catalogue.scrollIntoViewIfNeeded();
     await catalogue.getByRole("heading",{name:"New item 0",exact:true}).waitFor();
     assert.equal(await catalogue.getByRole("heading",{name:"Curated course 0",exact:true}).count(),0);
     assert.ok(await catalogue.locator("[data-fortia-content-card]").count()>=12);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"document overflow");
     const boxes=await catalogue.locator("[data-fortia-content-card]").evaluateAll(cards=>cards.slice(0,2).map(c=>({x:c.getBoundingClientRect().x,w:c.getBoundingClientRect().width})));
     assert.ok(boxes[0].w>100&&boxes[1].x>boxes[0].x);
     // Scroll to the footer and retrieve subsequent pages.
     await catalogue.getByRole("heading",{name:"New item 11",exact:true}).scrollIntoViewIfNeeded();
     const retry=catalogue.getByRole("button",{name:"Réessayer",exact:true});
     await retry.waitFor();
     await retry.click();
     await catalogue.getByRole("heading",{name:"Last item",exact:true}).waitFor();
     assert.equal(await catalogue.getByRole("heading",{name:"New item 0",exact:true}).count(),1);
     assert.equal(await catalogue.locator("[data-fortia-content-card]").count(),13);
     assert.ok(calls>=2);
     await context.setOffline(true);
     await catalogue.getByText("Vous êtes hors connexion.",{exact:false}).waitFor();
     assert.equal(await catalogue.getByRole("link",{name:"Ouvrir ma bibliothèque"}).getAttribute("href"),"/library");
     await context.setOffline(false);
     await catalogue.getByText("Vous avez parcouru le catalogue.",{exact:true}).waitFor();
     assert.deepEqual(errors,[]);
     console.log("PASS",width,native?"Android":"web",dark?"dark":"light");
     successes++;await context.close();
   }
 }finally{await browser.close()}
 console.log(successes+" actual homepage browser scenarios PASS (fixture data; no real network)");
})().catch(e=>{console.error(e);process.exitCode=1});
