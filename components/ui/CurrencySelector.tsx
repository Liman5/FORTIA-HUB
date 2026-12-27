"use client";

import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import type { DisplayCurrency } from "@/lib/data/currency";

export function CurrencySelector({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const { currency, setCurrency } = useDisplayCurrency();
  return <label className={className}>
    {!compact && <span className="block font-bold text-sm mb-2">Devise d’affichage</span>}
    <select
      aria-label="Devise d’affichage"
      title="Devise d’affichage (sans changer la devise de paiement)"
      value={currency}
      onChange={event => setCurrency(event.currentTarget.value as DisplayCurrency)}
      className={compact ? "h-[39px] rounded-lg border border-[#405f81] bg-[#173454] px-1 text-[11px] font-semibold text-[#f5f7fc]" : "w-full rounded-xl border border-current/20 bg-transparent px-3 py-2 text-sm"}
    >
      <option value="XOF">{compact ? "FCFA" : "Franc CFA (XOF / FCFA)"}</option>
      <option value="USD">{compact ? "USD" : "Dollar américain (USD)"}</option>
    </select>
    {!compact && <small className="block mt-2 text-xs opacity-75">Cette préférence est conservée sur cet appareil. Les prix et paiements réels ne sont pas modifiés.</small>}
  </label>;
}
