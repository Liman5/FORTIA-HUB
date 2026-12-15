"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, PenSquare } from "lucide-react";
import {
  fetchReviewEligibility, fetchReviews,
  type EligibilityPayload, type ReviewItem, type ReviewStatsPayload,
} from "@/lib/services/reviewsClient";
import { ReviewCard, ReviewForm, StarRating, StatsBars } from "./ReviewUi";

type Filter = "all" | "positive" | "mixed" | "negative";
type Sort = "recent" | "highest" | "lowest";
const PAGE_SIZE = 10;
const FILTERS: Array<[Filter, string]> = [
  ["all", "Tous les avis"],
  ["positive", "Positifs (4-5★)"],
  ["mixed", "Mitigés (3★)"],
  ["negative", "Négatifs (1-2★)"],
];

export function ReviewsPage({ type, targetId }: { type: "course" | "product"; targetId: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [stars, setStars] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort>("recent");
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [stats, setStats] = useState<ReviewStatsPayload | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityPayload | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState("");

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true);
    const result = await fetchReviews({ type, targetId, filter, stars, sort, limit: PAGE_SIZE, offset });
    if (!result.success) setError(result.error || "Avis indisponibles.");
    else {
      setError(""); setStats(result.stats || null); setTotal(result.total); setHasMore(result.hasMore);
      setReviews((current) => (append ? [...current, ...result.reviews] : result.reviews));
    }
    setLoadingMore(false); setLoading(false);
  }, [type, targetId, filter, stars, sort]);

  useEffect(() => { loadPage(0, false); }, [loadPage]);
  useEffect(() => { fetchReviewEligibility(type, targetId).then(setEligibility); }, [type, targetId]);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link href="/library" className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400 hover:text-[#D69E25] transition">
          <ArrowLeft className="w-3.5 h-3.5" /> Retour
        </Link>
        {eligibility?.canReview && (
          <button type="button" onClick={() => setFormOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] font-black text-[11px] hover:bg-amber-400 transition">
            <PenSquare className="w-3.5 h-3.5" />
            {eligibility.myReview ? "Modifier mon avis" : "Donner mon avis"}
          </button>
        )}
      </div>

      <header className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-black text-white">Notes et avis</h1>
        {eligibility?.targetTitle && <p className="text-xs text-slate-400 font-semibold">{eligibility.targetTitle}</p>}
      </header>

      {formOpen && eligibility?.canReview && (
        <ReviewForm type={type} targetId={targetId} existing={eligibility.myReview}
          onDone={() => { setFormOpen(false); loadPage(0, false); }} />
      )}

      <section className="rounded-3xl bg-[#011D46] border border-[#D69E25]/25 p-5">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-4xl font-black text-[#D69E25] leading-none">{(stats?.average || 0).toFixed(1).replace(".", ",")}</span>
              <span className="text-xs font-bold text-slate-400">/ 5</span>
            </div>
            <div className="mt-1.5"><StarRating value={stats?.average || 0} size={14} /></div>
            <p className="text-[10px] text-slate-500 font-bold mt-1">{stats?.total || 0} avis</p>
          </div>
          <div className="flex-1 min-w-[220px] rounded-2xl bg-[#021231] border border-slate-700/60 p-3">
            {stats ? <StatsBars stats={stats} /> : <p className="text-[11px] text-slate-500">—</p>}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => { setFilter(key); setStars(null); }}
            className={`px-3 py-2 rounded-xl border text-[11px] font-bold transition ${
              filter === key && !stars
                ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]"
                : "bg-[#011D46] border-slate-700 text-slate-300 hover:border-[#D69E25]/50"
            }`}>
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 justify-between">
        <select value={stars || ""} onChange={(e) => setStars(e.target.value ? Number(e.target.value) : null)}
          className="bg-[#011D46] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white">
          <option value="">Toutes les étoiles</option>
          {[5, 4, 3, 2, 1].map((star) => (
            <option key={star} value={star}>{star} étoile{star > 1 ? "s" : ""}</option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}
          className="bg-[#011D46] border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white">
          <option value="recent">Plus récents</option>
          <option value="highest">Mieux notés</option>
          <option value="lowest">Moins bien notés</option>
        </select>
      </div>
      {error && (
        <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
          {error}
        </p>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" />
          Chargement des avis…
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-3xl bg-[#011D46] border border-slate-700/60 p-8 text-center space-y-1.5">
          <p className="text-sm font-black text-white">Aucun avis pour le moment.</p>
          <p className="text-[11px] text-slate-400">
            {total === 0
              ? "Seuls les acheteurs vérifiés peuvent publier un avis."
              : "Aucun avis ne correspond à ce filtre."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => (
            <ReviewCard key={review.id} review={review} type={type} />
          ))}
          {hasMore && (
            <button
              type="button"
              onClick={() => loadPage(reviews.length, true)}
              disabled={loadingMore}
              className="w-full py-3 rounded-xl border border-[#D69E25]/40 text-[#D69E25] font-black text-[11px] hover:bg-[#D69E25]/10 transition disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Voir plus d'avis
            </button>
          )}
        </div>
      )}

    </div>
  );
}
