"use client";

import {useEffect,useRef,useState,type ReactNode} from "react";
import {ArrowDown,RefreshCw} from "lucide-react";
import styles from "./PullToRefresh.module.css";
import { confirmAndroidPopup } from "../ui/AndroidPopup";

const THRESHOLD=64;
const MAX_PULL=96;
const NO_PULL="input,textarea,select,button,video,audio,iframe,[contenteditable=true],[role=dialog],[role=slider],[data-no-pull-refresh]";
function atTop(){return (document.scrollingElement?.scrollTop??window.scrollY)<=1&&window.scrollY<=1;}
function nestedVerticalScroll(target:HTMLElement,main:HTMLElement){
  for(let el:HTMLElement|null=target;el&&el!==main;el=el.parentElement){
    if(/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)&&el.scrollHeight>el.clientHeight+2)return true;
  }
  return false;
}

export function PullToRefresh({children,pathname,enabled}:{children:ReactNode;pathname:string;enabled:boolean}){
  const main=useRef<HTMLElement>(null);
  const dirty=useRef(false);
  const [distance,setDistance]=useState(0);
  const [refreshing,setRefreshing]=useState(false);
  useEffect(()=>{
    dirty.current=false;
    function changed(event:Event){
      const field=event.target;
      if(!(field instanceof HTMLElement)||field.closest("#app-header"))return;
      if(field.closest("form")||field.isContentEditable||field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement&&["text","email","tel","number","url","password","file","date"].includes(field.type))dirty.current=true;
    }
    document.addEventListener("input",changed,true);document.addEventListener("change",changed,true);
    return()=>{document.removeEventListener("input",changed,true);document.removeEventListener("change",changed,true);};
  },[pathname]);
  useEffect(()=>{
    const el=main.current;
    if(!el)return;
    const coarse=window.matchMedia("(pointer: coarse)");
    const root=document.documentElement;
    let touch:{id:number;x:number;y:number;pull:number;dragging:boolean}|null=null;
    let busy=false;
    let reloadTimer:number|undefined;
    const lifetime=new AbortController();
    function reset(){touch=null;setDistance(0);}
    function sync(){
      if(coarse.matches)root.setAttribute("data-fortia-pull","");
      else root.removeAttribute("data-fortia-pull");
      reset();
    }
    function start(e:TouchEvent){
      if(!enabled||!coarse.matches||busy||e.touches.length!==1||!atTop()){reset();return;}
      const target=e.target;
      if(!(target instanceof HTMLElement)||target.closest(NO_PULL)||nestedVerticalScroll(target,el!)){reset();return;}
      if(document.querySelector('dialog[open], [aria-modal="true"], #fortia-notification-preview')){reset();return;}
      const p=e.touches[0];touch={id:p.identifier,x:p.clientX,y:p.clientY,pull:0,dragging:false};
    }
    function move(e:TouchEvent){
      if(!touch||busy)return;
      if(e.touches.length!==1||!atTop()){reset();return;}
      const p=e.touches[0];if(p.identifier!==touch.id){reset();return;}
      const dx=Math.abs(p.clientX-touch.x),dy=p.clientY-touch.y;
      if(!touch.dragging){
        if(dy< -5||dx>10&&dx>=Math.max(0,dy)){reset();return;}
        if(dy<10||dy<dx*1.3)return;
        touch.dragging=true;
      }
      if(!e.cancelable){reset();return;}
      e.preventDefault();
      touch.pull=Math.min(MAX_PULL,Math.max(0,dy*.55));
      setDistance(touch.pull);
    }
    async function end(e:TouchEvent){
      if(!touch)return;
      const ended=Array.from(e.changedTouches).some(p=>p.identifier===touch?.id);
      if(!ended)return;
      const release=touch.dragging&&touch.pull>=THRESHOLD&&atTop()&&e.touches.length===0;
      reset();
      if(!release||busy)return;
      busy=true;
      if(dirty.current&&!await confirmAndroidPopup({title:"Actualiser cette page ?",message:"Actualiser cette page ? Les modifications non enregistrées peuvent être perdues.",tone:"info",confirmLabel:"Actualiser",signal:lifetime.signal})){busy=false;return;}
      if(lifetime.signal.aborted)return;
      setRefreshing(true);setDistance(THRESHOLD);
      reloadTimer=window.setTimeout(()=>window.location.reload(),240);
    }
    sync();coarse.addEventListener("change",sync);
    el.addEventListener("touchstart",start,{passive:true});
    el.addEventListener("touchmove",move,{passive:false});
    el.addEventListener("touchend",end,{passive:true});
    el.addEventListener("touchcancel",reset,{passive:true});
    return()=>{
      lifetime.abort();
      if(reloadTimer!==undefined)clearTimeout(reloadTimer);
      coarse.removeEventListener("change",sync);root.removeAttribute("data-fortia-pull");
      el.removeEventListener("touchstart",start);el.removeEventListener("touchmove",move);
      el.removeEventListener("touchend",end);el.removeEventListener("touchcancel",reset);
      setDistance(0);setRefreshing(false);
    };
  },[enabled,pathname]);

  const visible=distance>0||refreshing;
  return <main ref={main} className="flex-1" style={visible?{position:"relative",paddingTop:distance}:undefined}>
    {visible&&<div className={styles.indicator} role="status" aria-live="polite" style={{top:Math.max(0,(distance-40)/2)}}>
      {refreshing?<RefreshCw className={styles.spin} size={19} aria-hidden="true"/>:<ArrowDown className={distance>=THRESHOLD?styles.ready:""} size={19} aria-hidden="true"/>}
      <span>{refreshing?"Actualisation…":distance>=THRESHOLD?"Relâchez pour actualiser":"Tirez pour actualiser"}</span>
    </div>}
    {children}
  </main>;
}
