/** Native Android screen protection is separate from browser DRM.
 * No protected pixels/bytes are given to a reader until the platform confirms
 * FLAG_SECURE. Web/PWA retain their existing behavior. */
export type CaptureLease={release:()=>void};
type NativeCaptureBridge={postMessage:(message:string)=>void;onmessage:((event:{data:unknown})=>void)|null};
type NativeWindow=Window&{FortiaCaptureBridge?:NativeCaptureBridge};
const pending=new Map<string,(allowed:boolean)=>void>();
let installed:NativeCaptureBridge|undefined;
function bridge() {
  if(typeof window==="undefined")return;
  return (window as NativeWindow).FortiaCaptureBridge;
}
function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join("");
}
function handler(native:NativeCaptureBridge){
 if(installed===native)return;
 installed=native;
 native.onmessage=(event)=>{
   if(typeof event.data!=="string")return;
   const match=/^([a-zA-Z0-9_-]{16,80}):(ready|denied)$/.exec(event.data);
   if(!match)return;
   pending.get(match[1])?.(match[2]==="ready");
 };
}
export async function requestNativeCapture(forceNative=false):Promise<CaptureLease>{
 const android=forceNative||(typeof navigator!=="undefined"&&navigator.userAgent.includes("FortiaAndroid/"));
 if(!android)return {release:()=>{}};
 const native=bridge();
 if(!native||typeof native.postMessage!=="function")throw Error("Mettez à jour l'application Fortia Hub et Android System WebView pour lire ce contenu protégé.");
 handler(native);
 const id=token();
 await new Promise<void>((resolve,reject)=>{
   const finish=(allowed:boolean)=>{
     clearTimeout(timer);pending.delete(id);
     if(allowed)resolve();else reject(Error("La protection de capture est indisponible. Rouvrez l'application ou effectuez la mise à jour."));
   };
   const timer=setTimeout(()=>finish(false),2500);
   pending.set(id,finish);
   try{native.postMessage("begin:"+id);}catch{finish(false);}
 });
 let released=false;
 return {release:()=>{
   if(released)return;released=true;
   // The caller has removed its video/canvas/iframe and revoked blobs.
   // Two animation frames let WebView submit that removal; native additionally
   // fences the visually committed state before it even considers releasing.
   try{requestAnimationFrame(()=>requestAnimationFrame(()=>{try{native.postMessage("end:"+id);}catch{}}));}catch{}
 }};
}
