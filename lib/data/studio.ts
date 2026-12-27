import {z} from "zod";
export const kinds=["video","audio","pdf","article","exercise","quiz"] as const;
export const formats={video:["video/mp4","video/webm"],audio:["audio/mpeg","audio/wav","audio/x-wav"],pdf:["application/pdf"],cover:["image/png","image/jpeg","image/webp"],demo:["video/mp4"]};
export const limits={video:500,audio:50,pdf:50,cover:8,demo:30};
export type Media=keyof typeof formats;
export const asset=z.object({id:z.string().uuid(),kind:z.enum(["video","audio","pdf","cover","demo"]),size:z.number().int().positive(),mime:z.string(),seconds:z.number().nonnegative().max(86400)}).refine(a=>formats[a.kind].includes(a.mime)&&a.size<=limits[a.kind]*1048576&&(!["demo","video","audio"].includes(a.kind)||a.seconds>0)&&(a.kind!=="demo"||a.seconds<=30),"Format, durée ou taille non conforme");
export type Asset=z.infer<typeof asset>;
export const cleanXof=(s:string)=>s.replace(/[^0-9]/g,"").replace(/^0+(?=\d)/,"").slice(0,9);
export const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu,"");
export function totals(chapters:{lessons:{kind:string;seconds:number}[]}[],files:{size:number}[]){
const rows=chapters.flatMap(c=>c.lessons);
return {lessons:rows.length,seconds:rows.reduce((a,b)=>a+b.seconds,0),videos:rows.filter(l=>l.kind==="video").length,docs:rows.filter(l=>l.kind==="pdf").length,size:files.reduce((a,b)=>a+b.size,0)}
}
export const weight=(n:number)=>n>=1073741824?(n/1073741824).toFixed(2)+" Go":n>=1048576?(n/1048576).toFixed(2)+" Mo":Math.ceil(n/1024)+" Ko";
export const duration=(s:number)=>Math.floor(s/3600)+" h "+Math.floor(s%3600/60)+" min "+Math.floor(s%60)+" s";
export const durationSeconds=(value:string)=>{const m=value.match(/(\d+)\s*h\s*(\d+)?/);if(m)return +m[1]*3600+Number(m[2]||0)*60+Number(value.match(/(\d+)\s*s/)?.[1]||0);return (parseFloat(value)||0)*60};
export function fits(used:number,reserved:number,added:number,gb:number){return used+reserved+added<=gb*1024**3}
