"use client";

// ============================================================
// FORTIA HUB — BOUTON « CONTACTER » (formateur d'une formation
// OU vendeur d'un produit numérique)
// ------------------------------------------------------------
// Ouvre (ou retrouve) la conversation privée dédiée au contenu.
// Aucun achat requis ; l'identité du destinataire est résolue
// côté serveur (jamais choisie par le client).
// ============================================================

import React, { useState } from "react";
import { MessageSquare, Loader2 } from "lucide-react";
import {
  openCourseConversation,
  openDirectConversation,
  openProductConversation,
} from "@/lib/services/messagingClient";

export function ContactInstructorButton({
  courseId,
  productId,
  userId,
  label,
  compact = false,
}: {
  courseId?: string;
  productId?: string;
  /** Discussion directe avec un membre (freelance, prestataire…). */
  userId?: string;
  label?: string;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isProduct = !!productId;
  const isDirect = !!userId && !isProduct && !courseId;

  const open = async () => {
    setBusy(true);
    setError("");
    const result = isDirect
      ? await openDirectConversation(String(userId))
      : isProduct
        ? await openProductConversation(String(productId))
        : await openCourseConversation(String(courseId || ""));
    setBusy(false);
    if (!result.success || !result.conversationId) {
      const message = result.error || "Messagerie indisponible.";
      // Session expirée / absente : on envoie vers la connexion.
      if (/authentif|session|401/i.test(message)) {
        window.location.href = "/login";
        return;
      }
      setError(message);
      return;
    }
    window.location.href = `/messages?c=${encodeURIComponent(result.conversationId)}`;
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D69E25]/40 text-[#D69E25] font-bold hover:bg-[#D69E25]/10 transition disabled:opacity-60 ${
          compact ? "px-3 py-2 text-[10px]" : "px-4 py-2.5 text-[11px]"
        }`}
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageSquare className="w-3.5 h-3.5" />}
        {label ||
          (isProduct ? "Contacter le vendeur" : isDirect ? "Contacter" : "Contacter le formateur")}
      </button>
      {error && <span className="text-[10px] text-red-300 font-semibold">{error}</span>}
    </span>
  );
}
