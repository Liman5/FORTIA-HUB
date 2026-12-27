import {prisma} from "@/lib/prisma";
import {getCurrentUser} from "@/lib/services/authSession";
import {getSignedDownloadUrl} from "@/lib/services/r2Storage";
import type {NextRequest} from "next/server";
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const c=await prisma.course.findUnique({where:{id},select:{isPublished:true,instructorId:true,moderationStatus:true}});
 const missing=()=>new Response(null,{status:404});
 if(!c||c.moderationStatus!=="ok"||(!c.isPublished&&c.instructorId!==(await getCurrentUser(req))?.id))return missing();
 const ref=await prisma.platformConfig.findUnique({where:{key:"academy:cover:"+id}});
 const key=String(ref?.value||"");if(!key.startsWith("course-media/"))return missing();
 return new Response(null,{status:302,headers:{Location:await getSignedDownloadUrl(key,600),"Cache-Control":"private,no-store"}})
}