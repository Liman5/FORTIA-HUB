import {z} from "zod";
import {getCurrentUser} from "@/lib/services/authSession";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {withApiRoute,unauthorizedError} from "@/lib/server/errors";
import {getEnrollment,actOnEnrollment,enrollmentAction,safeParse,reply} from "@/lib/modules/academy/protection";

export const dynamic="force-dynamic";
type Context={params:Promise<{id:string}>};
export const GET=withApiRoute<Context>(async (req,ctx)=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 const id=safeParse(z.string().uuid(),(await ctx.params).id);
 return reply({enrollment:await getEnrollment(actor.id,id)});
});
export const POST=withApiRoute<Context>(async(req,ctx)=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 await enforceRateLimit("academyProgress",req,actor.id);
 const id=safeParse(z.string().uuid(),(await ctx.params).id);
 return reply({enrollment:await actOnEnrollment(actor.id,id,safeParse(enrollmentAction,await req.json().catch(()=>null)))});
});

