import {z} from "zod";
import {requireAdmin} from "@/lib/server/requireAdmin";
import {canWriteDomain,normalizeAdminRole} from "@/lib/shared/adminRoles";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {withApiRoute,unauthorizedError,forbiddenError} from "@/lib/server/errors";
import {adminList,adminAct,adminAction,safeParse,reply} from "@/lib/modules/academy/protection";
import {prisma} from "@/lib/prisma";
import {protectionEnabled,protectionSandboxRuntimeEnabled} from "@/lib/modules/academy/protectionModel";

export const dynamic="force-dynamic";
export const GET=withApiRoute(async req=>{
 const a=await requireAdmin(req);if(!a)throw unauthorizedError("Administration requise.");
 const role=normalizeAdminRole(a.role);
 if(!["superadmin","general","superviseur","financier"].includes(role))throw forbiddenError();
 const enabled=protectionEnabled(),requested=req.nextUrl.searchParams.get("id");
 const id=requested?safeParse(z.string().uuid(),requested):undefined;
 const enrollments=enabled?await adminList(prisma,id):[];
 const n=enabled&&!id?(await prisma.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM fortia_protection_enrollments`)[0]?.n||0:enrollments.length;
 return reply({enrollments,hasMore:n>enrollments.length,totalCount:n,adminId:a.id,canDecide:canWriteDomain(a.role,"finance"),enabled,sandboxEnabled:await protectionSandboxRuntimeEnabled()});
});
export const POST=withApiRoute(async req=>{
 const a=await requireAdmin(req);if(!a)throw unauthorizedError("Administration requise.");
 if(!canWriteDomain(a.role,"finance"))throw forbiddenError();
 await enforceRateLimit("adminSensitive",req,a.id);
 return reply({enrollment:await adminAct(a,safeParse(adminAction,await req.json().catch(()=>null)))});
});

