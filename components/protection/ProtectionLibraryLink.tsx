"use client";

import {useEffect,useState} from "react";
import Link from "next/link";
import {BookOpen,ChevronRight} from "lucide-react";
import {enrollmentApi,protectionRequest,protectionRoute} from "./protectionClient";
import s from "./Protection.module.css";

/** Only a count; the protected enrollment detail is fetched on its own page. */
export function ProtectionLibraryLink({owner}:{owner:string}) {
  const [snapshot,setSnapshot]=useState<{owner:string;enabled:boolean;count:number}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    if(owner)protectionRequest<{enabled:boolean;learnerCount:number}>(enrollmentApi+"?summary=1",{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted&&Number.isSafeInteger(data.learnerCount)&&data.learnerCount>=0)
        setSnapshot({owner,enabled:data.enabled===true,count:data.learnerCount});
    }).catch(()=>{});
    return()=>controller.abort();
  },[owner]);
  if(!snapshot?.enabled||snapshot.owner!==owner)return null;
  return <Link href={protectionRoute} prefetch={false} className={s.secondary}><BookOpen className={s.icon} aria-hidden="true"/>Mes formations accompagnées <span className={s.badge}>{snapshot.count}</span><ChevronRight className={s.icon} aria-hidden="true"/></Link>;
}
