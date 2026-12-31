import "server-only";
import {timingSafeEqual} from "node:crypto";
import {runProtectionNotifications} from "@/lib/server/protectionNotificationOutbox";
export function protectionCronAuthority(headers:Headers,secret=(process.env.CRON_SECRET||"").trim()){
 if(!secret)return 503;
 const authorization=headers.get("authorization")||"";
 const bearer=authorization.toLowerCase().startsWith("bearer ")?authorization.slice(7).trim():"";
 const provided=bearer||(headers.get("x-cron-secret")||"").trim();
 const a=Buffer.from(provided),b=Buffer.from(secret);
 return a.length===b.length&&timingSafeEqual(a,b)?200:401;
}
export async function runProtectionCron(){
 if(process.env.FORTIA_PROTECTION_ENABLED!=="true")return {disabled:true as const};
 // Establish the durable learner notice before checking financial grace-period expiry.
 const notifications=await runProtectionNotifications();
 const {runProtectionMaintenance}=await import("@/lib/modules/academy/protection");
 const maintenance=await runProtectionMaintenance();
 return {notifications,maintenance};
}

