import "server-only";
// Shared server-only Resend transport. Do not log email body, OTP, token, recipient or provider response.
const apiKey=String(process.env.RESEND_API_KEY||"").trim();
export const SENDER_EMAIL=String(process.env.SENDER_EMAIL||"").trim()||"Fortia Hub <onboarding@resend.dev>";
export function isEmailConfigured(){return !!apiKey;}
export interface SendEmailInput {to:string;subject:string;html:string;idempotencyKey?:string}
export function escapeEmailHtml(value:unknown):string{
 return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));
}
export const FORTIA_EMAIL_LOGO="https://www.fortiahub.com/pwa-192x192.png";
export function brandEmailHtml(html:string):string{
 const logo='<img src="'+FORTIA_EMAIL_LOGO+'" width="52" height="52" alt="Logo Fortia Hub" style="display:block;width:52px;height:52px;border:0;border-radius:12px;margin:0 auto">';
 const banner='<div style="padding:16px;text-align:center;background:#082344">'+logo+'</div>';
 if(/<body\b[^>]*>/i.test(html))return html.replace(/<body\b[^>]*>/i,tag=>tag+banner);
 return '<!doctype html><html lang="fr"><body style="margin:0;background:#f2f5f9;color:#102743;font:16px Arial,sans-serif"><table role="presentation" style="width:100%;max-width:560px;margin:auto;background:#fff;border-collapse:collapse"><tr><td>'+banner+'</td></tr><tr><td style="padding:24px;line-height:1.6">'+html+'</td></tr><tr><td style="padding:16px;background:#f3f6fa;color:#50637a;font-size:12px">Fortia Hub · Message lié à votre compte</td></tr></table></body></html>';
}
/** Returns true only when Resend accepts the message; no provider errors/secret values are logged. */
export async function sendEmail(input:SendEmailInput):Promise<boolean>{
 const to=String(input.to||"").trim().toLowerCase();
 if(!apiKey||!to||!to.includes("@")||/[\r\n]/.test(to)||/[\r\n]/.test(input.subject))return false;
 try{
  const response=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json",...(input.idempotencyKey?{"Idempotency-Key":input.idempotencyKey}:{})},body:JSON.stringify({from:SENDER_EMAIL,to:[to],subject:input.subject,html:brandEmailHtml(input.html)})});
  const result=response.ok?await response.json().catch(()=>null):null;
  if(!response.ok||typeof result?.id!=="string"||!result.id){console.warn("[EMAIL] Le fournisseur n'a pas confirmé l'envoi.");return false;}
  return true;
 }catch{console.warn("[EMAIL] Envoi indisponible.");return false;}
}
