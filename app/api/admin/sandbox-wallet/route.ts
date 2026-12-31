import {z} from "zod";
import {requireAdmin,isSuperAdminRole} from "@/lib/server/requireAdmin";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {listSandboxAdmin,attestSandboxPayment,reviewSandboxPayout} from "@/lib/modules/professional/sandboxWallet";
import {withApiRoute,unauthorizedError,forbiddenError,AppError} from "@/lib/server/errors";
export const dynamic="force-dynamic";
const schema=z.discriminatedUnion("action",[
 z.object({action:z.literal("attest"),paymentId:z.string().uuid(),reason:z.string().trim().min(10).max(500),simulation:z.literal(true)}).strict(),
 z.object({action:z.literal("review"),id:z.string().uuid(),decision:z.enum(["simulated_paid","rejected"]),reason:z.string().trim().min(3).max(500),simulation:z.literal(true)}).strict(),
]);
const reply=(data:unknown)=>Response.json({success:true,data},{headers:{"Cache-Control":"private, no-store"}});
async function actor(req:import("next/server").NextRequest){const a=await requireAdmin(req);if(!a)throw unauthorizedError();if(!isSuperAdminRole(a.role))throw forbiddenError();await enforceRateLimit("academyProgress",req,a.id);return a;}
export const GET=withApiRoute(async req=>{await actor(req);return reply(await listSandboxAdmin());});
export const POST=withApiRoute(async req=>{
 const a=await actor(req);
 if(!req.headers.get("Content-Type")?.includes("application/json"))throw new AppError(400,"INVALID_REQUEST","Requête JSON requise.");
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)throw new AppError(400,"INVALID_REQUEST","Confirmez la simulation et précisez le motif.");
 const input=parsed.data;
 return reply(input.action==="attest"?await attestSandboxPayment(a.id,input.paymentId,input.reason):await reviewSandboxPayout(a.id,input.id,input.decision,input.reason));
});
