"use client";
import { useState } from "react";
export function AccountPasswordChange(){
 const [open,setOpen]=useState(false),[currentPassword,setCurrent]=useState(""),[password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[emailOtp,setOtp]=useState(""),[sent,setSent]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 async function request(action:"send-security-email"|"change-password"){
  setMessage("");setBusy(true);
  try {
   if(action==="change-password"&&(password!==confirm||!/^\d{6}$/.test(emailOtp))){setMessage("Confirmez votre mot de passe et saisissez le code e-mail.");return;}
   const response=await fetch("/api/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(action==="send-security-email"?{action,purpose:"change-password"}:{action,currentPassword,password,emailOtp})});
   const data=await response.json();
   if(!response.ok){setMessage(data.error||"Opération impossible.");return;}
   if(action==="send-security-email"){setSent(true);setOtp("");setMessage("Code envoyé à votre adresse e-mail.");}
   else {setCurrent("");setPassword("");setConfirm("");setOtp("");window.location.assign("/login");}
  }catch{setMessage("Connexion indisponible.");}finally{setBusy(false);}
 }
 const style="block w-full bg-[var(--surface,#fff)] border border-slate-300 rounded-xl px-3 py-2 mt-1";
 return <section className="rounded-2xl border border-slate-300 p-4 space-y-3">
 <button type="button" className="font-semibold text-sm w-full text-left" onClick={()=>{setOpen(!open);setCurrent("");setPassword("");setConfirm("");setOtp("");setSent(false);setMessage("");}}>Modifier mon mot de passe</button>
 {open&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void request("change-password");}}>
 <label className="block text-sm">Mot de passe actuel<input className={style} required type="password" autoComplete="current-password" value={currentPassword} onChange={e=>setCurrent(e.target.value)}/></label>
 <label className="block text-sm">Nouveau mot de passe<input className={style} required minLength={10} maxLength={72} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <p className="text-xs opacity-70">Au moins 10 caractères, une majuscule, un chiffre et un symbole.</p>
 <label className="block text-sm">Confirmer le nouveau mot de passe<input className={style} required type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
 <button type="button" className="bg-[#D69E25] text-[#021231] rounded-xl px-3 py-2 font-semibold" disabled={busy} onClick={()=>void request("send-security-email")}>{sent?"Renvoyer le code":"Envoyer le code par e-mail"}</button>
 {sent&&<label className="block text-sm">Code reçu par e-mail<input required className={style} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={emailOtp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))}/></label>}
 {message&&<p role="status" className="text-sm">{message}</p>}
 <button className="bg-[#0b2240] text-white rounded-xl px-3 py-2 disabled:opacity-50" disabled={busy||!sent||emailOtp.length!==6} type="submit">Confirmer et fermer mes sessions</button>
 </form>}
 </section>
}
