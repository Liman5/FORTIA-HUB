import {prisma} from "@/lib/prisma";
export const held={OR:[{status:{startsWith:"pending:"}},{status:"available"},{status:"blocked"},{status:"refunded"}]};
export const payable={status:"Paye" as const,refunds:{none:{status:{not:"failed"}}}};
export function due(status:string,now=new Date()){return status.startsWith("pending:")&&Number.isFinite(Date.parse(status.slice(8)))&&Date.parse(status.slice(8))<=now.getTime()}
export async function releaseDue(instructorId?:string){
 const rows=await prisma.instructorCommission.findMany({where:{instructorId,status:{startsWith:"pending:",lte:"pending:"+new Date().toISOString()},order:payable},select:{id:true,status:true},take:500});
 const ids=rows.filter(r=>due(r.status)).map(r=>r.id);
 if(!ids.length)return 0;
 return (await prisma.instructorCommission.updateMany({where:{id:{in:ids},status:{startsWith:"pending:",lte:"pending:"+new Date().toISOString()},order:payable},data:{status:"available"}})).count
}