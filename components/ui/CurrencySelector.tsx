"use client";
import { useEffect, useId, useRef } from "react";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import { DISPLAY_CURRENCIES, DISPLAY_FX_REFERENCE_DATE, type DisplayCurrency } from "@/lib/data/currency";
import { Coins, Info, X } from "lucide-react";
import styles from "./CurrencySelector.module.css";
import { nativeDialogBack } from "./AndroidPopup";

export function CurrencySelector({ className = "" }: { className?: string }) {
  const { currency, setCurrency } = useDisplayCurrency();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const infoRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(()=>{const dialog=dialogRef.current;if(dialog)return nativeDialogBack(dialog,()=>dialog.close());},[]);
  const openInfo = () => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      closeRef.current?.focus();
    }
  };
  const closeInfo = () => dialogRef.current?.close();

  return <div className={className}>
    <div className={styles.heading}>
      <label htmlFor={id + "-select"} className={styles.label}>
        <Coins size={18} aria-hidden="true" /> Devise d'affichage
      </label>
      <button ref={infoRef} type="button" className={styles.info} onClick={openInfo}
        aria-label="Informations sur les taux" title="Informations sur les taux"
        aria-haspopup="dialog" aria-controls={id + "-dialog"}>
        <Info size={17} aria-hidden="true" />
      </button>
    </div>
    <select id={id + "-select"} value={currency}
      onChange={event => setCurrency(event.currentTarget.value as DisplayCurrency)}
      className="w-full rounded-xl border border-current/20 bg-transparent px-3 py-2 text-sm"
    >
      {DISPLAY_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
    </select>
    <dialog id={id + "-dialog"} ref={dialogRef} className={styles.dialog}
      aria-labelledby={id + "-title"} aria-describedby={id + "-description"}
      onClose={() => infoRef.current?.focus()}
      onClick={event => { if (event.target === event.currentTarget) closeInfo(); }}>
      <div className={styles.panel}>
        <div className={styles.dialogHeading}>
          <span className={styles.emblem}><Info size={21} aria-hidden="true" /></span>
          <h2 id={id + "-title"}>Informations sur les taux</h2>
          <button type="button" ref={closeRef} className={styles.close} onClick={closeInfo} aria-label="Fermer les informations">
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <p id={id + "-description"}>Les taux de change varient. Les montants convertis sont indicatifs ; votre devise d'affichage ne modifie ni les paiements ni les prix enregistrés.</p>
        <div className={styles.reference}>
          <strong>{DISPLAY_CURRENCIES.find(c => c.code === currency)?.label}</strong>
          {currency === "XOF" ? <p>Taux FCFA configuré par Fortia Hub.</p>
            : currency === "USD" ? <p>Montants de référence en USD, sans conversion.</p>
            : <p>Référence du {DISPLAY_FX_REFERENCE_DATE} : {currency === "NGN" ? "Banque centrale du Nigeria (CBN)" : "Banque centrale européenne (BCE)"}. Non actualisée en temps réel.</p>}
        </div>
        <p className={styles.note}>Cette préférence est conservée sur cet appareil.</p>
        <button type="button" className={styles.done} onClick={closeInfo}>Compris</button>
      </div>
    </dialog>
  </div>;
}
