"use client";
import { Bell, ChevronRight, X } from "lucide-react";
import styles from "./NotificationCenter.module.css";

export function NotificationHeadsUp({title,message,onOpen,onDismiss}:{title:string;message:string;onOpen:()=>void;onDismiss:()=>void}){
  return <div className={styles.headsUp}>
    <button type="button" className={styles.headsUpAction} onClick={onOpen}>
      <span className={styles.headsUpIcon}><Bell size={20} aria-hidden="true"/></span>
      <span className={styles.headsUpContent} role="status"><small>FORTIA HUB</small><strong>{title}</strong><span>{message}</span></span>
      <ChevronRight size={17} aria-hidden="true" className={styles.headsUpArrow}/>
    </button>
    <button type="button" className={styles.headsUpDismiss} aria-label="Fermer la notification" onClick={onDismiss}><X size={19} aria-hidden="true"/></button>
  </div>;
}
