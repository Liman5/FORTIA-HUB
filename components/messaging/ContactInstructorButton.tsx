"use client";

// ============================================================
// FORTIA HUB — BOUTON « CONTACTER LE FORMATEUR »
// ------------------------------------------------------------
// Ouvre (ou retrouve) la conversation pédagogique de la formation.
// L'autorisation réelle (achat vérifié) est vérifiée côté serveur.
// ============================================================

import React, { useState } from "react";
import { MessageSquare, Loader2 } from "lucide-react";
import { openCourseConversation } from "@/lib/services/messagingClient";

export function ContactInstructorButton({
  courseId,
  label = "Contacter le formateur",
  compact = false,
}: {
  courseId: string;
  label?: string;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = async () => {
    setBusy(true);
    setError("");
    const result = await openCourseConversation(courseId);
    setBusy(false);
    if (!result.success || !result.conversationId) {
      setError(result.error || "Messagerie indisponible.");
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
        {label}
      </button>
      {error && <span className="text-[10px] text-red-300 font-semibold">{error}</span>}
    </span>
  );
}
