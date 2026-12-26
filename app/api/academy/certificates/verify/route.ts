import {prisma} from "@/lib/prisma";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {withApiRoute} from "@/lib/server/errors";
export const GET=withApiRoute(async req=>{
 await enforceRateLimit("publicForm",req);
 const code=new URL(req.url).searchParams.get("code")?.trim().toUpperCase()||"";
 const record=/^[A-Z0-9_-]{8,100}$/.test(code)?await prisma.certificate.findFirst({where:{certificateNumber:code,verified:true},select:{certificateNumber:true,studentName:true,grade:true,issueDate:true,courseTitle:true,category:true,qrCodeUrl:true,verified:true}}):null;
 if(!record)return Response.json({error:"Attestation officielle introuvable."},{status:404});
 return Response.json({certificate:{...record,id:record.certificateNumber}},{headers:{"Cache-Control":"no-store"}})
});