"use client";

// ============================================================
// FORTIA HUB — MESSAGERIE PÉDAGOGIQUE (page /messages)
// ------------------------------------------------------------
// • Mobile : deux écrans distincts (liste → conversation).
// • Desktop : deux colonnes (liste | conversation active).
// • Temps réel : interrogation périodique + reprise au focus
//   (repli fonctionnel quand aucun WebSocket n'est disponible).
// • Envoi optimiste : message affiché immédiatement, état
//   « envoi… » / « échec » avec bouton Réessayer (jamais de doublon).
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  ArrowLeft, Send, Loader2, MessageSquare, Search, RefreshCw,
  Archive, Flag, Check, AlertCircle,
} from "lucide-react";
import {
  archiveConversationApi, fetchConversationDetail, fetchConversations, fetchMessages,
  markConversationReadApi, reportChatMessage, sendChatMessage,
  type ChatMessageItem, type ConversationDetail, type ConversationListEntry,
} from "@/lib/services/messagingClient";

interface LocalMessage extends ChatMessageItem {
  pending?: boolean;
  failed?: boolean;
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

export function MessagesPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialConversation = searchParams.get("c") || "";

  const [conversations, setConversations] = useState<ConversationListEntry[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [search, setSearch] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [archivedView, setArchivedView] = useState(false);

  const [activeId, setActiveId] = useState(initialConversation);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [threadError, setThreadError] = useState("");
  const [notice, setNotice] = useState("");

  const bottomRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    const result = await fetchConversations({ role: "all", archived: archivedView });
    setListLoading(false);
    if (!result.success) {
      setListError(result.error || "Conversations indisponibles.");
      return;
    }
    setListError("");
    setConversations(result.conversations);
  }, [archivedView]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      setMessages([]);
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
      // Fusion sans écraser les messages optimistes en attente.
      setMessages((current) => {
        const pending = current.filter((m) => m.pending || m.failed);
        const server = messagesRes.messages;
        const seen = new Set(server.map((m) => m.id));
        return [...server, ...pending.filter((m) => !seen.has(m.id))];
      });
      setHasMore(messagesRes.hasMore);
      await markConversationReadApi(activeId);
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

