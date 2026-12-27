"use client";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import { DISPLAY_CURRENCIES, DISPLAY_FX_REFERENCE_DATE, type DisplayCurrency } from "@/lib/data/currency";
import { Coins } from "lucide-react";
export function CurrencySelector({ className = "" }: { className?: string }) {
  const { currency, setCurrency } = useDisplayCurrency();
  return <div className={className}>
    <label className="block">
      <span className="flex items-center gap-2 font-bold text-sm mb-2"><Coins size={18} aria-hidden="true" /> Devise d'affichage</span>
      <select aria-label="Devise d'affichage" value={currency}
        onChange={event => setCurrency(event.currentTarget.value as DisplayCurrency)}
        className="w-full rounded-xl border border-current/20 bg-transparent px-3 py-2 text-sm"
      >
        {DISPLAY_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
      </select>
    </label>
    <small className="block mt-2 text-xs opacity-75">
      Préférence conservée sur cet appareil. Les prix et paiements réels restent inchangés.
      {currency !== "XOF" && currency !== "USD" && <> Taux indicatif du {DISPLAY_FX_REFERENCE_DATE}, source {currency === "NGN" ? "Banque centrale du Nigeria (CBN)" : "Banque centrale européenne (BCE)"} ; non actualisé en temps réel.</>}
    </small>
  </div>;
}
