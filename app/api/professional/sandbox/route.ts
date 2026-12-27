import { requireAdmin, isSuperAdminRole } from "@/lib/server/requireAdmin";
import { withApiRoute, unauthorizedError, forbiddenError, validationError } from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import { readSandboxFinance, updateSandboxFinance } from "@/lib/modules/professional/sandbox";
import { sandboxInput } from "@/lib/modules/professional/sandboxModel";
export const dynamic="force-dynamic";
const reply=(data:unknown)=>Response.json({success:true,data},{headers:{"Cache-Control":"private,no-store"}});
export const GET=withApiRoute(async req=>{
  const admin=await requireAdmin(req);
  if(!admin)throw unauthorizedError("Accès réservé à l'administration.");
  if(!isSuperAdminRole(admin.role))throw forbiddenError("Accès réservé à la direction.");
  await enforceRateLimit("academyProgress",req,admin.id);
  const scope=req.nextUrl.searchParams.get("professional")||undefined;
  if(scope&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scope))throw validationError([{path:"professional",message:"Professionnel invalide."}]);
  return reply(await readSandboxFinance(scope));
});
export const POST=withApiRoute(async req=>{
  const admin=await requireAdmin(req);
  if(!admin)throw unauthorizedError("Accès réservé à l'administration.");
  if(!isSuperAdminRole(admin.role)||!req.headers.get("content-type")?.includes("application/json"))throw forbiddenError("Accès réservé à la direction.");
  await enforceRateLimit("refund",req,admin.id);
  const parsed=sandboxInput.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)throw validationError([{path:"operation",message:"Action fictive, montant et motif valides requis."}]);
  return reply(await updateSandboxFinance(admin.id,parsed.data));
});
