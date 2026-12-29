"use client";

import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { CheckCircle2 } from "lucide-react";
import { androidPopupActive, nativeDialogBack } from "./ui/AndroidPopup";

interface SuccessConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message: string;
}

/**
 * Popup de confirmation de succès — affiché après l'enregistrement
 * d'informations (profil freelance/entreprise, formation, boutique, etc.).
 */
export const SuccessConfirmationModal: React.FC<SuccessConfirmationModalProps> = ({
  isOpen,
  onClose,
  title,
  message,
}) => {
  const [android, setAndroid] = React.useState(false);
  React.useEffect(() => { setAndroid(androidPopupActive()); }, []);
  if (android) return isOpen ? <AndroidSuccess onClose={onClose} title={title} message={message} /> : null;
  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-md"
            onClick={onClose}
          />

          {/* Popup */}
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="fixed inset-0 z-[101] flex items-center justify-center p-4 pointer-events-none"
          >
            <div className="pointer-events-auto w-full max-w-sm bg-[#011D46] border-2 border-emerald-400/40 rounded-3xl shadow-2xl p-6 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
              </div>
              <h3 className="text-lg font-black text-white">{title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{message}</p>
              <button
                onClick={onClose}
                className="w-full py-3 bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] font-black text-xs rounded-xl hover:brightness-110 transition flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                Compris
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};

function AndroidSuccess({onClose,title,message}: Omit<SuccessConfirmationModalProps,"isOpen">) {
  const ref=React.useRef<HTMLDialogElement>(null);
  const closeRef=React.useRef(onClose);
  closeRef.current=onClose;
  React.useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    if(!dialog.open)dialog.showModal();
    dialog.querySelector("button")?.focus({preventScroll:true});
    const stop=nativeDialogBack(dialog,()=>closeRef.current());
    return ()=>{
      stop();
      if(dialog.open)dialog.close();
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} className="fortia-android-popup" data-tone="success" aria-label={title} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{
    if(event.target!==event.currentTarget)return;
    const bounds=event.currentTarget.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)onClose();
  }}>
    <div className="fortia-android-popup-panel">
      <span className="fortia-android-popup-emblem" aria-hidden="true">✓</span>
      <h2>{title}</h2>
      <p>{message}</p>
      <div className="fortia-android-popup-actions"><button type="button" className="fortia-android-popup-primary" onClick={onClose}>Compris</button></div>
    </div>
  </dialog>;
}
