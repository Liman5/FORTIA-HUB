import {getCurrentUser} from "@/lib/services/authSession";
import {prisma} from "@/lib/prisma";
import {assertCourseAccess} from "@/lib/modules/academy/progress";
import {withApiRoute,unauthorizedError,forbiddenError} from "@/lib/server/errors";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {z} from "zod";
const reply=(data:unknown)=>Response.json(data,{headers:{"Cache-Control":"private,no-store"}});
export const GET=withApiRoute(async req=>{
const u=await getCurrentUser(req);if(!u)throw unauthorizedError();
const prefix="academy:library:"+u.id+":";
const rows=await prisma.platformConfig.findMany({where:{key:{startsWith:prefix}}});
return reply({owner:u.id,states:Object.fromEntries(rows.map(r=>[r.key.slice(prefix.length),r.value]))})
});
export const POST=withApiRoute(async req=>{
const u=await getCurrentUser(req);if(!u)throw unauthorizedError();
await enforceRateLimit("academyProgress",req,u.id);
const parsed=z.object({course:z.string().uuid(),owner:z.string(),state:z.enum(["archive","hidden","active","position"]),title:z.string().optional(),lesson:z.string().uuid().optional(),position:z.number().min(0).max(86400).optional(),watched:z.number().min(0).max(86400).optional()}).safeParse(await req.json());
if(!parsed.success||u.id!==parsed.data.owner)throw forbiddenError();
const {course,state,title,lesson,position,watched}=parsed.data;
const access=await assertCourseAccess(u.id,course);
if(state==="hidden"&&title!==access.course.title)throw forbiddenError();
if(state==="position"&&(!lesson||position===undefined||!await prisma.courseLesson.findFirst({where:{id:lesson,chapter:{courseId:course}},select:{id:true}})))throw forbiddenError();
if((access.hybridEnrollmentId||access.pilotPaymentId)&&state!=="position")throw forbiddenError("Gérez cette inscription dans Fortia Protection.");
const key=state==="position"?(access.pilotPaymentId?"academy:position:sandbox:"+access.pilotPaymentId+":"+lesson:access.hybridEnrollmentId?"academy:position:protection:"+access.hybridEnrollmentId+":"+lesson:"academy:position:"+u.id+":"+course+":"+lesson):"academy:library:"+u.id+":"+course;
const value=state==="position"?{position:position!,watched:watched||0,at:Date.now()}:state;
await prisma.platformConfig.upsert({where:{key},create:{key,value},update:{value}});
return reply({success:true})
});