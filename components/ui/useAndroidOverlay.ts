"use client";
import { useEffect, useRef } from "react";
import { androidPopupActive } from "./AndroidPopup";

/** Focus and Android Back for explicit dashboard overlays; web is unchanged. */
export function useAndroidOverlay<T extends HTMLElement>(onClose:()=>void) {
  const ref=useRef<T>(null);
  const close=useRef(onClose);
  close.current=onClose;
  useEffect(()=>{
    const panel=ref.current;
    if(!panel||!androidPopupActive())return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const overflow=document.body.style.overflow;
    function topmost(){
      return !document.querySelector("dialog[open]") &&
        Array.from(document.querySelectorAll("[data-fortia-android-overlay]")).at(-1)===panel;
    }
    function tabbable(){
      return Array.from(panel!.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
    }
    function back(event:Event){if(!topmost()||event.defaultPrevented)return;event.preventDefault();close.current();}
    function key(event:KeyboardEvent){
      if(!topmost())return;
      if(event.key==="Escape"){event.preventDefault();close.current();return;}
      if(event.key!=="Tab")return;
      const elements=tabbable();
      if(!elements.length){event.preventDefault();panel!.focus();return;}
      const first=elements[0],last=elements[elements.length-1],current=document.activeElement;
      if(event.shiftKey&&(!panel!.contains(current)||current===first)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(!panel!.contains(current)||current===last)){event.preventDefault();first.focus();}
    }
    panel.dataset.fortiaAndroidOverlay="";
    document.body.style.overflow="hidden";
    (tabbable()[0]??panel).focus({preventScroll:true});
    window.addEventListener("fortia:native-back",back,true);
    document.addEventListener("keydown",key);
    return ()=>{
      delete panel.dataset.fortiaAndroidOverlay;
      window.removeEventListener("fortia:native-back",back,true);
      document.removeEventListener("keydown",key);
      document.body.style.overflow=overflow;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return ref;
}
