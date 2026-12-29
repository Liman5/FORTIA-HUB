"use client";
import React from "react";
import { LogOut, ShieldCheck, X } from "lucide-react";
import { nativeDialogBack } from "../ui/AndroidPopup";
import styles from "./LogoutConfirmDialog.module.css";

export const logoutConfirmationEvent = "fortia:logout-confirmation";
export function requestLogoutConfirmation() {
  window.dispatchEvent(new Event(logoutConfirmationEvent));
}

export function LogoutConfirmDialog({ onCancel, onConfirm }: { onCancel:()=>void; onConfirm:()=>void }) {
  const dialog=React.useRef<HTMLDialogElement>(null);
  const cancelButton=React.useRef<HTMLButtonElement>(null);
  React.useEffect(()=>{
    const element=dialog.current;
    const previouslyFocused=document.activeElement instanceof HTMLElement ? document.activeElement:null;
    if(!element)return;
    if(!element.open)element.showModal();
    cancelButton.current?.focus();
    const stopBack=nativeDialogBack(element,onCancel);
    return ()=>{
      stopBack();
      if(element.open)element.close();
      if(previouslyFocused?.isConnected)previouslyFocused.focus();
    };
  },[]);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="logout-title" aria-describedby="logout-description" onCancel={event=>{event.preventDefault();onCancel();}}>
      <div className={styles.panel}>
        <button className={styles.close} type="button" onClick={onCancel} aria-label="Fermer la confirmation"><X size={20} aria-hidden="true"/></button>
        <div className={styles.emblem} aria-hidden="true">
          <span><LogOut size={34} strokeWidth={1.7}/></span>
        </div>
        <p className={styles.eyebrow}>FORTIA HUB</p>
        <h2 id="logout-title">Se déconnecter&nbsp;?</h2>
        <p id="logout-description" className={styles.description}>Votre session va se terminer. Vous pourrez vous reconnecter à tout moment.</p>
        <div className={styles.reassurance}>
          <ShieldCheck aria-hidden="true" size={20}/>
          <span><strong>À très bientôt !</strong><small>Retrouvez vos formations et vos achats lors de votre prochaine visite.</small></span>
        </div>
        <div className={styles.actions}>
          <button ref={cancelButton} className={styles.cancel} type="button" onClick={onCancel}>Rester connecté</button>
          <button className={styles.confirm} type="button" onClick={onConfirm}><LogOut size={17} aria-hidden="true"/> Se déconnecter</button>
        </div>
      </div>
    </dialog>
  );
}
