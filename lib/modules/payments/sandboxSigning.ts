// A separate HMAC domain for the internal simulator; never export key bytes.
// Real payment providers never call this helper.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { internalSandboxEnabled } from "./internalSandbox";

export const internalSandboxDomain="FORTIA-HUB:internal-sandbox-webhook:v1";
function signingSecret():string|Buffer|null {
 if(process.env.PAYMENTS_LIVE_ENABLED==="true")return null;
 const explicit=process.env.SANDBOX_WEBHOOK_SECRET;
 if(explicit?.trim())return explicit;
 if(!internalSandboxEnabled()||process.env.PAYMENTS_SANDBOX_ALLOW_PROD!=="true")return null;
 const jwt=process.env.JWT_SECRET;
 if(!jwt||jwt.trim().length<32||new Set(jwt).size<8)return null;
 return createHmac("sha256",jwt).update(internalSandboxDomain,"utf8").digest();
}
export function sandboxSigningConfigured():boolean{return signingSecret()!==null;}
export function signSandboxPayload(raw:string):string|null{
 const key=signingSecret();return key===null?null:createHmac("sha256",key).update(raw,"utf8").digest("hex");
}
export function verifySandboxSignature(raw:string,signature:string):boolean{
 const expected=signSandboxPayload(raw);
 if(!expected||!/^[a-f0-9]{64}$/i.test(signature))return false;
 return timingSafeEqual(Buffer.from(expected,"hex"),Buffer.from(signature,"hex"));
}
