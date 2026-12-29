"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowUpRight, Info, Smartphone, X, ShieldCheck} from "lucide-react";
import type {ProData} from "@/lib/data/professional";
import {professionalCanWithdraw} from "@/lib/data/professionalWorkspace";
import {mobileMoneyProviders,normalizeMobileMoneyNumber} from "@/lib/data/walletPayout";
import {apiWritePlatform} from "@/lib/services/platformWrite";
import s from "./Professional.module.css";
import { nativeDialogBack } from "../ui/AndroidPopup";
type DialogType="withdraw"|"destination"|"conditions";
export default function WalletActions({data,courseOnly,initialStore,initialOpen=false}:{data:ProData;courseOnly:boolean;initialStore?:string;initialOpen?:boolean}){
  const stores=data.stores.filter(store=>store.status==="active");
  const [mode,setMode]=useState<DialogType|null>(initialOpen?"withdraw":null);
  const [storeId,setStoreId]=useState(initialStore||stores[0]?.id||"");
  const store=stores.find(x=>x.id===storeId);
  const [editing,setEditing]=useState(false);
  const [provider,setProvider]=useState<string>(mobileMoneyProviders[0]);
  const [number,setNumber]=useState("");
  const [name,setName]=useState("");
  const [amount,setAmount]=useState("20");
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const [feedback,setFeedback]=useState("");
  const [ok,setOk]=useState(false);
  const [requestSent,setRequestSent]=useState(false);
  const [challengeId,setChallengeId]=useState("");
  const [otpCode,setOtpCode]=useState("");
  function resetOtp(){setChallengeId("");setOtpCode("");}
  const dialog=useRef<HTMLDialogElement>(null);
  const selected=store ?? (stores.length===1?stores[0]:undefined);
  const destination=selected?.destination;
  const numeric=Number(amount);
  const cents=Math.round(numeric*100);
  const validAmount=Number.isFinite(numeric)&&Number.isSafeInteger(cents)&&cents/100===numeric&&cents>=2000&&cents<=(selected?.available??0);
  const canWithdraw=!!selected&&data.withdrawalsEnabled===true&&professionalCanWithdraw(data,selected.id)&&!!destination&&!courseOnly;
  useEffect(()=>{
    const el=dialog.current;
    if(!mode||!el)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    if(!el.open)el.showModal();
    const stopBack=nativeDialogBack(el,close);
    return ()=>{stopBack();if(el.open)el.close();if(previous?.isConnected)previous.focus();};
  },[mode]);
  function open(next:DialogType){resetOtp();setRequestSent(false);setMode(next);setEditing(false);setFeedback("");setOk(false);setName("");setNumber("");}
  function close(){if(!inFlight.current)setMode(null);}
  function selectStore(id:string){resetOtp();setRequestSent(false);setStoreId(id);setEditing(false);setFeedback("");setOk(false);setName("");setNumber("");setAmount("20");}
  async function save(e:React.FormEvent){
    e.preventDefault();
    if(!selected||inFlight.current)return;
    const normalized=normalizeMobileMoneyNumber(number);
    setFeedback("");setOk(false);
    if(!normalized){setFeedback("Saisissez le numéro complet, avec son indicatif international.");return;}
    inFlight.current=true;setBusy(true);
    try{
      const result=await apiWritePlatform("configure-wallet-destination",{storeId:selected.id,provider,accountName:name.trim(),accountNumber:normalized});
      if(!result.success){setFeedback(result.error||"Enregistrement impossible. Réessayez.");return;}
      setNumber("");setName("");setEditing(false);setOk(true);setFeedback("Coordonnées enregistrées. Le numéro sera à vérifier avant tout versement.");
      window.dispatchEvent(new Event("fortia:wallet"));
    }finally{inFlight.current=false;setBusy(false);}
  }
  async function request(e:React.FormEvent){
    e.preventDefault();
    if(!canWithdraw||!selected||!destination||!validAmount||requestSent||inFlight.current||(challengeId&&!/^\d{6}$/.test(otpCode)))return;
    inFlight.current=true;setBusy(true);setFeedback("");setOk(false);
    try{
      const result=await apiWritePlatform("submit-payout",{storeId:selected.id,amountUsd:numeric,payoutRevision:destination.revision,...(challengeId?{phase:"confirm",challengeId,otpCode}:{phase:"request-code"})});
      if(!result.success){setFeedback(result.error||"Demande non confirmée. Actualisez votre portefeuille.");return;}
      if(!challengeId){if(!result.id){setFeedback("Code non confirmé. Réessayez.");return;}setChallengeId(result.id);setOtpCode("");setOk(true);setFeedback("Un code à 6 chiffres a été envoyé à votre adresse e-mail. Il expire dans 10 minutes.");return;}
      resetOtp();setRequestSent(true);setOk(true);setFeedback("Demande de retrait enregistrée. Aucun versement automatique n’a été déclenché.");
      window.dispatchEvent(new Event("fortia:wallet"));
      setEditing(false);
    }finally{inFlight.current=false;setBusy(false);}
  }
  const reason=courseOnly?"Les retraits de revenus de formation ne sont pas encore ouverts.":!stores.length?"Une boutique active est nécessaire pour le retrait.":!data.withdrawalsEnabled?"Les retraits réels sont désactivés pendant la phase de test.":!data.kyc?"Votre identité doit être vérifiée avant un retrait.":selected?.reconciliationRequired?"Les écritures de cette boutique doivent être rapprochées.":selected&&selected.available<2000?"Solde disponible inférieur au minimum de 20 USD.":null;
  return <>
    <div className={s.walletPrimaryActions}>
      <button type="button" className={s.withdrawMain} onClick={()=>open("withdraw")}><ArrowUpRight size={20}/> Retirer</button>
      <button type="button" className={s.destinationMain} onClick={()=>open("destination")}><Smartphone size={18}/> Mobile Money</button>
    </div>
    <button type="button" className={s.walletConditions} onClick={()=>open("conditions")}><Info size={15}/> Conditions de retrait</button>
    {mode&&<dialog ref={dialog} className={s.walletDialog} aria-labelledby="wallet-dialog-title" onCancel={e=>{e.preventDefault();close();}}>
      <div className={s.walletDialogTop}><h2 id="wallet-dialog-title">{mode==="conditions"?"Conditions de retrait":mode==="destination"?"Mon Mobile Money":"Demander un retrait"}</h2><button type="button" aria-label="Fermer" onClick={close} disabled={busy}><X size={22}/></button></div>
      {mode==="conditions"?<div className={s.walletDialogBody}>
        <p><ShieldCheck size={18}/> Seuls les revenus réels, libérés et rapprochés sont disponibles.</p>
        <ul><li>Boutique active et identité vérifiée.</li><li>Minimum : 20 USD, calculé dans la devise comptable.</li><li>Enregistrez un compte Mobile Money à votre nom. Sa validité et la disponibilité de l’opérateur doivent être confirmées avant le versement.</li><li>Le montant demandé ne peut dépasser le solde disponible ; les retenues, remboursements et demandes en cours sont pris en compte.</li><li>Confirmez chaque retrait avec le code à usage unique envoyé à votre adresse e-mail.</li><li>Les demandes sont examinées par l’administration. Aucun versement instantané, délai fixe ou taux de change n’est garanti.</li><li>Les paiements sandbox et montants historiques non rapprochés ne sont pas retirables. Les retraits de formation restent fermés.</li></ul>
        {!data.withdrawalsEnabled&&<p role="status">Mode test : versements réels désactivés.</p>}
        <button className={s.walletSubmit} type="button" onClick={close}>Compris</button>
      </div>:<div className={s.walletDialogBody}>
        {stores.length>1&&<label>Boutique<select value={selected?.id||""} onChange={e=>selectStore(e.target.value)} disabled={busy}><option value="">Choisir une boutique</option>{stores.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        {selected&&<><p className={s.walletStore}>{selected.name}</p>
          {destination&&!editing&&<div className={s.walletDestination}><Smartphone size={22}/><span><strong>{destination.provider}</strong><small>•••• {destination.lastFour} · Coordonnées enregistrées</small></span><button type="button" disabled={busy} onClick={()=>{resetOtp();setProvider(destination.provider);setEditing(true);setFeedback("");setOk(false);}}>Modifier</button></div>}
          {(!destination||editing)&&<form className={s.walletForm} onSubmit={save}>
            <p>Ajoutez votre compte Mobile Money avant de demander un retrait.</p>
            <label>Opérateur<select value={provider} onChange={e=>setProvider(e.target.value)} disabled={busy}>{mobileMoneyProviders.map(p=><option key={p}>{p}</option>)}</select></label>
            <label>Nom du titulaire<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name" disabled={busy}/></label>
            <label>Numéro Mobile Money<input required type="tel" autoComplete="tel" placeholder="+228 XX XX XX XX" value={number} onChange={e=>setNumber(e.target.value)} disabled={busy}/></label>
            <button type="submit" className={s.walletSubmit} disabled={busy}>{busy?"Enregistrement…":"Enregistrer le Mobile Money"}</button>
          </form>}
          {mode==="withdraw"&&destination&&!editing&&<form className={s.walletForm} onSubmit={request}>
            <label>Montant à retirer (USD)<input type="number" min="20" max={selected.available/100} step=".01" value={amount} onChange={e=>{resetOtp();setAmount(e.target.value);}} disabled={!canWithdraw||busy||!!challengeId||requestSent} required/></label>
            <small>Maximum disponible : {(selected.available/100).toFixed(2)} USD.</small>
            {challengeId&&<><label>Code de confirmation par e-mail<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otpCode} onChange={e=>setOtpCode(e.target.value.replace(/\D/g,""))} disabled={busy||requestSent} required/></label><small>Vérifiez votre e-mail, y compris les indésirables. Ne partagez jamais ce code.</small></>}
            <button type="submit" className={s.walletSubmit} disabled={!canWithdraw||!validAmount||busy||requestSent||(!!challengeId&&!/^\d{6}$/.test(otpCode))}>{busy?"Envoi…":challengeId?"Confirmer le retrait":"Envoyer le code par e-mail"}</button>
            {challengeId&&<button type="button" className={s.walletConditions} disabled={busy} onClick={()=>{resetOtp();setFeedback("");setOk(false);}}>Modifier le montant ou demander un nouveau code</button>}
          </form>}
        </>}
        {mode==="withdraw"&&reason&&<p className={s.walletNotice} role="status">{reason}</p>}
        {!selected&&!stores.length&&mode==="destination"&&<p>Vous devez disposer d’une boutique active.</p>}
        {feedback&&<p className={ok?s.walletSuccess:s.walletNotice} role="status">{feedback}</p>}
      </div>}
    </dialog>}
  </>;
}
