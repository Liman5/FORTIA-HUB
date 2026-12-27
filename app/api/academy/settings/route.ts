import {prisma} from "@/lib/prisma";
import {requireAdmin,normalizeRole} from "@/lib/server/requireAdmin";
import {withApiRoute,forbiddenError,AppError} from "@/lib/server/errors";
import {held,payable} from "@/lib/modules/academy/revenue";
import {normalize,limits} from "@/lib/data/studio";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import type {NextRequest} from "next/server";
const key="academy:settings";
async function auth(req:NextRequest){
const a=await requireAdmin(req);if(!a||!["superadmin","owner","root"].includes(normalizeRole(a.role)))throw forbiddenError();
return a
}
export const GET=withApiRoute(async req=>{
 const params=new URL(req.url).searchParams;
 const cfg=(await prisma.platformConfig.findUnique({where:{key}}))?.value as {promote?:boolean}|null;
 if(params.has("promo"))return Response.json({promote:cfg?.promote===true});
 await auth(req);
 const [plans,centers,sales,policies,purchases]=await Promise.all([
 prisma.pricePlan.findMany({where:{code:{startsWith:"storage_"}}}),
 prisma.trainingCenter.findMany({select:{id:true,centerName:true,storageQuotaGb:true,storageUsedBytes:true}}),
 prisma.instructorCommission.findMany({where:held,orderBy:{createdAt:"desc"},take:100,select:{id:true,courseTitle:true,status:true,instructorEarningsUsd:true}}),
 prisma.platformConfig.findMany({where:{key:{startsWith:"academy:policy:"}}}),
 prisma.instructorStoragePurchase.findMany({orderBy:{createdAt:"desc"},take:50,select:{centerId:true,amountGb:true,status:true}})]);
 return Response.json({settings:{hours:24,gb:4,limits,promote:false,...cfg},plans,centers:centers.map(c=>({...c,storageUsedBytes:Number(c.storageUsedBytes)})),sales,purchases,subs:[...new Set(policies.map(p=>(p.value as {subcategory:string}).subcategory).filter(Boolean))]},{headers:{"Cache-Control":"no-store"}})
});
const message=z.string().trim().min(4).max(500);
const gb=z.number().int().min(1).max(5000);
const change=z.discriminatedUnion("action",[
z.object({action:z.literal("settings"),hours:z.number().int().min(1).max(720),gb,limits:z.object({cover:gb.max(8),demo:gb.max(30),audio:gb.max(50),pdf:gb.max(50),video:gb.max(500)}),promote:z.boolean(),reason:message}),
z.object({action:z.literal("quota"),id:z.string().uuid(),gb,reason:message}),
z.object({action:z.literal("sale"),id:z.string().uuid(),status:z.enum(["available","blocked"]),reason:message}),
z.object({action:z.literal("plan"),gb,price:z.number().int().positive().max(10000000),enabled:z.boolean(),reason:message}),
z.object({action:z.literal("sub"),from:z.string().min(1),to:z.string().trim().max(100),reason:message})]);
export const POST=withApiRoute(async req=>{
 const actor=await auth(req);
 if(!req.headers.get("content-type")?.startsWith("application/json"))throw forbiddenError();
 const parsed=change.safeParse(await req.json());if(!parsed.success)throw new AppError(400,"SETTINGS","Vérifiez le motif, les limites et les montants.");
 const op=parsed.data;
 await prisma.$transaction(async tx=>{
 if(op.action==="settings"){const value={gb:op.gb,hours:op.hours,promote:op.promote,limits:op.limits};await tx.platformConfig.upsert({where:{key},create:{key,value},update:{value}})}
 if(op.action==="quota")await tx.trainingCenter.update({where:{id:op.id},data:{storageQuotaGb:{increment:op.gb}}});
 if(op.action==="plan"){
 const code="storage_"+op.gb+"gb";
 const fields={amountMinor:op.price,currency:"USD",isActive:op.enabled,metadata:{gb:op.gb},label:"Extension "+op.gb+" Go"};
 await tx.pricePlan.upsert({where:{code},create:{code,...fields},update:fields})
 }
 if(op.action==="sub"){
 const rows=await tx.platformConfig.findMany({where:{key:{startsWith:"academy:policy:"}}});
 for(const row of rows){const value=row.value as Record<string,string>;if(normalize(value.subcategory||"")===normalize(op.from))await tx.platformConfig.update({where:{key:row.key},data:{value:{...value,subcategory:op.to}}})}
 }
 if(op.action==="sale"){
 const sale=await tx.instructorCommission.findUnique({where:{id:op.id},include:{instructor:{select:{email:true}}}});
 if(!sale||sale.instructorId===actor.id||sale.instructor.email.toLowerCase()===actor.email.toLowerCase())throw forbiddenError();
 const result=await tx.instructorCommission.updateMany({where:{id:op.id,order:payable,OR:[{status:{startsWith:"pending:"}},{status:op.status==="blocked"?"available":"blocked"}]},data:{status:op.status}});
 if(!result.count)throw forbiddenError();
 }
 await tx.platformConfig.create({data:{key:"academy:audit:"+randomUUID(),value:{at:new Date().toISOString(),actor:actor.id,...op}}})
 });
 return Response.json({success:true})
})