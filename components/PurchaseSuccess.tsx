"use client";
import {useEffect,useRef} from "react";
import {CheckCircle2} from "lucide-react";
export function PurchaseSuccess(){
 const host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
 if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 let cancelled=false;let dispose:(()=>void)|undefined;
 import("lottie-web").then(({default:lottie})=>{
 if(!host.current||cancelled)return;
 const anim=lottie.loadAnimation({container:host.current,renderer:"svg",loop:false,autoplay:true,animationData:{v:"5.9.0",fr:30,ip:0,op:32,w:160,h:160,layers:Array.from({length:12},(_,i)=>({ty:4,ind:i+1,ip:0,op:32,st:0,ks:{o:{a:1,k:[{t:0,s:[100],o:{x:[.3],y:[0]},i:{x:[.8],y:[1]}},{t:32,s:[0]}]},r:{a:0,k:i*30},p:{a:0,k:[80,80,0]},a:{a:0,k:[0,0,0]},s:{a:1,k:[{t:0,s:[40,40,100],o:{x:[.2],y:[0]},i:{x:[.3],y:[1]}},{t:32,s:[130,130,100]}]}},shapes:[{ty:"rc",p:{a:0,k:[0,-55]},s:{a:0,k:[5,10]},r:{a:0,k:2}},{ty:"fl",o:{a:0,k:100},c:{a:0,k:i%2?[1,.7,.1,1]:[.02,.65,.3,1]}}]}))}});
 dispose=()=>anim.destroy()
 }).catch(()=>undefined);
 return ()=>{cancelled=true;dispose?.()}
 },[]);
 return <span className="relative inline-grid place-items-center h-28 w-28 text-green-600"><CheckCircle2 size={68}/><span aria-hidden ref={host} className="absolute inset-0"/></span>
}