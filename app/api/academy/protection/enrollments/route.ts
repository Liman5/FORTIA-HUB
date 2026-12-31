import {getCurrentUser} from "@/lib/services/authSession";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {withApiRoute,unauthorizedError} from "@/lib/server/errors";
import {createEnrollment,listEnrollments,learnerEnrollmentCount,enrollmentInput,safeParse,reply} from "@/lib/modules/academy/protection";
import {protectionEnabled,protectionPilotUserAllowed,protectionSandboxRuntimeEnabled} from "@/lib/modules/academy/protectionModel";
export const dynamic="force-dynamic";
export const GET=withApiRoute(async req=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 const flags={enabled:protectionEnabled(),sandboxEnabled:protectionPilotUserAllowed(actor.id)&&await protectionSandboxRuntimeEnabled()};
 if(req.nextUrl.searchParams.get("summary")==="1")return reply({...flags,learnerCount:await learnerEnrollmentCount(actor.id)});
 return reply({enrollments:await listEnrollments(actor.id),...flags});
});
export const POST=withApiRoute(async req=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 await enforceRateLimit("checkout",req,actor.id);
 return reply({enrollment:await createEnrollment(actor.id,safeParse(enrollmentInput,await req.json().catch(()=>null)))});
});

