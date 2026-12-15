"use client";

// ============================================================
// FORTIA HUB — MESSAGERIE PÉDAGOGIQUE (page plein écran /messages)
// ------------------------------------------------------------
// • Page dédiée AUTONOME : pas d'en-tête ni de navigation d'application.
// • Mobile : liste OU conversation (plein écran) ; PC : deux colonnes.
// • Composeur FIXE en bas : seule la zone des messages défile.
// • Navigation progressive : ouvrir une conversation empile un état
//   d'historique ; « Retour » revient à la liste avant de quitter.
// • Envoi optimiste + reprise ; interrogation périodique (temps réel
//   de repli, aucune infra WebSocket dans le projet).
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  ArrowLeft, Send, Loader2, MessageSquare, RefreshCw, MoreVertical,
  Archive, ArchiveRestore, CheckCheck, ExternalLink, Link2, Flag, BookOpen, Package,
} from "lucide-react";
import {
  archiveConversationApi, fetchConversationDetail, fetchConversations, fetchMessages,
  markConversationReadApi, pingPresence, reportChatMessage, sendChatMessage,
  type ChatMessageItem, type ChatPresence, type ConversationDetail,
  type ConversationListEntry,
} from "@/lib/services/messagingClient";

interface LocalMessage extends ChatMessageItem {
  pending?: boolean;
  failed?: boolean;
}

interface HistoryState {
  fhMessages?: boolean;
  conversation?: string;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}
