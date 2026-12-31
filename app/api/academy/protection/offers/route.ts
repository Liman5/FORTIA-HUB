import {z} from "zod";
import {getCurrentUser} from "@/lib/services/authSession";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {withApiRoute,unauthorizedError} from "@/lib/server/errors";
import {getOffers,putOffers,offersInput,safeParse,reply} from "@/lib/modules/academy/protection";

export const dynamic="force-dynamic";
export const GET=withApiRoute(async req=>{
 const courseId=safeParse(z.string().uuid(),req.nextUrl.searchParams.get("courseId"));
 const actor=await getCurrentUser(req).catch(()=>null);
 return reply(await getOffers(courseId,actor?.id));
});
export const PUT=withApiRoute(async req=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 await enforceRateLimit("academyProgress",req,actor.id);
 return reply(await putOffers(actor.id,safeParse(offersInput,await req.json().catch(()=>null))));
});

