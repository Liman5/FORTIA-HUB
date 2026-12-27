"use client";
import {useEffect,useState} from "react";
import {formatDisplayUsd} from "@/lib/data/currency";
import {useDisplayMoneyConfig} from "@/lib/store/useDisplayCurrency";
import {useAppStore} from "@/lib/store/AppStore";
import s from "./Studio.module.css";
export function Earnings(){
 const {siteContent}=useAppStore();const money=useDisplayMoneyConfig(siteContent);
 const [rows,set]=useState<{id:string;title:string;amount:number;status:string}[]>(),[failed,warn]=useState(false);
 useEffect(()=>{fetch("/api/academy/earnings",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(v=>set(v.rows)).catch(()=>warn(true))},[]);
 if(!rows)return <p>{failed?"Revenus indisponibles":"Chargement…"}</p>;
 return <section className={s.studio}><h2>Revenus nets des nouvelles ventes</h2><div className={s.grid}>{Object.entries({"":"Total","pending:":"En attente",available:"Disponible",blocked:"Bloqué",refunded:"Remboursé"}).map(([state,title])=><article key={state}>{title}<strong>{formatDisplayUsd(rows.filter(r=>r.status.startsWith(state)).reduce((n,r)=>n+r.amount,0),money)}</strong></article>)}</div>
 <p>Le versement des commissions de formation n’est pas activé. Les retraits de boutique sont séparés.</p>
 {rows.filter(r=>r.status.startsWith("pending:")).map(r=><p key={r.id}>{r.title} · {formatDisplayUsd(r.amount,money)} · Disponible le {new Date(r.status.slice(8)).toLocaleString("fr-FR")}</p>)}</section>
}