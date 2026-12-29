"use client";

// ============================================================
// FORTIA HUB — COMPOSANTS D'AVIS (étoiles, formulaire, carte)
// ------------------------------------------------------------
// Identité visuelle : bleu marine #011D46 / #021231, doré #D69E25,
// bordures fines, pas de dégradés excessifs. Texte brut uniquement
// (aucun HTML injecté depuis un avis).
// ============================================================

import React, { useEffect, useRef, useState } from "react";
import { Star, ShieldCheck, Flag, MessageSquare, Trash2, Send, Loader2 } from "lucide-react";
import { confirmAndroidPopup } from "../ui/AndroidPopup";
import type { ReviewItem, ReviewStatsPayload } from "@/lib/services/reviewsClient";

export const RATING_LABELS: Record<number, string> = {
  1: "Très insatisfait",
  2: "Insatisfait",
  3: "Moyen",
  4: "Satisfait",
  5: "Très satisfait",
};

/** Étoiles en lecture seule (1 à 5). */
export function StarRating({ value, size = 14 }: { value: number; size?: number }) {
  const rounded = Math.round(Number(value) || 0);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} sur 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          style={{ width: size, height: size }}
          className={star <= rounded ? "text-[#D69E25] fill-[#D69E25]" : "text-slate-600"}
        />
      ))}
    </span>
  );
}

/** Sélecteur interactif d'étoiles (1 à 5). */
export function StarPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const [hover, setHover] = useState(0);
  const active = hover || value;
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            aria-label={`${star} étoile${star > 1 ? "s" : ""} — ${RATING_LABELS[star]}`}
            onMouseEnter={() => setHover(star)}
            onClick={() => onChange(star)}
            className="p-0.5 rounded transition hover:scale-110"
          >
            <Star
              className={`w-7 h-7 ${star <= active ? "text-[#D69E25] fill-[#D69E25]" : "text-slate-600"}`}
            />
          </button>
        ))}
      </div>
      <span className="text-[11px] font-bold text-slate-300">
        {active ? RATING_LABELS[active] : "Choisissez une note"}
      </span>
    </div>
  );
}

