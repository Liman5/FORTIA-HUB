"use client";

// FORTIA HUB — MESSAGES DES APPRENANTS (espace formateur)
// Une conversation par apprenant ET par formation ; la conversation complète
// s'ouvre dans la page dédiée /messages (deux colonnes sur ordinateur).

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Loader2, Search, RefreshCw, ArrowRight } from "lucide-react";
import { fetchConversations, type ConversationListEntry } from "@/lib/services/messagingClient";

export function InstructorMessagesPanel() {
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationListEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await fetchConversations({ role: "instructor" });
    setLoading(false);
    if (!result.success) { setError(result.error || "Conversations indisponibles."); return; }
    setError("");
    setConversations(result.conversations);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return conversations.filter((item) => {
      if (onlyUnread && item.unread === 0) return false;
      if (!needle) return true;
      return (
        item.other.name.toLowerCase().includes(needle) ||
        item.course.title.toLowerCase().includes(needle) ||
        item.lastMessagePreview.toLowerCase().includes(needle)
      );
    });
  }, [conversations, search, onlyUnread]);

  const totalUnread = conversations.reduce((sum, item) => sum + item.unread, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#011D46] border border-[#D69E25]/25 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-2xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-[#D69E25]" />
            </span>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-[#D69E25]">Messages des apprenants</h2>
              <p className="text-[10px] text-slate-500 font-medium">
                {conversations.length} conversation{conversations.length > 1 ? "s" : ""} · {totalUnread} non lu{totalUnread > 1 ? "s" : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher…"
                className="bg-[#021231] border border-slate-700 rounded-lg pl-7 pr-2.5 py-1.5 text-[11px] text-white placeholder-slate-500 w-40" />
            </div>
            <button type="button" onClick={() => setOnlyUnread((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-[10px] font-bold ${
                onlyUnread ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]" : "bg-[#021231] border-slate-700 text-slate-300"
              }`}>
              Non lues
            </button>
            <button type="button" onClick={load}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white text-[10px] font-bold">
              <RefreshCw className="w-3 h-3" /> Actualiser
            </button>
          </div>
        </div>
        {error && <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">{error}</p>}
      </div>
      {loading ? (
        <div className="py-10 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement des conversations…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl bg-[#011D46] border border-slate-700/60 p-8 text-center">
          <p className="text-sm font-black text-white">Aucun message d'apprenant</p>
          <p className="text-[11px] text-slate-400 mt-1">
            Les apprenants ayant acheté vos formations peuvent vous écrire depuis leur bibliothèque.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((item) => (
            <button key={item.id} type="button" onClick={() => router.push(`/messages?c=${encodeURIComponent(item.id)}`)}
              className="w-full text-left rounded-2xl bg-[#011D46] border border-slate-700/60 hover:border-[#D69E25]/50 transition p-4 flex items-center gap-3">
              {item.other.avatar ? (
                <img src={item.other.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-700" />
              ) : (
                <span className="w-10 h-10 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black">
                  {(item.other.name || "A").slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-white truncate">{item.other.name}</span>
                  <span className="shrink-0 text-[10px] text-slate-500 font-semibold">
                    {item.lastMessageAt ? new Date(item.lastMessageAt).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}
                  </span>
                </div>
                <p className="text-[10px] text-[#D69E25] font-bold truncate mt-0.5">{item.course.title}</p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">{item.lastMessagePreview || "Aucun message"}</p>
              </div>
              {item.unread > 0 && (
                <span className="shrink-0 min-w-[20px] text-center text-[10px] font-black bg-[#D69E25] text-[#021231] rounded-full px-1.5 py-0.5">{item.unread}</span>
              )}
              <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
            </button>
          ))}
        </div>
      )}

    </div>
  );
}
