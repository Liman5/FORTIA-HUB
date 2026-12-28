import {prisma} from "@/lib/prisma";
import {registrationPhoneCountry} from "@/lib/data/registrationPhone";
import {onboardingKey,onboardingSources,type OnboardingSource} from "@/lib/data/registrationOnboarding";

import type {PhoneCountryStats,DiscoveryStats,PlatformUserCountryStats} from "@/lib/data/platformUserCountryStats";
export type {PlatformUserCountryStats} from "@/lib/data/platformUserCountryStats";

const sourceNames:Record<OnboardingSource,string>={
  facebook:"Facebook",instagram:"Instagram",tiktok:"TikTok",whatsapp:"WhatsApp",youtube:"YouTube",linkedin:"LinkedIn",
  search:"Google / recherche",recommendation:"Une connaissance",other:"Autre",
};
export function createDiscoveryCounter(){
  const counts=new Map<OnboardingSource,number>();let total=0,answered=0;
  return {
    add(value:unknown){
      total+=1;
      const source=typeof value==="object"&&value!==null&&!Array.isArray(value)?(value as {source?:unknown}).source:undefined;
      if(typeof source!=="string"||!(onboardingSources as readonly string[]).includes(source))return;
      const accepted=source as OnboardingSource;
      answered+=1;counts.set(accepted,(counts.get(accepted)||0)+1);
    },
    result():DiscoveryStats{
      return {answered,unanswered:total-answered,sources:[...counts].map(([source,count])=>({source,name:sourceNames[source],count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"fr"))};
    },
  };
}

export function createPhoneCountryCounter(){
  const counts=new Map<string,number>();
  let total=0,unknown=0;
  return {
    add(phone:unknown){
      total+=1;
      const country=registrationPhoneCountry(phone);
      if(!country){unknown+=1;return;}
      counts.set(country,(counts.get(country)||0)+1);
    },
    result():PhoneCountryStats {
      const names=new Intl.DisplayNames(["fr"],{type:"region"});
      const countries=[...counts].map(([country,count])=>({country,name:names.of(country)||country,count}))
        .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"fr"));
      return {total,identified:total-unknown,unknown,countries};
    },
  };
}

/** On-demand scan: only ID/phone, bounded pages, no individual data in the response.
 *  Existing phone numbers describe a numbering-plan country, not residence.
 *  Demo and anonymized users are excluded. */
export async function readPlatformUserCountryStats():Promise<PlatformUserCountryStats>{
  const counter=createPhoneCountryCounter();
  const discovery=createDiscoveryCounter();
  const before=new Date();
  let after:string|undefined;
  const pageSize=1000;
  for(;;){
    const rows:{id:string;phone:string}[]=await prisma.user.findMany({
      where:{isDemo:false,accountStatus:{not:"anonymized"},createdAt:{lte:before},...(after?{id:{gt:after}}:{})},
      select:{id:true,phone:true},orderBy:{id:"asc"},take:pageSize,
    });
    if(rows.length){
      // Only exact keys for this page of eligible users, never orphaned/deleted answers.
      const config=await prisma.platformConfig.findMany({where:{key:{in:rows.map(row=>onboardingKey(row.id))}},select:{key:true,value:true}});
      const answers=new Map(config.map(row=>[row.key,row.value]));
      for(const row of rows){
        counter.add(row.phone);
        discovery.add(answers.get(onboardingKey(row.id)));
      }
    }
    if(rows.length<pageSize)break;
    after=rows[rows.length-1].id;
  }
  return {...counter.result(),discovery:discovery.result()};
}
