"use client";

// FORTIA HUB — MODÉRATION DES AVIS ET SIGNALEMENTS (admin)

import React, { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, ShieldAlert, EyeOff, RotateCcw, Trash2, CheckCircle2, XCircle } from "lucide-react";
import {
  fetchModerationReports, reviewModerationAction, type ModerationReport,
} from "@/lib/services/reviewsClient";

export function AdminReviewsPanel() {
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [statusView, setStatusView] = useState<"open" | "all">("open");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchModerationReports(statusView);
    setLoading(false);
    if (!result.success) { setError(result.error || "Signalements indisponibles."); return; }
    setError("");
    setReports(result.reports);
  }, [statusView]);

  useEffect(() => { load(); }, [load]);

  const act = async (report: ModerationReport, body: Record<string, unknown>, okMessage: string) => {
    setBusyId(report.id);
    setNotice("");
    const result = await reviewModerationAction(body);
    setBusyId("");
    if (!result.success) { setError(result.error || "Action impossible."); return; }
    setNotice(okMessage);
    load();
  };

  const reviewTypeOf = (r: ModerationReport): "course" | "product" | null =>
    r.targetType === "course_review" ? "course" : r.targetType === "product_review" ? "product" : null;

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#011D46] border border-[#D69E25]/25 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-2xl bg-red-500/15 border border-red-500/40 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-red-300" />
            </span>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-[#D69E25]">Modération des avis</h2>
              <p className="text-[10px] text-slate-500 font-medium">
                Seul l'extrait signalé est visible : jamais toute la messagerie privée.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {(["open", "all"] as const).map((key) => (
              <button key={key} type="button" onClick={() => setStatusView(key)}
                className={`px-3 py-1.5 rounded-lg border text-[10px] font-bold ${
                  statusView === key ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]" : "bg-[#021231] border-slate-700 text-slate-300"
                }`}>
                {key === "open" ? "Ouverts" : "Historique"}
              </button>
            ))}
            <button type="button" onClick={load}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white text-[10px] font-bold">
              <RefreshCw className="w-3 h-3" /> Actualiser
            </button>
          </div>
        </div>
        {error && <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">{error}</p>}
        {notice && <p className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">{notice}</p>}
      </div>
      {loading ? (
        <div className="py-10 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement des signalements…
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-3xl bg-[#011D46] border border-slate-700/60 p-8 text-center">
          <p className="text-sm font-black text-white">Aucun signalement</p>
          <p className="text-[11px] text-slate-400 mt-1">
            {statusView === "open" ? "Rien à modérer pour le moment." : "Aucun historique."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const reviewType = reviewTypeOf(report);
            const busy = busyId === report.id;
            return (
              <article key={report.id} className="rounded-2xl bg-[#011D46] border border-slate-700/60 p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-white">{report.targetTitle}</p>
                    <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                      {report.targetType === "message" ? "Message privé signalé" : "Avis signalé"} · Motif :{" "}
                      {report.reason || "non précisé"} · Par {report.reporterName} ·{" "}
                      {new Date(report.createdAt).toLocaleString("fr-FR")}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[9px] font-black px-2 py-0.5 rounded-full border ${
                    report.status === "open"
                      ? "bg-amber-500/10 border-amber-500/40 text-amber-300"
                      : report.status === "resolved"
                        ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
                        : "bg-slate-500/10 border-slate-600 text-slate-400"
                  }`}>
                    {report.status === "open" ? "OUVERT" : report.status === "resolved" ? "RÉSOLU" : "REJETÉ"}
                  </span>
                </div>

                <div className="rounded-xl bg-[#021231] border border-slate-700/60 p-3 space-y-1">
                  <p className="text-[10px] font-bold text-slate-400">
                    {report.authorName ? `Auteur : ${report.authorName}` : "Extrait du message"}
                    {report.rating ? ` · ${report.rating}/5` : ""}
                    {report.reviewHidden ? " · déjà masqué" : ""}
                  </p>
                  <p className="text-[11px] text-slate-200 whitespace-pre-wrap break-words">
                    {report.reviewText || report.excerpt || "—"}
                  </p>
                  {report.details && <p className="text-[10px] text-slate-500 italic">Précision : {report.details}</p>}
                </div>

                {report.resolutionNote && (
                  <p className="text-[10px] text-slate-500">
                    Décision : {report.resolutionNote}
                    {report.resolvedAt ? ` (${new Date(report.resolvedAt).toLocaleString("fr-FR")})` : ""}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {reviewType && (
                    <>
                      <button type="button" disabled={busy}
                        onClick={() => act(report, { action: "hide", type: reviewType, reviewId: report.targetId }, "Avis masqué.")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 font-black text-[10px] disabled:opacity-50">
                        <EyeOff className="w-3 h-3" /> Masquer
                      </button>
                      <button type="button" disabled={busy}
                        onClick={() => act(report, { action: "restore", type: reviewType, reviewId: report.targetId }, "Avis restauré.")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-black text-[10px] disabled:opacity-50">
                        <RotateCcw className="w-3 h-3" /> Restaurer
                      </button>
                      <button type="button" disabled={busy}
                        onClick={() => {
                          if (!window.confirm("Supprimer définitivement cet avis ?")) return;
                          act(report, { action: "delete", type: reviewType, reviewId: report.targetId }, "Avis supprimé.");
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 font-black text-[10px] disabled:opacity-50">
                        <Trash2 className="w-3 h-3" /> Supprimer
                      </button>
                    </>
                  )}
                  {report.status === "open" && (
                    <>
                      <button type="button" disabled={busy}
                        onClick={() => act(report, { action: "resolve", reportId: report.id, note: "Traité par la modération" }, "Signalement résolu.")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 text-emerald-200 font-black text-[10px] disabled:opacity-50">
                        <CheckCircle2 className="w-3 h-3" /> Clore (résolu)
                      </button>
                      <button type="button" disabled={busy}
                        onClick={() => act(report, { action: "dismiss", reportId: report.id, note: "Signalement rejeté" }, "Signalement rejeté.")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 text-slate-300 font-black text-[10px] disabled:opacity-50">
                        <XCircle className="w-3 h-3" /> Rejeter
                      </button>
                    </>
                  )}
                </div>

              </article>
            );
          })}
        </div>
      )}

    </div>
  );
}
