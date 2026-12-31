import { toOfferPayload, validateOffer, type Offer } from "./instructorModel";
const API="/api/academy/protection/offers";
type OffersResult={offers:Offer[];owner:boolean;editable:boolean;enabled?:boolean;sandboxEnabled?:boolean;baseAvailable?:boolean};
async function request(path:string,init:RequestInit={}):Promise<OffersResult>{
 const res=await fetch(path,{cache:"no-store",credentials:"same-origin",...init,headers:{"Content-Type":"application/json",...init.headers}});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data||data.success===false)throw Error(typeof data?.error==="string"?data.error:typeof data?.error?.message==="string"?data.error.message:"Enregistrement des créneaux impossible. Réessayez.");
 if(data.enabled===false)throw Error("La configuration des formules accompagnées n'est pas disponible actuellement.");
 if(!data.owner)throw Error("Vous ne pouvez pas gérer les formules de cette formation.");
 if(!Array.isArray(data.offers))throw Error("Réponse de configuration invalide.");
 return data;
}
export async function loadOffers(courseId:string,signal?:AbortSignal){return request(API+"?courseId="+encodeURIComponent(courseId)+"&manage=1",{signal});}
export function checkOffers(offers:Offer[]):string|null{
 for(const offer of offers){const invalid=validateOffer(offer);if(invalid)return (offer.title||"Créneau")+" : "+invalid;}
 const names=offers.filter(o=>o.active).map(o=>o.title.trim().toLocaleLowerCase("fr-FR"));
 if(new Set(names).size!==names.length)return "Donnez des noms distincts aux créneaux proposés.";
 return null;
}
export async function saveOffers(courseId:string,offers:Offer[],publishCourse?:boolean){
 const invalid=checkOffers(offers);if(invalid)throw Error(invalid);
 const result=await request(API,{method:"PUT",body:JSON.stringify({courseId,offers:offers.map(toOfferPayload),...(publishCourse===undefined?{}:{publishCourse})})});
 for(const offer of offers){if(offer.id&&!result.offers.some(row=>row.id===offer.id&&row.version))throw Error("Enregistrement des créneaux non confirmé. Réessayez.");}
 return result;
}
