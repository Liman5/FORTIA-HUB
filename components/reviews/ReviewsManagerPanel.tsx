"use client";

// ============================================================
// FORTIA HUB — AVIS REÇUS (espace formateur / vendeur)
// ------------------------------------------------------------
// Le professionnel consulte tous les avis (y compris négatifs),
// filtre, et publie une réponse publique. Il ne peut jamais masquer
// ni supprimer un avis : seule la modération administrative agit.
// ============================================================

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Star } from "lucide-react";
import {
  fetchManageableReviews,
  replyToReviewApi,
  type ReviewItem,
} from "@/lib/services/reviewsClient";
import { ReviewCard } from "./ReviewUi";

export function ReviewsManagerPanel({ type }: { type: "course" | "product" }) {
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [ratingFilter, setRatingFilter] = useState("");
  const [targetFilter, setTargetFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchManageableReviews(type);
    setLoading(false);
    if (!result.success) {
      setError(result.error || "Avis indisponibles.");
      return;
    }
    setError("");
    setReviews(result.reviews);
    setTotal(result.total);
    setHiddenCount(result.hiddenCount);
  }, [type]);

  useEffect(() => {
    load();
  }, [load]);

  const targets = useMemo(() => {
    const map = new Map<string, string>();
    for (const review of reviews) {
      if (review.targetId) map.set(review.targetId, review.targetTitle || "Contenu");
    }
    return Array.from(map.entries());
  }, [reviews]);

  const visible = useMemo(
    () =>
      reviews.filter((review) => {
        if (ratingFilter && review.rating !== Number(ratingFilter)) return false;
        if (targetFilter && review.targetId !== targetFilter) return false;
        return true;
      }),
    [reviews, ratingFilter, targetFilter]
  );

  const replyLabel = type === "course" ? "Réponse du formateur" : "Réponse du vendeur";

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#011D46] border border-[#D69E25]/25 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-[#D69E25]">
              {type === "course" ? "Avis de mes formations" : "Avis de mes produits"}
            </h2>
            <p className="text-[11px] text-slate-400 font-medium mt-1">
              {total} avis · {hiddenCount} masqué{hiddenCount > 1 ? "s" : ""} par la modération
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value)}
              className="bg-[#021231] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white max-w-[220px]"
            >
              <option value="">Tous les contenus</option>
              {targets.map(([id, title]) => (
                <option key={id} value={id}>{title}</option>
              ))}
            </select>
            <select
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="bg-[#021231] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white"
            >
              <option value="">Toutes les notes</option>
              {[5, 4, 3, 2, 1].map((star) => (
                <option key={star} value={star}>{star} étoile{star > 1 ? "s" : ""}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-[10px] text-slate-500 font-medium leading-relaxed flex items-start gap-1.5">
          <Star className="w-3 h-3 text-[#D69E25] mt-0.5 shrink-0" />
          Vous pouvez répondre publiquement à chaque avis, y compris négatif. Un avis ne peut
          être masqué ou supprimé que par un administrateur (modération), jamais par le vendeur
          ou le formateur.
        </p>
      </div>

      {error && (
        <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
          {error}
        </p>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement des avis…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl bg-[#011D46] border border-slate-700/60 p-8 text-center">
          <p className="text-sm font-black text-white">Aucun avis à afficher</p>
          <p className="text-[11px] text-slate-400 mt-1">
            Seuls les acheteurs vérifiés peuvent publier un avis sur vos contenus.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((review) => (
            <div key={review.id} className="space-y-1.5">
              <p className="text-[10px] font-bold text-slate-400 px-1">
                {review.targetTitle || "Contenu"}
                {review.mine ? "" : ""}
                {review.rating <= 2 ? " · avis négatif" : ""}
              </p>
              <ReviewCard
                review={review}
                type={type}
                replyLabel={replyLabel}
                onReply={async (reply) => {
                  const result = await replyToReviewApi(review.id, type, reply);
                  if (result.success) load();
                  return result;
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
