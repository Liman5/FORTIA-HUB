import {prisma} from "@/lib/prisma";
import {held,releaseDue} from "@/lib/modules/academy/revenue";
import {getCurrentUser} from "@/lib/services/authSession";
import {withApiRoute,unauthorizedError} from "@/lib/server/errors";
export const GET=withApiRoute(async req=>{
 if(process.env.CRON_SECRET&&req.headers.get("authorization")==="Bearer "+process.env.CRON_SECRET)return Response.json({released:await releaseDue()});
 const user=await getCurrentUser(req);if(!user)throw unauthorizedError();
 await releaseDue(user.id);
 const rows=await prisma.instructorCommission.findMany({where:{instructorId:user.id,...held},select:{id:true,courseTitle:true,instructorEarningsUsd:true,status:true,order:{select:{status:true,refunds:{where:{status:{in:["pending","succeeded"]}},select:{id:true}}}}},orderBy:{createdAt:"desc"}});
 return Response.json({rows:rows.map(r=>({id:r.id,title:r.courseTitle,amount:Number(r.instructorEarningsUsd),status:r.order?.status==="Rembourse"?"refunded":r.order?.status!=="Paye"||r.order.refunds.length?"blocked":r.status}))},{headers:{"Cache-Control":"private,no-store"}})
})