function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}
function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** « en ligne » / « vu à 14:32 » / « vu hier à 09:10 » / « vu le 12/12 à 08:00 ». */
function formatPresence(presence?: ChatPresence): string {
  if (!presence) return "";
  if (presence.online) return "en ligne";
  if (!presence.lastSeenAt) return "hors ligne";
  const date = new Date(presence.lastSeenAt);
  const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return `vu à ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `vu hier à ${time}`;
  return `vu le ${date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} à ${time}`;
}

export function MessagesPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialConversation = searchParams.get("c") || "";

  const [conversations, setConversations] = useState<ConversationListEntry[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [archivedView, setArchivedView] = useState(false);
  const [roleFilter, setRoleFilter] = useState<"all" | "learner" | "professional">("all");

  const [activeId, setActiveId] = useState(initialConversation);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [threadError, setThreadError] = useState("");
  const [notice, setNotice] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    const result = await fetchConversations({ role: roleFilter, archived: archivedView });
    setListLoading(false);
    if (!result.success) {
      setListError(result.error || "Conversations indisponibles.");
      return;
    }
    setListError("");
    setConversations(result.conversations);
  }, [archivedView, roleFilter]);

  useEffect(() => {
    loadConversations();
    // La liste se rafraîchit seule : nouveaux messages, compteurs non lus
    // et présence (« en ligne / vu à … ») sans action de l'utilisateur.
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        loadConversations();
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [loadConversations]);

  // ---- Présence : « en ligne » tant que l'onglet est ouvert ---------------
  useEffect(() => {
    pingPresence();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") pingPresence();
    }, 45_000);
    return () => clearInterval(timer);
  }, []);

  // ---- Historique : ouvrir une conversation = état empilé ----------------
  useEffect(() => {
    if (initialConversation) {
      // Entrée directe (?c=…) : on insère d'abord une entrée « liste » pour
      // que le retour revienne à la liste, pas hors de l'application.
      window.history.replaceState(
        { ...(window.history.state || {}), fhMessages: true, conversation: "" },
        "",
        "/messages"
      );
      window.history.pushState(
        { ...(window.history.state || {}), fhMessages: true, conversation: initialConversation },
        "",
        `/messages?c=${encodeURIComponent(initialConversation)}`
      );
    } else {
      window.history.replaceState(
        { ...(window.history.state || {}), fhMessages: true, conversation: "" },
        "",
        "/messages"
      );
    }
    const onPop = () => {
      const state = window.history.state as HistoryState | null;
      setActiveId(state?.fhMessages && state?.conversation ? state.conversation : "");
      setMenuOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [initialConversation]);

  // ---- Fermer le menu « ⋮ » au clic extérieur ----------------------------
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  // ---- Chargement / rafraîchissement de la conversation active -----------
  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      setMessages([]);
      setHasMore(false);
      setThreadError("");
      return;
    }
    let cancelled = false;
    const loadThread = async () => {
      const [detailRes, messagesRes] = await Promise.all([
        fetchConversationDetail(activeId),
        fetchMessages(activeId, { limit: 30 }),
      ]);
      if (cancelled) return;
      if (!detailRes.success || !messagesRes.success) {
        setThreadError(detailRes.error || messagesRes.error || "Conversation indisponible.");
        return;
      }
      setThreadError("");
      setDetail(detailRes.conversation || null);
      setMessages((current) => {
        const pending = current.filter((m) => m.pending || m.failed);
        const server = messagesRes.messages;
        const seen = new Set(server.map((m) => m.id));
        return [...server, ...pending.filter((m) => !seen.has(m.id))];
      });
      setHasMore(messagesRes.hasMore);
      // Accusé de lecture : uniquement s'il reste des messages reçus non lus
      // (évite un POST toutes les 6 s sans nécessité).
      if (messagesRes.messages.some((m) => !m.mine && !m.readAt)) {
        await markConversationReadApi(activeId);
      }
    };
    loadThread();
    const timer = setInterval(loadThread, 6000);
    const onVisible = () => {
      if (document.visibilityState === "visible") loadThread();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, activeId]);

  // ---- Navigation --------------------------------------------------------
  const openConversation = (id: string) => {
    setActiveId(id);
    setThreadError("");
    setNotice("");
    setMenuOpen(false);
    window.history.pushState(
      { ...(window.history.state || {}), fhMessages: true, conversation: id } satisfies HistoryState,
      "",
      `/messages?c=${encodeURIComponent(id)}`
    );
  };

  /** Retour depuis une conversation : dépile l'historique (liste d'abord). */
  const closeConversation = () => {
    const state = window.history.state as HistoryState | null;
    setMenuOpen(false);
    loadConversations();
    if (state?.fhMessages) {
      // Retour progressif : on revient d'abord à la liste (état d'historique
      // précédent) avant de pouvoir quitter la messagerie.
      router.back();
      return;
    }
    setActiveId("");
    window.history.replaceState(
      { ...(window.history.state || {}), fhMessages: true, conversation: "" },
      "",
      "/messages"
    );
  };

  /** Retour depuis la liste : quitte progressivement vers la page précédente. */
  const leaveMessages = () => {
    if (window.history.length > 1) router.back();
    else router.push("/library");
  };

  const loadOlder = async () => {
    if (!activeId || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const oldest = messages.find((m) => !m.pending && !m.failed)?.createdAt;
    const result = await fetchMessages(activeId, { before: oldest, limit: 30 });
    setLoadingOlder(false);
    if (!result.success) return;
    setHasMore(result.hasMore);
    setMessages((current) => [...result.messages, ...current]);
  };

  // ---- Envoi (optimiste + reprise, persistance serveur) ------------------
  const deliver = async (text: string, tempId: string) => {
    if (!activeId) return;
    const result = await sendChatMessage(activeId, text);
    setMessages((current) =>
      current.map((message) =>
        message.id !== tempId
          ? message
          : result.success && result.message
            ? { ...result.message }
            : { ...message, pending: false, failed: true }
      )
    );
    if (result.success) loadConversations();
  };

  const send = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !activeId || sending) return;
    setSending(true);
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setMessages((current) => [
      ...current,
      {
        id: tempId, conversationId: activeId, senderId: "me", body: text,
        createdAt: new Date().toISOString(), readAt: null, mine: true, pending: true,
      },
    ]);
    setDraft("");
    await deliver(text, tempId);
    setSending(false);
  };

  const retry = async (message: LocalMessage) => {
    setMessages((current) =>
      current.map((m) => (m.id === message.id ? { ...m, pending: true, failed: false } : m))
    );
    await deliver(message.body, message.id);
  };

  const report = async (message: LocalMessage) => {
    if (message.mine) return;
    const reason = window.prompt(
      "Motif du signalement (inappropriate, spam, insult, other) :", "inappropriate"
    );
    if (!reason) return;
    const result = await reportChatMessage(message.id, reason.trim() || "other");
    setNotice(result.success ? "Message signalé à la modération." : result.error || "Signalement impossible.");
  };

  // ---- Actions du menu « ⋮ » --------------------------------------------
  const activeEntry = conversations.find((item) => item.id === activeId) || null;

  const toggleArchive = async () => {
    setMenuOpen(false);
    if (!activeId) return;
    const archived = activeEntry?.archived || false;
    const result = await archiveConversationApi(activeId, !archived);
    if (!result.success) { setNotice(result.error || "Action impossible."); return; }
    setNotice(archived ? "Conversation restaurée." : "Conversation archivée.");
    loadConversations();
  };

  const markAsReadManually = async () => {
    setMenuOpen(false);
    if (!activeId) return;
    await markConversationReadApi(activeId);
    setNotice("Conversation marquée comme lue.");
    loadConversations();
  };

  const copyConversationLink = async () => {
    setMenuOpen(false);
    if (!activeId) return;
    const link = `${window.location.origin}/messages?c=${encodeURIComponent(activeId)}`;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Lien de la conversation copié.");
    } catch {
      setNotice(link);
    }
  };

  const openCoursePage = () => {
    setMenuOpen(false);
    const context = detail?.context;
    const slug = context?.slug || detail?.course.slug;
    if (!slug) return;
    const kind = context?.kind || "course";
    router.push(`/${kind === "product" ? "product" : "course"}/${encodeURIComponent(slug)}`);
  };

  const visibleConversations = useMemo(
    () => conversations.filter((item) => (!onlyUnread || item.unread > 0)),
    [conversations, onlyUnread]
  );

  return (
    <div className="h-[100dvh] w-full bg-[#021231] text-white overflow-hidden flex">
      {/* ===== COLONNE LISTE (mobile : plein écran / PC : colonne fixe) ===== */}
      <aside
        className={`${activeId ? "hidden lg:flex" : "flex"} w-full lg:w-[340px] flex-col min-h-0 shrink-0 lg:border-r border-slate-800 bg-[#021231]`}
      >
        <header className="shrink-0 flex items-center gap-2.5 px-3 py-3 border-b border-slate-800 bg-[#011D46]">
          <button
            type="button"
            onClick={leaveMessages}
            className="p-2 rounded-xl border border-slate-700 text-slate-300 hover:text-white"
            aria-label="Retour"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="w-9 h-9 rounded-2xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-[#D69E25]" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-black leading-tight">Messages</h1>
            <p className="text-[10px] text-slate-400 font-semibold">Échanges privés apprenant ↔ formateur</p>
          </div>
          <button
            type="button"
            onClick={loadConversations}
            className="p-2 rounded-xl border border-slate-700 text-slate-400 hover:text-[#D69E25]"
            title="Actualiser"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </header>

        <div className="shrink-0 flex items-center gap-2 px-3 pt-2.5 border-b border-slate-800/70">
          {(
            [
              ["all", "Tous"],
              ["learner", "Mes échanges"],
              ["professional", "Mes clients"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRoleFilter(key)}
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition ${
                roleFilter === key
                  ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]"
                  : "bg-[#011D46] border-slate-700 text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="shrink-0 flex items-center gap-2 px-3 py-2.5 border-b border-slate-800/70">
          <button
            type="button"
            onClick={() => setOnlyUnread((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition ${
              onlyUnread
                ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]"
                : "bg-[#011D46] border-slate-700 text-slate-300"
            }`}
          >
            Non lues
          </button>
          <button
            type="button"
            onClick={() => setArchivedView((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition ${
              archivedView
                ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]"
                : "bg-[#011D46] border-slate-700 text-slate-300"
            }`}
          >
            Archivées
          </button>
        </div>

        {listError && (
          <p className="mx-3 mt-2 text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
            {listError}
          </p>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2">
          {listLoading ? (
            <div className="py-8 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement…
            </div>
          ) : visibleConversations.length === 0 ? (
            <div className="rounded-2xl bg-[#011D46] border border-slate-700/60 p-6 text-center space-y-1.5">
              <p className="text-xs font-black text-white">Aucune conversation</p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Depuis une formation ou un produit, cliquez sur « Contacter le formateur » ou
                « Contacter le vendeur » pour ouvrir un échange privé.
              </p>
            </div>
          ) : (
            visibleConversations.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openConversation(item.id)}
                className={`w-full text-left rounded-2xl border p-3 transition flex items-start gap-3 ${
                  activeId === item.id
                    ? "bg-[#D69E25]/10 border-[#D69E25]"
                    : "bg-[#011D46] border-slate-700/60 hover:border-[#D69E25]/50"
                }`}
              >
                <span className="relative shrink-0">
                  {item.other.avatar ? (
                    <img src={item.other.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-700" />
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black">
                      {(item.other.name || "M").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {item.other.presence?.online && (
                    <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#021231]" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white truncate">{item.other.name}</span>
                    {item.unread > 0 && (
                      <span className="shrink-0 min-w-[18px] text-center text-[9px] font-black bg-[#D69E25] text-[#021231] rounded-full px-1.5 py-0.5">
                        {item.unread}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] font-semibold truncate mt-0.5">
                    {item.other.presence?.online ? (
                      <span className="text-emerald-400">en ligne</span>
                    ) : (
                      <span className="text-slate-500">{formatPresence(item.other.presence) || "hors ligne"}</span>
                    )}
                  </p>
                  <p className="text-[10px] text-[#D69E25] font-bold truncate mt-0.5 flex items-center gap-1">
                    {(item.context?.kind || "course") === "product" ? (
                      <Package className="w-3 h-3 shrink-0" />
                    ) : (
                      <BookOpen className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{item.context?.title || item.course.title}</span>
                  </p>
                  <p className="text-[10px] text-slate-400 truncate mt-0.5">
                    {item.lastMessagePreview || "Aucun message — lancez la discussion."}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* ===== COLONNE CONVERSATION (plein écran, composeur fixe) ===== */}
      <section
        className={`${activeId ? "flex" : "hidden lg:flex"} flex-1 min-w-0 flex-col min-h-0 bg-[#021231]`}
      >
        {!activeId ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-10 gap-3">
            <span className="w-14 h-14 rounded-2xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center">
              <MessageSquare className="w-7 h-7 text-[#D69E25]" />
            </span>
            <p className="text-sm font-black text-white">Sélectionnez une conversation</p>
            <p className="text-[11px] text-slate-400 max-w-xs leading-relaxed">
              Chaque échange est privé et rattaché à une formation précise.
            </p>
          </div>
        ) : threadError ? (
          <div className="p-6 space-y-3">
            <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
              {threadError}
            </p>
            <button
              type="button"
              onClick={closeConversation}
              className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-[11px] font-bold"
            >
              Retour aux conversations
            </button>
          </div>
        ) : (
          <>
            <header className="shrink-0 flex items-center gap-2.5 px-3 py-2.5 border-b border-slate-800 bg-[#011D46]">
              <button
                type="button"
                onClick={closeConversation}
                className="p-2 rounded-xl border border-slate-700 text-slate-300 hover:text-white"
                aria-label="Retour aux conversations"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              {detail?.other.avatar ? (
                <img src={detail.other.avatar} alt="" className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0" />
              ) : (
                <span className="w-9 h-9 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black shrink-0">
                  {(detail?.other.name || "M").slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-sm font-black text-white truncate">
                  {detail?.other.name || "Conversation"}
                </p>
                <p className="text-[10px] font-semibold truncate">
                  {detail?.other.presence?.online ? (
                    <span className="text-emerald-400">en ligne</span>
                  ) : (
                    <span className="text-slate-500">
                      {formatPresence(detail?.other.presence) || "hors ligne"}
                    </span>
                  )}
                </p>
                <p className="text-[10px] text-[#D69E25] font-bold truncate flex items-center gap-1 mt-0.5">
                  {(detail?.context?.kind || "course") === "product" ? (
                    <Package className="w-3 h-3 shrink-0" />
                  ) : (
                    <BookOpen className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate">
                    {detail?.context?.title || detail?.course.title || ""}
                  </span>
                </p>
              </div>

              <div className="relative shrink-0" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  className="p-2 rounded-xl border border-slate-700 text-slate-300 hover:text-[#D69E25] hover:border-[#D69E25]/50 transition"
                  aria-label="Options de la conversation"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl bg-[#011D46] border border-slate-700 shadow-2xl z-50 overflow-hidden"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleArchive}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-bold text-slate-200 hover:bg-white/5 transition text-left"
                    >
                      {activeEntry?.archived ? (
                        <ArchiveRestore className="w-3.5 h-3.5 text-[#D69E25]" />
                      ) : (
                        <Archive className="w-3.5 h-3.5 text-[#D69E25]" />
                      )}
                      {activeEntry?.archived ? "Restaurer la conversation" : "Archiver la conversation"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={markAsReadManually}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-bold text-slate-200 hover:bg-white/5 transition text-left"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-[#D69E25]" />
                      Marquer comme lu
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={openCoursePage}
                      disabled={!(detail?.context?.slug || detail?.course.slug)}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-bold text-slate-200 hover:bg-white/5 transition text-left disabled:opacity-40"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#D69E25]" />
                      {(detail?.context?.kind || "course") === "product" ? "Voir le produit" : "Voir la formation"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={copyConversationLink}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-bold text-slate-200 hover:bg-white/5 transition text-left"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#D69E25]" />
                      Copier le lien de la conversation
                    </button>

                  </div>
                )}
              </div>
            </header>
            {/* Zone des messages : SEULE partie qui défile */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-4 space-y-1.5">
              {hasMore && (
                <div className="text-center pb-2">
                  <button
                    type="button"
                    onClick={loadOlder}
                    disabled={loadingOlder}
                    className="text-[10px] font-bold text-[#D69E25] hover:underline disabled:opacity-50"
                  >
                    {loadingOlder ? "Chargement…" : "Charger les messages plus anciens"}
                  </button>
                </div>
              )}
              {messages.length === 0 && (
                <div className="py-12 text-center space-y-2 px-4">
                  <p className="text-xs font-bold text-slate-200">
                    Vous avez une question sur cette formation ?
                  </p>
                  <p className="text-[11px] text-slate-400">Échangez directement avec votre formateur.</p>
                </div>
              )}
              {messages.map((message, index) => {
                const previous = index > 0 ? messages[index - 1] : null;
                const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
                return (
                  <React.Fragment key={message.id}>
                    {newDay && (
                      <div className="flex items-center gap-2 py-2">
                        <span className="h-px flex-1 bg-slate-800" />
                        <span className="text-[9px] font-bold uppercase tracking-wide text-slate-500 whitespace-nowrap">
                          {formatDay(message.createdAt)}
                        </span>
                        <span className="h-px flex-1 bg-slate-800" />
                      </div>
                    )}
                    <div className={`flex ${message.mine ? "justify-end" : "justify-start"} gap-2 group`}>
                      {!message.mine && (
                        <button
                          type="button"
                          onClick={() => report(message)}
                          className="self-end mb-1 opacity-0 group-hover:opacity-100 transition text-slate-600 hover:text-red-400"
                          title="Signaler ce message"
                          aria-label="Signaler ce message"
                        >
                          <Flag className="w-3 h-3" />
                        </button>
                      )}
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                          message.mine
                            ? "bg-[#D69E25]/90 text-[#021231] font-semibold rounded-br-md"
                            : "bg-[#011D46] border border-slate-700/70 text-slate-100 rounded-bl-md"
                        } ${message.failed ? "opacity-70 ring-1 ring-red-500/60" : ""}`}
                      >
                        <span>{message.body}</span>
                        <span
                          className={`mt-1 flex items-center justify-end gap-1 text-[9px] font-semibold ${
                            message.mine ? "text-[#021231]/70" : "text-slate-500"
                          }`}
                        >
                          {formatTime(message.createdAt)}
                          {message.mine && message.pending && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {message.mine && message.failed && (
                            <button
                              type="button"
                              onClick={() => retry(message)}
                              className="underline decoration-dotted text-red-600 font-black"
                              title="Réessayer l'envoi"
                            >
                              échec — réessayer
                            </button>
                          )}
                          {message.mine && !message.pending && !message.failed && message.readAt && (
                            <CheckCheck className="w-3 h-3" />
                          )}
                        </span>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {notice && (
              <p className="shrink-0 px-4 py-1.5 text-[10px] font-semibold text-slate-400 border-t border-slate-800/60">
                {notice}
              </p>
            )}

            {/* Composeur FIXE : ne défile jamais avec les messages */}
            <form
              onSubmit={send}
              className="shrink-0 border-t border-slate-800 bg-[#011D46] px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-end gap-2"
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder="Écrivez votre message…"
                className="flex-1 bg-[#021231] border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#D69E25] resize-none max-h-32"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="shrink-0 w-10 h-10 rounded-xl bg-[#D69E25] text-[#021231] flex items-center justify-center hover:bg-amber-400 transition disabled:opacity-50"
                aria-label="Envoyer le message"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>

          </>
        )}
      </section>

    </div>
  );
}

