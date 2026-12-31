import { NextRequest,NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {requireAdmin} from "@/lib/server/requireAdmin";
import {normalizeAdminRole} from "@/lib/shared/adminRoles";
import {professionalVerification} from "@/lib/data/professionalKyc";

export const dynamic="force-dynamic";
const statuses=["En_attente","Approuve","Rejete"] as const;
const headers={"Cache-Control":"private, no-store"};
const respond=(body:unknown,status=200)=>NextResponse.json(body,{status,headers});
/** Read-only shop opening history. Never project private KYC documents here. */
export async function GET(request:NextRequest){
 const admin=await requireAdmin(request).catch(()=>null);
 if(!admin)return respond({error:"Session administrateur requise."},401);
 if(!["general","superadmin"].includes(normalizeAdminRole(admin.role)))return respond({error:"Accès réservé à la gestion."},403);
 const params=request.nextUrl.searchParams;
 const requested=params.get("status")||"all";
 if(requested!=="all"&&!statuses.some(s=>s===requested))return respond({error:"Filtre invalide."},400);
 const page=Math.min(10000,Math.max(1,Number(params.get("page"))||1));
 if(!Number.isSafeInteger(page))return respond({error:"Page invalide."},400);
 const q=(params.get("q")||"").trim().slice(0,120);
 const where:Prisma.VendorApplicationWhereInput={...(requested!=="all"?{status:requested as typeof statuses[number]}:{}),...(q?{OR:[{applicantName:{contains:q,mode:"insensitive"}},{storeName:{contains:q,mode:"insensitive"}},{storeCategory:{contains:q,mode:"insensitive"}}]}:{})};
 const [data,count,groups]=await Promise.all([
  prisma.vendorApplication.findMany({where,orderBy:[{submittedAt:"desc"},{id:"desc"}],skip:(page-1)*30,take:30,select:{
   id:true,userId:true,applicantName:true,storeName:true,storeCategory:true,storeDescription:true,experienceBio:true,submittedAt:true,status:true,adminNotes:true,
   user:{select:{id:true,accountType:true,isActive:true,accountStatus:true,kycStatus:true,kycSubmissions:{select:{applicantType:true,status:true},orderBy:[{submittedAt:"desc"},{id:"desc"}]},stores:{select:{id:true,name:true,status:true},orderBy:{createdAt:"desc"}}}},
  }}),
  prisma.vendorApplication.count({where}),
  prisma.vendorApplication.groupBy({by:["status"],_count:{_all:true}}),
 ]);
 const counts=Object.fromEntries(groups.map(g=>[g.status,g._count._all]));
 return respond({success:true,page,total:count,counts,rows:data.map(({user,...application})=>{
  // The Prisma relation is bound by the actual applicant UUID. Email and shop
  // name are never a substitute for ownership or evidence of verification.
  const bound=!!user&&application.userId===user.id;
  return {...application,bound,verification:bound&&user?professionalVerification(user,user.kycSubmissions).status:null,stores:bound&&user?user.stores:[]};
 })});
}