  const openConversation = (id: string) => {
    setActiveId(id);
    setThreadError("");
    setNotice("");
    router.replace(`/messages?c=${encodeURIComponent(id)}`);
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

  const toggleArchive = async () => {
    if (!activeId) return;
    const current = conversations.find((item) => item.id === activeId)?.archived || false;
    const result = await archiveConversationApi(activeId, !current);
    if (!result.success) { setNotice(result.error || "Action impossible."); return; }
    setNotice(current ? "Conversation restaurée." : "Conversation archivée.");
    loadConversations();
  };

  const visibleConversations = useMemo(() => {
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

  const showList = !activeId;

  return (
    <div className="min-h-screen bg-[#021231] text-white">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
        <div className="grid lg:grid-cols-[330px_minmax(0,1fr)] gap-4 lg:gap-6 items-start">
          <aside className={`${showList ? "block" : "hidden lg:block"} space-y-3`}>
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-2xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center shrink-0">
                <MessageSquare className="w-5 h-5 text-[#D69E25]" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-black leading-tight">Messages pédagogiques</h1>
                <p className="text-[10px] text-slate-400 font-semibold">Échanges privés apprenant ↔ formateur</p>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher (nom, formation, message…)"
                className="w-full bg-[#011D46] border border-slate-700 rounded-xl pl-8 pr-3 py-2.5 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-[#D69E25]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setOnlyUnread((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition ${
                  onlyUnread ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]" : "bg-[#011D46] border-slate-700 text-slate-300"
                }`}>
                Non lues
              </button>
              <button type="button" onClick={() => setArchivedView((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition ${
                  archivedView ? "bg-[#D69E25]/15 border-[#D69E25] text-[#D69E25]" : "bg-[#011D46] border-slate-700 text-slate-300"
                }`}>
                Archivées
              </button>
              <button type="button" onClick={loadConversations}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white text-[10px] font-bold">
                <RefreshCw className="w-3 h-3" /> Actualiser
              </button>
            </div>

            {listError && (
              <p className="text-[11px] font-semibold text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
                {listError}
              </p>
            )}

            {listLoading ? (
              <div className="py-8 text-center text-xs text-slate-400 inline-flex items-center gap-2 w-full justify-center">
                <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement…
              </div>
            ) : visibleConversations.length === 0 ? (
              <div className="rounded-2xl bg-[#011D46] border border-slate-700/60 p-6 text-center space-y-1.5">
                <p className="text-xs font-black text-white">Aucune conversation</p>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Depuis une formation achetée (Bibliothèque), cliquez sur « Contacter le formateur ».
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {visibleConversations.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openConversation(item.id)}
                    className={`w-full text-left rounded-2xl border p-3 transition flex items-start gap-3 ${
                      activeId === item.id ? "bg-[#D69E25]/10 border-[#D69E25]" : "bg-[#011D46] border-slate-700/60 hover:border-[#D69E25]/50"
                    }`}
                  >
                    {item.other.avatar ? (
                      <img src={item.other.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0" />
                    ) : (
                      <span className="w-10 h-10 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black shrink-0">
                        {(item.other.name || "M").slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-white truncate">{item.other.name}</span>
                        {item.unread > 0 && (
                          <span className="shrink-0 min-w-[18px] text-center text-[9px] font-black bg-[#D69E25] text-[#021231] rounded-full px-1.5 py-0.5">
                            {item.unread}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-[#D69E25] font-bold truncate mt-0.5">{item.course.title}</p>
                      <p className="text-[10px] text-slate-400 truncate mt-0.5">
                        {item.lastMessagePreview || "Aucun message — lancez la discussion."}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </aside>
          <section
            className={`${activeId ? "block" : "hidden lg:block"} rounded-3xl bg-[#011D46] border border-[#D69E25]/25 overflow-hidden flex flex-col min-h-[70vh] max-h-[calc(100vh-120px)]`}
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
                  onClick={() => { setActiveId(""); router.replace("/messages"); }}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-slate-300 text-[11px] font-bold"
                >
                  Retour aux conversations
                </button>
              </div>
            ) : (
              <>
                <header className="flex items-center gap-3 p-3 sm:p-4 border-b border-slate-700/60">
                  <button
                    type="button"
                    onClick={() => { setActiveId(""); router.replace("/messages"); }}
                    className="lg:hidden p-2 rounded-xl border border-slate-700 text-slate-300"
                    aria-label="Retour aux conversations"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  {detail?.other.avatar ? (
                    <img src={detail.other.avatar} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-700" />
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-[#D69E25]/15 border border-[#D69E25]/40 text-[#D69E25] flex items-center justify-center text-xs font-black">
                      {(detail?.other.name || "M").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-black text-white truncate">{detail?.other.name || "Conversation"}</p>
                    <p className="text-[10px] text-[#D69E25] font-bold truncate">{detail?.course.title || ""}</p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleArchive}
                    className="shrink-0 p-2 rounded-xl border border-slate-700 text-slate-400 hover:text-[#D69E25] hover:border-[#D69E25]/50 transition"
                    title="Archiver / restaurer la conversation"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </header>

                <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1.5">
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
                  {messages.length === 0 ? (
                    <div className="py-10 text-center space-y-2 px-4">
                      <p className="text-xs font-bold text-slate-200">Vous avez une question sur cette formation ?</p>
                      <p className="text-[11px] text-slate-400">Échangez directement avec votre formateur.</p>
                    </div>
                  ) : null}
                  {messages.map((message, index) => {
                    const previous = messages[index - 1];
                    const showDate = !previous || !sameDay(previous.createdAt, message.createdAt);
                    return (
                      <React.Fragment key={message.id}>
                        {showDate && (
                          <div className="flex items-center gap-2 py-2">
                            <span className="flex-1 h-px bg-slate-700/60" />
                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                              {formatDay(message.createdAt)}
                            </span>
                            <span className="flex-1 h-px bg-slate-700/60" />
                          </div>
                        )}
                        <div className={`flex ${message.mine ? "justify-end" : "justify-start"}`}>
                          <div
                            className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                              message.mine
                                ? message.failed
                                  ? "bg-red-500/15 border border-red-500/40 text-red-100"
                                  : "bg-[#D69E25]/15 border border-[#D69E25]/40 text-white"
                                : "bg-[#021231] border border-slate-700/60 text-slate-100"
                            }`}
                          >
                            {message.body}
                            <div className="flex items-center justify-end gap-1.5 mt-1 text-[9px] text-slate-400">
                              {formatTime(message.createdAt)}
                              {message.mine && message.pending && (
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                              )}
                              {message.mine && message.failed && (
                                <AlertCircle className="w-2.5 h-2.5 text-red-400" />
                              )}
                              {message.mine && !message.pending && !message.failed && (
                                message.readAt
                                  ? <Check className="w-2.5 h-2.5 text-emerald-400" />
                                  : <Check className="w-2.5 h-2.5" />
                              )}
                              {!message.mine && (
                                <button
                                  type="button"
                                  onClick={() => report(message)}
                                  title="Signaler ce message"
                                  className="hover:text-red-300"
                                >
                                  <Flag className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {message.failed && (
                            <button
                              type="button"
                              onClick={() => retry(message)}
                              className="ml-1.5 self-center text-[9px] font-bold text-red-300 underline"
                            >
                              Réessayer
                            </button>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}

                  <div ref={bottomRef} />
                </div>

                {notice && <p className="px-4 py-1.5 text-[10px] font-semibold text-slate-400">{notice}</p>}

                <form onSubmit={send} className="p-3 border-t border-slate-700/60 flex items-end gap-2">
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
      </div>
    </div>
  );
}
