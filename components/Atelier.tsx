import Image from "next/image";
export type Motif = "wallet"|"shop"|"academy"|"freelance"|"dashboard"|"growth"|"withdraw"|"pending"|"certificate"|"library"|"offline"|"cloud"|"orders"|"security"|"identity"|"support"|"promo"|"message"|"success"|"empty"|"error"|"contract"|"delivery"|"collaboration"|"portfolio";
export function Atelier({motif,width=112}:{motif:Motif;width?:number}){return <Image unoptimized className="fortia-art" alt="" src={"/atelier/"+motif+".svg?v=2"} width={width} height={Math.round(width*.75)}/>;}