/** Répartition des notes (barres) + pourcentages positifs / mitigés / négatifs. */
export function StatsBars({ stats }: { stats: ReviewStatsPayload }) {
  const total = stats.total || 0;
  return (
    <div className="space-y-3">
      {[5, 4, 3, 2, 1].map((star) => {
        const count = Number(stats.distribution?.[String(star) as "1" | "2" | "3" | "4" | "5"] || 0);
        const percent = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <div key={star} className="flex items-center gap-2.5 text-[11px]">
            <span className="w-3 text-slate-400 font-bold text-right">{star}</span>
            <Star className="w-3 h-3 text-[#D69E25] fill-[#D69E25] shrink-0" />
            <div className="flex-1 h-1.5 rounded-full bg-slate-700/70 overflow-hidden">
              <div className="h-full bg-[#D69E25] rounded-full" style={{ width: `${percent}%` }} />
            </div>
            <span className="w-8 text-right text-slate-400 font-semibold">{count}</span>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2 pt-1 text-[10px] font-bold">
        <span className="px-2 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
          Positifs {stats.percentages?.positive ?? 0}%
        </span>
        <span className="px-2 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300">
          Mitigés {stats.percentages?.mixed ?? 0}%
        </span>
        <span className="px-2 py-1 rounded-full bg-red-500/10 border border-red-500/30 text-red-300">
          Négatifs {stats.percentages?.negative ?? 0}%
        </span>
      </div>
    </div>
  );
}

/** Formulaire de publication / modification d'un avis (acheteur vérifié). */
export function ReviewForm({
  type,
  targetId,
  existing,
  onDone,
}: {
  type: "course" | "product";
  targetId: string;
  existing?: ReviewItem | null;
  onDone: () => void;
}) {
  const [rating, setRating] = useState(existing?.rating || 0);
  const [comment, setComment] = useState(existing?.comment || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const removing=useRef(false);
  const lifetime=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();lifetime.current=c;return()=>c.abort();},[type,targetId,existing?.id]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (rating < 1) {
      setError("Choisissez une note de 1 à 5 étoiles.");
      return;
    }
    if (comment.trim().length < 2) {
      setError("Merci d'écrire un commentaire (2 caractères minimum).");
      return;
    }
    setBusy(true);
    const { submitReview } = await import("@/lib/services/reviewsClient");
    const result = await submitReview({ type, targetId, rating, comment: comment.trim() });
    setBusy(false);
    if (!result.success) {
      setError(result.error || "Publication impossible.");
      return;
    }
    setSuccess(existing ? "Votre avis a été mis à jour." : "Merci ! Votre avis est publié.");
    window.setTimeout(onDone, 600);
  };

  const remove = async () => {
    if (!existing||busy||removing.current) return;
    removing.current=true;
    if (!await confirmAndroidPopup({title:"Supprimer votre avis ?",message:"Supprimer définitivement votre avis ?",tone:"danger",confirmLabel:"Supprimer",signal:lifetime.current?.signal})) {removing.current=false;return;}
    setBusy(true);
    setError("");
    const { deleteMyReview } = await import("@/lib/services/reviewsClient");
    const result = await deleteMyReview(existing.id, type);
    removing.current=false;
    setBusy(false);
    if (!result.success) {
      setError(result.error || "Suppression impossible.");
      return;
    }
    onDone();
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl bg-[#011D46] border border-[#D69E25]/30 p-4 space-y-3"
    >
      <p className="text-[11px] font-black uppercase tracking-wider text-[#D69E25]">
        {existing ? "Modifier mon avis" : "Donner mon avis"}
      </p>

      <StarPicker value={rating} onChange={setRating} />

      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Partagez votre expérience (points forts, points à améliorer…)"
        className="w-full bg-[#021231] border border-slate-700 rounded-xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#D69E25] resize-y"
      />

      {error && (
        <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
          {error}
        </p>
      )}
      {success && (
        <p className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">
          {success}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] font-black text-[11px] hover:bg-amber-400 transition disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          {existing ? "Mettre à jour" : "Publier mon avis"}
        </button>
        {existing && (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-red-500/40 text-red-300 font-bold text-[11px] hover:bg-red-500/10 transition disabled:opacity-60"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Supprimer
          </button>
        )}
      </div>
    </form>
  );
}

/** Carte d'un avis public (infos minimales, jamais email/téléphone). */
export function ReviewCard({
  review,
  type,
  replyLabel = "Réponse du formateur",
  onReply,
}: {
  review: ReviewItem;
  type: "course" | "product";
  replyLabel?: string;
  onReply?: (reply: string) => Promise<{ success: boolean; error?: string }>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("inappropriate");
  const [reportNote, setReportNote] = useState("");
  const [reportMsg, setReportMsg] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState(review.reply || "");
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyMsg, setReplyMsg] = useState("");

  const comment = review.comment || "";
  const isLong = comment.length > 280;
  const dateLabel = new Date(review.createdAt).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const sendReport = async () => {
    const { reportReviewApi } = await import("@/lib/services/reviewsClient");
    const result = await reportReviewApi(review.id, type, reportReason, reportNote.trim());
    setReportMsg(result.success ? "Signalement transmis." : result.error || "Signalement impossible.");
    if (result.success) setReportOpen(false);
  };

  const sendReply = async () => {
    if (!onReply) return;
    setReplyBusy(true);
    const result = await onReply(replyText.trim());
    setReplyBusy(false);
    setReplyMsg(result.success ? "Réponse publiée." : result.error || "Réponse impossible.");
    if (result.success) setReplyOpen(false);
  };

  return (
    <article className="rounded-2xl bg-[#011D46] border border-slate-700/60 p-4 space-y-2.5">
      <div className="flex items-start gap-3">
        {review.user.avatar ? (
          <img src={review.user.avatar} alt="" className="w-9 h-9 rounded-full object-cover border border-slate-700" />
        ) : (
          <span className="w-9 h-9 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black shrink-0">
            {(review.user.name || "M").slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-black text-white">{review.user.name}</span>
            {review.verified && (
              <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2 py-0.5">
                <ShieldCheck className="w-2.5 h-2.5" />
                Achat vérifié
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <StarRating value={review.rating} size={12} />
            <span className="text-[10px] text-slate-500 font-semibold">{dateLabel}</span>
          </div>
        </div>
        {!review.mine && (
          <button
            type="button"
            onClick={() => setReportOpen((open) => !open)}
            className="text-slate-500 hover:text-red-300 transition shrink-0"
            title="Signaler cet avis"
          >
            <Flag className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
        {isLong && !expanded ? `${comment.slice(0, 280)}…` : comment}
      </p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          className="text-[11px] font-bold text-[#D69E25] hover:underline"
        >
          {expanded ? "Réduire" : "Lire la suite"}
        </button>
      )}

      {review.reply && (
        <div className="rounded-xl bg-[#021231] border border-[#D69E25]/25 p-3 space-y-1">
          <p className="text-[10px] font-black uppercase tracking-wider text-[#D69E25]">{replyLabel}</p>
          <p className="text-[11px] text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
            {review.reply}
          </p>
        </div>
      )}
      {reportMsg && <p className="text-[10px] font-semibold text-slate-400">{reportMsg}</p>}
      {reportOpen && (
        <div className="rounded-xl bg-[#021231] border border-red-500/30 p-3 space-y-2">
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="w-full bg-[#011D46] border border-slate-700 rounded-lg p-2 text-[11px] text-white"
          >
            <option value="inappropriate">Contenu inapproprié</option>
            <option value="spam">Spam / publicité</option>
            <option value="fake">Faux avis / fraude</option>
            <option value="insult">Insultes / harcèlement</option>
            <option value="other">Autre</option>
          </select>
          <input
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            placeholder="Précision (optionnel)"
            className="w-full bg-[#011D46] border border-slate-700 rounded-lg p-2 text-[11px] text-white placeholder-slate-500"
          />
          <button
            type="button"
            onClick={sendReport}
            className="px-3 py-2 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 font-black text-[10px] hover:bg-red-500/30 transition"
          >
            Envoyer le signalement
          </button>
        </div>
      )}
      {onReply && (
        <div className="pt-1">
          {replyOpen ? (
            <div className="space-y-2">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                rows={2}
                maxLength={1500}
                placeholder="Votre réponse publique…"
                className="w-full bg-[#021231] border border-slate-700 rounded-xl p-2.5 text-[11px] text-white"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={sendReply}
                  disabled={replyBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D69E25] text-[#021231] font-black text-[10px] disabled:opacity-60"
                >
                  <MessageSquare className="w-3 h-3" />
                  {review.reply ? "Modifier la réponse" : "Publier la réponse"}
                </button>
                <button
                  type="button"
                  onClick={() => setReplyOpen(false)}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-slate-400 font-bold text-[10px]"
                >
                  Fermer
                </button>
              </div>
              {replyMsg && <p className="text-[10px] text-slate-400">{replyMsg}</p>}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setReplyOpen(true)}
              className="text-[10px] font-bold text-[#D69E25] hover:underline"
            >
              {review.reply ? "Modifier ma réponse" : "Répondre publiquement"}
            </button>
          )}
        </div>
      )}

    </article>
  );
}


