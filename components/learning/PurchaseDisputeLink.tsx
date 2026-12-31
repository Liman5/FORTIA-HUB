"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ShieldAlert} from "lucide-react";
import {assistanceMessagesHref} from "@/lib/shared/fortiaAssistance";

export function PurchaseDisputeLink({courseId,accountId}:{courseId:string;accountId:string}){
  const [eligible,setEligible]=useState(false);
  const query=new URLSearchParams({courseId,purchaseIssue:"1"}).toString();
  useEffect(()=>{
    const controller=new AbortController();
    setEligible(false);
    let revision=0;
    const refresh=()=>{
      const current=++revision;
      if(!navigator.onLine){setEligible(false);return;}
      fetch("/api/assistance/cases?"+query,{cache:"no-store",credentials:"same-origin",signal:controller.signal})
        .then(async response=>({ok:response.ok,result:await response.json()}))
        .then(({ok,result})=>{if(!controller.signal.aborted&&current===revision)setEligible(ok&&result?.success===true&&result.data?.purchaseEligible===true);})
        .catch(()=>{if(!controller.signal.aborted&&current===revision)setEligible(false);});
    };
    const offline=()=>{++revision;setEligible(false);};
    refresh();
    window.addEventListener("online",refresh);window.addEventListener("offline",offline);
    return ()=>{controller.abort();window.removeEventListener("online",refresh);window.removeEventListener("offline",offline);};
  },[accountId,query]);
  return eligible?<Link href={assistanceMessagesHref(new URLSearchParams(query))}><ShieldAlert size={17} aria-hidden="true"/> Ouvrir un litige</Link>:null;
}
