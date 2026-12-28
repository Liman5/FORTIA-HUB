import type {NextRequest} from "next/server";
import {requirePlatformAdmin} from "@/lib/server/platformAdmin";
import {readPlatformUserCountryStats} from "@/lib/modules/admin/platformUserCountries";
import {AppError,withApiRoute} from "@/lib/server/errors";
import {rateLimitPersistent} from "@/lib/server/rateLimit";

export const dynamic="force-dynamic";

const read=withApiRoute(async (request:NextRequest)=>{
  const guard=await requirePlatformAdmin(request);
  if(guard.error)return guard.error;
  const wait=await rateLimitPersistent("read-admin-country-stats:"+guard.admin.id,5,60_000);
  if(wait!==null)throw new AppError(429,"RATE_LIMITED",`Réessayez dans ${wait} seconde(s).`);
  const data=await readPlatformUserCountryStats();
  return Response.json({success:true,data});
});

export async function GET(request:NextRequest){
  const response=await read(request,undefined);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
