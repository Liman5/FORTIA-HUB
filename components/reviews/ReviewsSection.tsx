"use client";

// ============================================================
// FORTIA HUB — SECTION COMPACTE « NOTES ET AVIS »
// ------------------------------------------------------------
// Affichée sur les fiches formation / produit : moyenne réelle,
// répartition, 2 avis maximum, accès à la page complète et au
// formulaire (uniquement pour les acheteurs vérifiés).
// ============================================================

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Star, PenSquare } from "lucide-react";
import {
  fetchReviewEligibility,
  fetchReviews,
  type EligibilityPayload,
  type ReviewItem,
  type ReviewStatsPayload,
} from "@/lib/services/reviewsClient";
import { ReviewCard, ReviewForm, StarRating, StatsBars } from "./ReviewUi";

export function ReviewsSection({
  type,
  targetId,
}: {
  type: "course" | "product";
  targetId: string;
}) {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<ReviewStatsPayload | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [eligibility, setEligibility] = useState<EligibilityPayload | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [listResult, eligibilityResult] = await Promise.all([
      fetchReviews({ type, targetId, limit: 2, offset: 0 }),
      fetchReviewEligibility(type, targetId),
    ]);
    setStats(listResult.stats || null);
    setReviews(listResult.reviews.slice(0, 2));
    setEligibility(eligibilityResult);
    setLoading(false);
  }, [type, targetId]);

  useEffect(() => {
    load();
  }, [load]);

  const total = stats?.total || 0;
  const hrefAll = `/reviews/${type}/${targetId}`;

  return (
    <section className="rounded-3xl bg-[#011D46] border border-[#D69E25]/25 p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-black uppercase tracking-wider text-[#D69E25]">Notes et avis</h2>
        <Link href={hrefAll} className="text-[11px] font-bold text-slate-400 hover:text-[#D69E25] transition">
          Voir tous les avis →
        </Link>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
          <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" />
          Chargement des avis…
        </div>
      ) : total === 0 ? (
        <div className="rounded-2xl bg-[#021231] border border-slate-700/60 p-5 text-center space-y-1.5">
          <p className="text-xs font-bold text-slate-200">Aucun avis pour le moment.</p>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Les avis proviennent uniquement d'acheteurs vérifiés de ce contenu.
          </p>
        </div>
      ) : (
        <>
          <div className="grid sm:grid-cols-[150px_minmax(0,1fr)] gap-4 items-center">
            <div className="text-center sm:text-left">
              <div className="flex items-baseline justify-center sm:justify-start gap-1.5">
                <span className="text-4xl font-black text-[#D69E25] leading-none">
                  {(stats?.average || 0).toFixed(1).replace(".", ",")}
                </span>
                <span className="text-xs font-bold text-slate-400">/ 5</span>
              </div>
              <div className="mt-1.5">
                <StarRating value={stats?.average || 0} size={14} />
              </div>
              <p className="text-[10px] text-slate-500 font-bold mt-1">
                {total} avis vérifié{total > 1 ? "s" : ""}
              </p>
            </div>
            <div className="rounded-2xl bg-[#021231] border border-slate-700/60 p-3">
              {stats && <StatsBars stats={stats} />}
            </div>
          </div>

          <div className="space-y-2.5">
            {reviews.map((review) => (
              <ReviewCard key={review.id} review={review} type={type} />
            ))}
          </div>
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {eligibility?.canReview && (
          <button
            type="button"
            onClick={() => setFormOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] font-black text-[11px] hover:bg-amber-400 transition"
          >
            <PenSquare className="w-3.5 h-3.5" />
            {eligibility.myReview ? "Modifier mon avis" : "Donner mon avis"}
          </button>
        )}
        {total > 0 && (
          <Link
            href={hrefAll}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#D69E25]/40 text-[#D69E25] font-black text-[11px] hover:bg-[#D69E25]/10 transition"
          >
            <Star className="w-3.5 h-3.5" />
            Voir tous les avis ({total})
          </Link>
        )}
      </div>

      {formOpen && eligibility?.canReview && (
        <ReviewForm
          type={type}
          targetId={targetId}
          existing={eligibility.myReview}
          onDone={() => {
            setFormOpen(false);
            load();
          }}
        />
      )}
    </section>
  );
}
