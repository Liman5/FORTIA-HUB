import {z} from "zod";
import {getCurrentUser} from "@/lib/services/authSession";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {readSandboxWallet,requestSandboxPayout} from "@/lib/modules/professional/sandboxWallet";
import {sandboxWalletCurrencies,simulationDestinations} from "@/lib/data/sandboxWallet";
import {withApiRoute,unauthorizedError,AppError} from "@/lib/server/errors";
export const dynamic="force-dynamic";
const schema=z.object({requestId:z.string().uuid(),currency:z.enum(sandboxWalletCurrencies),amountMinor:z.number().int().min(1).max(100000000),destination:z.enum(simulationDestinations),simulation:z.literal(true)}).strict();
const reply=(data:unknown)=>Response.json({success:true,data},{headers:{"Cache-Control":"private, no-store"}});
export const GET=withApiRoute(async req=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 await enforceRateLimit("academyProgress",req,actor.id);
 return reply(await readSandboxWallet(actor.id));
});
export const POST=withApiRoute(async req=>{
 const actor=await getCurrentUser(req);if(!actor)throw unauthorizedError();
 await enforceRateLimit("checkout",req,actor.id);
 if(!req.headers.get("Content-Type")?.includes("application/json"))throw new AppError(400,"INVALID_REQUEST","Requête JSON requise.");
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)throw new AppError(400,"INVALID_REQUEST","Vérifiez les détails de la simulation.");
 return reply(await requestSandboxPayout(actor.id,parsed.data));
});
