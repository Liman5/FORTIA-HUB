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
  Archive, ArchiveRestore, CheckCheck, Check, ExternalLink, Link2, Flag, BookOpen, Package,
  Paperclip, X, ShieldAlert, Receipt, FileText, AlertTriangle, Search, LockKeyhole,
} from "lucide-react";
import {
  archiveConversationApi, createChatQuoteApi, fetchConversationDetail, fetchConversations,
  fetchMessages, markConversationReadApi, pingPresence, reportChatMessage, reportConversationApi,
  sendChatMessage,
  type ChatAttachmentItem, type ChatMessageItem, type ChatPresence, type ChatPurchaseItem,
  type ConversationDetail, type ConversationListEntry,
} from "@/lib/services/messagingClient";
import { playChatPopSound } from "@/lib/services/appNotifications";
import { uploadFileToR2 } from "@/lib/services/clientUpload";
import { ChatAppearance, useChatTheme } from "./ChatAppearance";
import { matchesChatSearch } from "./chatAppearanceModel";
import styles from "./FortiaMessages.module.css";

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
function formatActivity(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (!Number.isFinite(date.getTime())) return "";
  return date.toDateString() === now.toDateString()
    ? formatTime(iso)
    : date.toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "short",
        ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
      });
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
  const theme = useChatTheme();
  const [listSearch, setListSearch] = useState("");
  const pageRef = useRef<HTMLDivElement>(null);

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
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[activeId] || "";
  const setDraft = (value: string) => setDrafts((current) => ({ ...current, [activeId]: value }));
  const [sending, setSending] = useState(false);
  const [threadError, setThreadError] = useState("");
  const [threadLoading, setThreadLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  // ---- Pièces jointes (images / PDF) ----
  const [pendingAttachment, setPendingAttachment] = useState<{ thread: string; file: ChatAttachmentItem } | null>(null);
  const pendingFile = pendingAttachment?.thread === activeId ? pendingAttachment.file : null;
  const setPendingFile = (file: ChatAttachmentItem | null) =>
    setPendingAttachment((current) => file ? { thread: activeId, file } : current?.thread === activeId ? null : current);
  const activeThread = useRef(activeId);
  useEffect(() => { activeThread.current = activeId; }, [activeId]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---- Achat / accès au contenu (bandeau épinglé) ----
  const [purchases, setPurchases] = useState<ChatPurchaseItem[]>([]);
  const [purchasesOpen, setPurchasesOpen] = useState(false);
  const purchase = purchases[0] || null;

  // ---- Visionneuse d'image (jamais de lien public affiché) ----
  const [lightbox, setLightbox] = useState<string | null>(null);

  // ---- Avertissement de sécurité (1re visite) ----
  const [safetyOpen, setSafetyOpen] = useState(false);

  // ---- Signalement de la conversation ----
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("arnaque");
  const [reportDetails, setReportDetails] = useState("");
  const [reportShots, setReportShots] = useState<string[]>([]);
  const [reportBusy, setReportBusy] = useState(false);
  const reportInputRef = useRef<HTMLInputElement>(null);

  // ---- Devis (formateur / vendeur) ----
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteOptions, setQuoteOptions] = useState<{
    courses: Array<{ id: string; title: string; priceUsd: number; image?: string }>;
    products: Array<{ id: string; title: string; priceUsd: number; image?: string }>;
  } | null>(null);
  const [quoteTarget, setQuoteTarget] = useState("");
  const [quoteDiscount, setQuoteDiscount] = useState(0);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteStep, setQuoteStep] = useState<"select" | "review">("select");
  const [quoteSearch, setQuoteSearch] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const olderRequested = useRef(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const jumpToLatest = () => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
    followLatest.current = true;
    setAwayFromLatest(false);
  };
  const menuRef = useRef<HTMLDivElement>(null);
  const lastIncomingIdRef = useRef<string>("");

  useEffect(() => {
    const viewport = window.visualViewport;
    const root = pageRef.current;
    if (!viewport || !root) return;
    const resize = () => {
      if (viewport.scale !== 1) return;
      root.style.setProperty("--chat-visible-height", Math.round(viewport.height) + "px");
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      root.style.removeProperty("--chat-visible-height");
    };
  }, []);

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

  // ---- Avertissement sécurité à la première visite du chat ---------------
  useEffect(() => {
    try {
      if (localStorage.getItem("fortia_chat_safety_v1") !== "1") {
        setSafetyOpen(true);
      }
    } catch {
      // Stockage indisponible : on n'affiche pas la fenêtre en boucle.
    }
  }, []);

  const dismissSafety = () => {
    try {
      localStorage.setItem("fortia_chat_safety_v1", "1");
    } catch {
      // ignore
    }
    setSafetyOpen(false);
  };

  // ---- Pièce jointe : sélection + upload vers R2 --------------------------
  const onPickFile = async (file: File | null) => {
    if (!file) return;
    setNotice("");
    setUploading(true);
    const result = await uploadFileToR2(file, "site-media", activeId || "chat", true);
    setUploading(false);
    if (!result.success || !result.url) {
      setNotice(result.error || "Pièce jointe non envoyée.");
      return;
    }
    if (activeThread.current !== activeId) return;
    setPendingFile({
      url: result.url,
      name: result.fileName || file.name,
      type: result.contentType || file.type,
      size: result.size || file.size,
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ---- Signalement : captures d'écran ------------------------------------
  const onPickShot = async (file: File | null) => {
    if (!file) return;
    setNotice("");
    const result = await uploadFileToR2(file, "site-media", activeId || "chat", true);
    if (!result.success || !result.url) {
      setNotice(result.error || "Capture non envoyée.");
      return;
    }
    setReportShots((current) => [...current, result.url].slice(0, 4));
    if (reportInputRef.current) reportInputRef.current.value = "";
  };

  const submitReport = async () => {
    if (!activeId || reportBusy) return;
    if (!reportDetails.trim() && reportShots.length === 0) {
      setNotice("Décrivez le problème ou ajoutez une capture d'écran.");
      return;
    }
    setReportBusy(true);
    const result = await reportConversationApi(activeId, {
      reason: reportReason,
      details: reportDetails.trim(),
      attachments: reportShots,
    });
    setReportBusy(false);
    if (!result.success) {
      setNotice(result.error || "Signalement impossible.");
      return;
    }
    setReportOpen(false);
    setReportDetails("");
    setReportShots([]);
    setNotice(
      `Signalement envoyé (dossier ${result.reference || ""}). Un e-mail de confirmation vous a été adressé.`
    );
    playChatPopSound();
  };

  // ---- Devis : ouverture + envoi ------------------------------------------
  const openQuote = async () => {
    setMenuOpen(false);
    setQuoteOpen(true);
    setQuoteStep("select");
    setQuoteSearch("");
    if (quoteOptions) return;
    try {
      const response = await fetch("/api/messages/quote-options", { cache: "no-store" });
      const json = await response.json();
      if (json?.success) {
        setQuoteOptions(json.data);
        // Présélectionne le contenu de la conversation s'il est proposé.
        const ctx = detail?.context;
        const key = ctx ? `${ctx.kind}:${ctx.id}` : "";
        const all = [
          ...(json.data.courses || []).map((c: { id: string }) => `course:${c.id}`),
          ...(json.data.products || []).map((p: { id: string }) => `product:${p.id}`),
        ];
        setQuoteTarget(all.includes(key) ? key : "");
      }
    } catch {
      setNotice("Impossible de charger vos contenus pour le devis.");
    }
  };

  const submitQuote = async () => {
    if (!activeId || quoteBusy || !quoteTarget) return;
    const [targetType, targetId] = quoteTarget.split(":");
    setQuoteBusy(true);
    const result = await createChatQuoteApi(activeId, {
      targetType: targetType === "product" ? "product" : "course",
      targetId,
      discountPercent: quoteDiscount,
    });
    setQuoteBusy(false);
    if (!result.success) {
      setNotice(result.error || "Devis impossible à envoyer.");
      return;
    }
    setQuoteOpen(false);
    setQuoteStep("select");
    setNotice("Devis envoyé dans la conversation.");
  };

  // ---- Paiement d'un devis (même tunnel que le panier) -------------------
  const payQuote = async (quoteId: string) => {
    setNotice("");
    try {
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ type: "quote", id: quoteId }] }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) {
        setNotice(json?.error || "Paiement impossible pour ce devis.");
        return;
      }
      if (json.status === "paid") {
        setNotice("Devis réglé : votre accès est actif.");
        return;
      }
      if (json.requiresRedirect && json.checkoutUrl) {
        window.location.href = String(json.checkoutUrl);
        return;
      }
      window.location.href = `/payments/return?order_id=${json.orderId}&token=${encodeURIComponent(json.returnToken || "")}`;
    } catch {
      setNotice("Connexion impossible : le paiement n'a pas été initialisé.");
    }
  };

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
    const state = window.history.state as HistoryState | null;
    if (state?.fhMessages && (state.conversation || "") === initialConversation) return;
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
    setActiveId(initialConversation);
  }, [initialConversation]);

  useEffect(() => {
    const onPop = () => {
      const state = window.history.state as HistoryState | null;
      setActiveId(state?.fhMessages && state?.conversation ? state.conversation : "");
      setMenuOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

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
      setThreadLoading(false);
      return;
    }
    let cancelled = false;
    // Ouverture d'un fil : on vide l'ancien contenu et on affiche un
    // chargement — jamais l'état vide « aucune conversation » avant les données.
    setMessages([]);
    setDetail(null);
    setPurchases([]);
    setThreadLoading(true);
    followLatest.current = true;
    olderRequested.current = false;
    lastIncomingIdRef.current = "";
    setAwayFromLatest(false);
    setLoadingOlder(false);
    let loading = false;
    let initial = true;
    const loadThread = async () => {
      if (loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        const [detailRes, messagesRes] = await Promise.all([
          fetchConversationDetail(activeId),
          fetchMessages(activeId, { limit: 30 }),
        ]);
        if (cancelled) return;
        setThreadLoading(false);
        if (!detailRes.success || !messagesRes.success) {
          setThreadError(detailRes.error || messagesRes.error || "Conversation indisponible.");
          return;
        }
        setThreadError("");
        setDetail(detailRes.conversation || null);
        setPurchases(detailRes.purchases || (detailRes.purchase ? [detailRes.purchase] : []));
        setMessages((current) => {
          const pending = current.filter((m) => m.pending || m.failed);
          const server = messagesRes.messages;
          const seen = new Set(server.map((m) => m.id));
          const oldest = server[0]?.createdAt;
          const older = olderRequested.current && oldest
            ? current.filter((m) => !m.pending && !m.failed && m.createdAt < oldest && !seen.has(m.id))
            : [];
          return [...older, ...server, ...pending.filter((m) => !seen.has(m.id))];
        });

        // Petit son à la réception d'un nouveau message de l'autre participant.
        const lastIncoming = [...messagesRes.messages].reverse().find((m) => !m.mine);
        if (lastIncoming) {
          if (lastIncomingIdRef.current && lastIncomingIdRef.current !== lastIncoming.id) {
            playChatPopSound();
          }
          lastIncomingIdRef.current = lastIncoming.id;
        }

        if (initial || !olderRequested.current) setHasMore(messagesRes.hasMore);
        initial = false;
        // Accusé de lecture : uniquement s'il reste des messages reçus non lus
        // (évite un POST toutes les 6 s sans nécessité).
        if (messagesRes.messages.some((m) => !m.mine && !m.readAt)) {
          if (document.visibilityState === "visible" && followLatest.current) await markConversationReadApi(activeId);
        }
      } finally {
        loading = false;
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
    if (followLatest.current) jumpToLatest();
  }, [messages.length, activeId]);

  // ---- Navigation --------------------------------------------------------
  const openConversation = (id: string) => {
    if (id === activeId) return;
    const replaceCurrent = Boolean(activeId);
    setActiveId(id);
    setThreadError("");
    setNotice("");
    setMenuOpen(false);
    window.history[replaceCurrent ? "replaceState" : "pushState"](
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

  /** L’écran immersif comporte toujours une sortie, même avec un lien direct. */
  const leaveMessages = () => router.push("/");

  const loadOlder = async () => {
    if (!activeId || loadingOlder || messages.length === 0) return;
    followLatest.current = false;
    olderRequested.current = true;
    setLoadingOlder(true);
    const oldest = messages.find((m) => !m.pending && !m.failed)?.createdAt;
    const result = await fetchMessages(activeId, { before: oldest, limit: 30 });
    if (activeThread.current !== activeId) return;
    setLoadingOlder(false);
    if (!result.success) return;
    setHasMore(result.hasMore);
    setMessages((current) => {
      if (current.some((item) => item.conversationId !== activeId)) return current;
      const seen = new Set(current.map((item) => item.id));
      return [...result.messages.filter((item) => !seen.has(item.id)), ...current];
    });
  };

  // ---- Envoi (optimiste + reprise, persistance serveur) ------------------
  const deliver = async (
    text: string,
    tempId: string,
    attachment: ChatAttachmentItem | null
  ) => {
    if (!activeId) return;
    const result = await sendChatMessage(activeId, text, attachment);
    if (activeThread.current !== activeId) return;
    setMessages((current) => {
      const confirmed = result.success ? result.message : null;
      if (confirmed && current.some((message) => message.id === confirmed.id)) {
        return current.filter((message) => message.id !== tempId);
      }
      return current.map((message) => message.id !== tempId
        ? message
        : confirmed ? { ...confirmed } : { ...message, pending: false, failed: true });
    });
    if (result.success) {
      playChatPopSound(); // petit « pop » discret d'envoi
      loadConversations();
    }
  };

  const send = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if ((!text && !pendingFile) || !activeId || sending) return;
    followLatest.current = true;
    setSending(true);
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const attachment = pendingFile;
    setMessages((current) => [
      ...current,
      {
        id: tempId, conversationId: activeId, senderId: "me", body: text,
        kind: "text", attachment, quote: null,
        createdAt: new Date().toISOString(), readAt: null, mine: true, pending: true,
      },
    ]);
    setDraft("");
    setPendingFile(null);
    await deliver(text, tempId, attachment);
    setSending(false);
  };

  const retry = async (message: LocalMessage) => {
    setMessages((current) =>
      current.map((m) => (m.id === message.id ? { ...m, pending: true, failed: false } : m))
    );
    await deliver(message.body, message.id, message.attachment || null);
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
    () => conversations.filter((item) =>
      (!onlyUnread || item.unread > 0) &&
      matchesChatSearch(listSearch, item.other.name, item.context?.title, item.course.title, item.lastMessagePreview)
    ),
    [conversations, onlyUnread, listSearch]
  );

  // ---- Devis : options, filtre de recherche et calcul en direct ----------
  const allQuoteOptions = useMemo(() => {
    if (!quoteOptions) return [] as Array<{
      key: string;
      kind: "course" | "product";
      id: string;
      title: string;
      priceUsd: number;
      image: string;
    }>;
    return [
      ...quoteOptions.courses.map((item) => ({
        key: `course:${item.id}`,
        kind: "course" as const,
        id: item.id,
        title: item.title,
        priceUsd: item.priceUsd,
        image: item.image || "",
      })),
      ...quoteOptions.products.map((item) => ({
        key: `product:${item.id}`,
        kind: "product" as const,
        id: item.id,
        title: item.title,
        priceUsd: item.priceUsd,
        image: item.image || "",
      })),
    ];
  }, [quoteOptions]);

  const filteredQuoteOptions = useMemo(() => {
    const needle = quoteSearch.trim().toLowerCase();
    if (!needle) return allQuoteOptions;
    return allQuoteOptions.filter((option) => option.title.toLowerCase().includes(needle));
  }, [allQuoteOptions, quoteSearch]);

  const selectedQuoteOption = allQuoteOptions.find((option) => option.key === quoteTarget) || null;
  const quoteOriginal = selectedQuoteOption ? selectedQuoteOption.priceUsd : 0;
  const quoteFinal = Math.max(0, quoteOriginal * (1 - quoteDiscount / 100));

  const contextKind = detail?.context?.kind || activeEntry?.context?.kind || "course";
  const contextTitle = detail?.context?.title || detail?.course.title || activeEntry?.context?.title || activeEntry?.course.title;
  const contact = detail?.other || activeEntry?.other;
  const ThreadContextIcon = contextKind === "direct" ? MessageSquare : contextKind === "product" ? Package : BookOpen;

  return (
    <div ref={pageRef} className={styles.workspace} data-chat-theme={theme}>
      <aside aria-label="Liste des conversations" className={styles.sidebar} data-collapsed={Boolean(activeId)}>
        <header className={styles.listHeader}>
          <button type="button" onClick={leaveMessages} className={styles.iconButton} aria-label="Retour à l’accueil" title="Retour à l’accueil">
            <ArrowLeft size={19} aria-hidden="true" />
          </button>
          <div className={styles.listHeading}>
            <span className={styles.eyebrow}><LockKeyhole size={11} aria-hidden="true" /> Échanges privés</span>
            <h1>Messages</h1>
          </div>
          <ChatAppearance choice={theme} />
          <button type="button" onClick={loadConversations} className={styles.iconButton} aria-label="Actualiser les conversations" title="Actualiser les conversations">
            <RefreshCw size={17} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.listTools}>
          <label className={styles.searchField}>
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Rechercher dans les conversations" placeholder="Rechercher une conversation…" value={listSearch} onChange={(event) => setListSearch(event.target.value)} />
            {listSearch && <button type="button" onClick={() => setListSearch("")} aria-label="Effacer la recherche"><X size={15} aria-hidden="true" /></button>}
          </label>

          <div className={styles.roleFilters} role="group" aria-label="Type de conversation">
            {([["all", "Tous"], ["learner", "Mes échanges"], ["professional", "Mes clients"]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={roleFilter === key} onClick={() => {
                if (roleFilter === key) return;
                setListLoading(true);
                setRoleFilter(key);
              }}>{label}</button>
            ))}
          </div>
          <div className={styles.statusFilters} role="group" aria-label="État de la conversation">
            <button type="button" aria-pressed={onlyUnread} onClick={() => setOnlyUnread((value) => !value)}><span aria-hidden="true" /> Non lues</button>
            <button type="button" aria-pressed={archivedView} onClick={() => {
              setListLoading(true);
              setArchivedView((value) => !value);
            }}><Archive size={15} aria-hidden="true" /> Archivées</button>
          </div>
        </div>

        <div className={styles.listScroll} aria-busy={listLoading}>
          {listError ? <p className={styles.errorNote} role="alert">{listError}</p> : listLoading ? (
            <div className={styles.loading} role="status">
              <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden="true" /> Chargement…
            </div>
          ) : visibleConversations.length === 0 ? (
            <div className={styles.emptyList}>
              <span className={styles.emptyIcon}><MessageSquare size={24} aria-hidden="true" /></span>
              <strong>{listSearch ? "Aucun résultat" : archivedView ? "Aucune conversation archivée" : onlyUnread ? "Tout est lu" : "Aucune conversation"}</strong>
              <p>{listSearch ? "Essayez un autre nom ou un autre sujet." : archivedView || onlyUnread ? "Vous pouvez revenir à toutes vos conversations." : "Vous pouvez contacter un formateur ou un vendeur depuis une formation ou un produit."}</p>
              {(listSearch || archivedView || onlyUnread) && (
                <button type="button" className={styles.textButton} onClick={() => {
                  setListSearch("");
                  setOnlyUnread(false);
                  if (archivedView) { setListLoading(true); setArchivedView(false); }
                }}>Réinitialiser les filtres</button>
              )}
            </div>
          ) : visibleConversations.map((item) => {
            const kind = item.context?.kind || "course";
            const Icon = kind === "product" ? Package : kind === "direct" ? MessageSquare : BookOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openConversation(item.id)}
                className={styles.threadButton}
                aria-current={activeId === item.id ? "true" : undefined}
                data-unread={item.unread > 0}
              >
                <span className={styles.avatar} aria-hidden="true">
                  {item.other.avatar ? <img src={item.other.avatar} alt="" /> : <span>{(item.other.name || "M").slice(0, 1).toUpperCase()}</span>}
                  {item.other.presence?.online && <i />}
                </span>
                <span className={styles.threadInfo}>
                  <span className={styles.threadTopline}>
                    <strong>{item.other.name}</strong>
                    {item.lastMessageAt && <time dateTime={item.lastMessageAt}>{formatActivity(item.lastMessageAt)}</time>}
                  </span>
                  <span className={styles.threadContext}><Icon size={13} aria-hidden="true" /><span>{item.context?.title || item.course.title || "Discussion privée"}</span></span>
                  <span className={styles.threadPreview}>
                    <span>{item.lastMessagePreview || "Aucun message pour le moment."}</span>
                    {item.unread > 0 && <span className={styles.unread} aria-label={item.unread + " non lus"}>{item.unread > 99 ? "99+" : item.unread}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className={styles.thread} data-empty={!activeId} aria-label="Conversation">
        {!activeId ? (
          <div className={styles.threadStage}>
            <div className={styles.emptyThread}>
              <span className={styles.emptyIcon}><MessageSquare size={31} aria-hidden="true" /></span>
              <h2>Choisissez une conversation</h2>
              <p>Retrouvez ici vos échanges privés autour d’une formation, d’un produit ou d’un service.</p>
            </div>
          </div>
        ) : threadError ? (
          <div className={styles.threadStage}>
            <div className={styles.emptyThread}>
              <p className={styles.errorNote} role="alert">{threadError}</p>
              <button type="button" onClick={closeConversation} className={styles.iconLabeled}><ArrowLeft size={17} aria-hidden="true" /> Retour aux conversations</button>
            </div>
          </div>
        ) : (
          <>
            <header className={styles.threadHeader}>
              <button type="button" onClick={closeConversation} className={styles.iconButton} aria-label="Retour aux conversations" title="Retour aux conversations">
                <ArrowLeft size={19} aria-hidden="true" />
              </button>
              <span className={styles.avatar} aria-hidden="true">
                {contact?.avatar ? <img src={contact.avatar} alt="" /> : <span>{(contact?.name || "M").slice(0, 1).toUpperCase()}</span>}
                {contact?.presence?.online && <i />}
              </span>
              <div className={styles.activeContact}>
                <h2>{contact?.name || "Conversation"}</h2>
                <div className={styles.activeMeta}>
                  {contact?.presence && <span data-online={contact.presence.online}>{formatPresence(contact.presence)}</span>}
                  {contextTitle && <span><ThreadContextIcon size={13} aria-hidden="true" /><span>{contextTitle}</span></span>}
                </div>
              </div>
              <ChatAppearance choice={theme} />

              <div className="relative shrink-0" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((open) => !open)}
                  className={styles.iconButton}
                  aria-label="Options de la conversation"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    className={styles.threadMenu}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={toggleArchive}
                      className={styles.menuItem}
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
                      className={styles.menuItem}
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-[#D69E25]" />
                      Marquer comme lu
                    </button>
                    {detail?.context?.kind !== "direct" && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={openCoursePage}
                        disabled={!(detail?.context?.slug || detail?.course.slug)}
                        className={styles.menuItem}
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#D69E25]" />
                        {(detail?.context?.kind || "course") === "product"
                          ? "Voir le produit"
                          : "Voir la formation"}
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={copyConversationLink}
                      className={styles.menuItem}
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#D69E25]" />
                      Copier le lien de la conversation
                    </button>
                    {(detail?.role === "instructor" || detail?.role === "vendor") && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={openQuote}
                        className={styles.menuItem}
                      >
                        <Receipt className="w-3.5 h-3.5 text-[#D69E25]" />
                        Établir un devis / une facture
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setReportOpen(true);
                      }}
                      className={styles.menuItem + " " + styles.danger}
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Signaler la conversation
                    </button>
                  </div>
                )}
              </div>
            </header>
            {/* Bandeau épinglé : contenus achetés (devis réglés ou achats existants) */}
            {purchase && (
              <div className={styles.purchaseStrip}>
                <div className="flex items-center gap-3">
                  <span className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    {purchase.targetType === "product" ? (
                      <Package className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <BookOpen className="w-4 h-4 text-emerald-400" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-black text-emerald-300 truncate">
                      Achat confirmé — {purchase.title}
                    </p>
                    <p className="text-[10px] text-emerald-200/70 font-semibold truncate">
                      Vous avez accès à ce contenu sur la plateforme.
                      {purchase.paidMinor
                        ? ` Payé ${(purchase.paidMinor / 100).toFixed(2)} ${purchase.currency}.`
                        : ""}
                    </p>
                  </div>
                  {purchase.slug && (
                    <a
                      href={`/${purchase.targetType === "product" ? "product" : "course"}/${encodeURIComponent(purchase.slug)}`}
                      className="shrink-0 px-3 py-2 rounded-xl bg-emerald-500 text-[#021231] text-[10px] font-black hover:bg-emerald-400 transition"
                    >
                      Ouvrir
                    </a>
                  )}
                </div>

                {purchases.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPurchasesOpen((open) => !open)}
                      className="w-full text-left text-[10px] font-black text-emerald-300 hover:underline"
                    >
                      {purchasesOpen
                        ? "Masquer les autres achats"
                        : `Voir les ${purchases.length - 1} autre${purchases.length > 2 ? "s" : ""} achat${purchases.length > 2 ? "s" : ""} de cette conversation`}
                    </button>
                    {purchasesOpen && (
                      <div className="space-y-1.5">
                        {purchases.slice(1).map((item) => (
                          <div
                            key={`${item.targetType}:${item.targetId}`}
                            className="flex items-center gap-2 rounded-xl bg-[#011D46]/60 border border-emerald-500/20 px-2.5 py-2"
                          >
                            {item.targetType === "product" ? (
                              <Package className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span className="min-w-0 flex-1 text-[10px] font-bold text-emerald-100 truncate">
                              {item.title}
                            </span>
                            {item.paidMinor ? (
                              <span className="shrink-0 text-[9px] font-black text-emerald-300">
                                {(item.paidMinor / 100).toFixed(2)} {item.currency}
                              </span>
                            ) : null}
                            {item.slug && (
                              <a
                                href={`/${item.targetType === "product" ? "product" : "course"}/${encodeURIComponent(item.slug)}`}
                                className="shrink-0 px-2 py-1 rounded-lg bg-emerald-500 text-[#021231] text-[9px] font-black hover:bg-emerald-400 transition"
                              >
                                Ouvrir
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Zone des messages : SEULE partie qui défile (barre de défilement masquée) */}
            <div className={styles.threadStage}>
            <div ref={scrollRef} onScroll={(event) => {
              const element = event.currentTarget;
              const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 72;
              followLatest.current = nearBottom;
              setAwayFromLatest(!nearBottom);
            }} className={styles.messageScroll} role="log" aria-label="Messages de la conversation" aria-live="polite" aria-busy={threadLoading}>
              {hasMore && (
                <div className="text-center pb-2">
                  <button
                    type="button"
                    onClick={loadOlder}
                    disabled={loadingOlder}
                    className={styles.textButton}
                  >
                    {loadingOlder ? "Chargement…" : "Charger les messages plus anciens"}
                  </button>
                </div>
              )}
              {threadLoading && messages.length === 0 && (
                <div className={styles.loading}>
                  <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement de la
                  conversation…
                </div>
              )}
              {!threadLoading && messages.length === 0 && (
                <div className={styles.firstMessage}>
                  <span className={styles.emptyIcon}><MessageSquare size={24} aria-hidden="true" /></span>
                  <strong>Commencez la conversation</strong>
                  <p>{contextKind === "course" ? "Posez votre question sur la formation." : contextKind === "product" ? "Posez votre question sur le produit." : "Écrivez votre premier message."}</p>
                </div>
              )}
              {messages.map((message, index) => {
                const previous = index > 0 ? messages[index - 1] : null;
                const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
                return (
                  <React.Fragment key={message.id}>
                    {newDay && (
                      <div className={styles.dayDivider}>
                        <time dateTime={message.createdAt}>{formatDay(message.createdAt)}</time>
                      </div>
                    )}
                    {/* ===== Devis / facture (carte dédiée, payable par le client) ===== */}
                    {message.quote && (
                      <div className="flex justify-center py-1">
                        <div className={styles.quoteCard}>
                          <div className="flex items-center gap-2 px-4 py-2.5 bg-[#D69E25]/10 border-b border-[#D69E25]/30">
                            <Receipt className="w-4 h-4 text-[#D69E25]" />
                            <span className="text-[11px] font-black text-[#D69E25] uppercase tracking-wide">
                              Devis / Facture
                            </span>
                            <span
                              className={`ml-auto text-[9px] font-black px-2 py-0.5 rounded-full ${
                                message.quote.status === "paid"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : message.quote.status === "pending"
                                    ? "bg-[#D69E25]/20 text-[#D69E25]"
                                    : "bg-slate-600/30 text-slate-300"
                              }`}
                            >
                              {message.quote.status === "paid"
                                ? "PAYÉ"
                                : message.quote.status === "pending"
                                  ? "EN ATTENTE"
                                  : message.quote.status === "ordered"
                                    ? "EN COURS"
                                    : "ANNULÉ"}
                            </span>
                          </div>
                          <div className="px-4 py-3 space-y-1.5">
                            <p className="text-xs font-black text-white">{message.quote.title}</p>
                            <div className="flex items-end gap-2">
                              {message.quote.finalMinor < message.quote.originalMinor && (
                                <span className="text-[11px] text-slate-500 line-through font-semibold">
                                  {(message.quote.originalMinor / 100).toFixed(2)} {message.quote.currency}
                                </span>
                              )}
                              <span className="text-lg font-black text-[#D69E25]">
                                {(message.quote.finalMinor / 100).toFixed(2)} {message.quote.currency}
                              </span>
                              {message.quote.finalMinor < message.quote.originalMinor && (
                                <span className="text-[10px] font-black text-emerald-400">
                                  −{Math.round((1 - message.quote.finalMinor / message.quote.originalMinor) * 100)} %
                                </span>
                              )}
                            </div>
                            {!message.mine && message.quote.status === "pending" && (
                              <button
                                type="button"
                                onClick={() => payQuote(message.quote!.id)}
                                className="mt-2 w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-[11px] font-black hover:bg-amber-400 transition"
                              >
                                Payer maintenant
                              </button>
                            )}
                            {message.mine && message.quote.status === "pending" && (
                              <p className="text-[10px] text-slate-400 font-semibold">
                                En attente de paiement du client.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {!message.quote && (
                    <div className={styles.messageLine} data-mine={message.mine}>
                      {!message.mine && (
                        <button
                          type="button"
                          onClick={() => report(message)}
                          className={styles.reportButton}
                          title="Signaler ce message"
                          aria-label="Signaler ce message"
                        >
                          <Flag className="w-3 h-3" />
                        </button>
                      )}
                      <div
                        className={styles.bubble}
                        data-failed={Boolean(message.failed)}
                      >
                        {/* Pièce jointe : image (visionneuse interne), PDF (téléchargement) */}
                        {message.attachment &&
                          (message.attachment.type.startsWith("image/") ? (
                            <button
                              type="button"
                              onClick={() => setLightbox(message.attachment!.url)}
                              className="block mb-1.5 cursor-zoom-in"
                              title="Agrandir l'image"
                            >
                              <img
                                src={message.attachment.url}
                                alt={message.attachment.name}
                                className={styles.messageImage}
                                loading="lazy"
                              />
                            </button>
                          ) : (
                            <a
                              href={message.attachment.url}
                              target="_blank"
                              rel="noreferrer"
                              download={message.attachment.name}
                              className={styles.attachment}
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate">{message.attachment.name}</span>
                            </a>
                          ))}
                        {message.body && <span>{message.body}</span>}
                        <span
                          className={styles.messageMeta}
                        >
                          <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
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
                          {/* Accusé de lecture : double coche BLEUE si vu, simple si envoyé */}
                          {message.mine && !message.pending && !message.failed && (
                            message.readAt ? (
                              <CheckCheck size={15} className={styles.receiptRead} aria-label="Lu" />
                            ) : (
                              <Check size={13} aria-label="Envoyé" />
                            )
                          )}
                        </span>
                      </div>
                    </div>
                    )}
                  </React.Fragment>
                );
              })}

            </div>
            </div>

            {awayFromLatest && (
              <button type="button" className={styles.textButton} onClick={jumpToLatest}>
                Aller aux derniers messages
              </button>
            )}

            {notice && (
              <p className={styles.notice} role="status">
                {notice}
              </p>
            )}

            {/* Composeur FIXE : ne défile jamais avec les messages */}
            <form
              onSubmit={send}
              className={styles.composer} aria-label="Composer un message"
            >
              {/* Aperçu de la pièce jointe avant envoi */}
              {pendingFile && (
                <div className={styles.pendingFile}>
                  {pendingFile.type.startsWith("image/") ? (
                    <img
                      src={pendingFile.url}
                      alt={pendingFile.name}
                      className="w-12 h-12 rounded-lg object-cover border border-slate-700"
                    />
                  ) : (
                    <span className="w-12 h-12 rounded-lg bg-white/5 border border-slate-700 flex items-center justify-center">
                      <FileText className="w-5 h-5 text-[#D69E25]" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold text-white truncate">{pendingFile.name}</p>
                    <p className="text-[9px] text-slate-400 font-semibold">
                      {(pendingFile.size / 1024).toFixed(0)} Ko — prêt à envoyer
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingFile(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                    aria-label="Retirer la pièce jointe"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className={styles.composerRow}>
                {/* Pièce jointe : photo / capture / PDF */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                  className="hidden"
                  onChange={(e) => onPickFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || sending}
                  className={styles.iconButton}
                  title="Joindre une photo ou un PDF"
                  aria-label="Joindre un fichier"
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                </button>

                {/* Devis / facture : réservé au formateur ou au vendeur du fil */}
                {(detail?.role === "instructor" || detail?.role === "vendor") && (
                  <button
                    type="button"
                    onClick={openQuote}
                    disabled={sending}
                    className={styles.iconButton}
                    title="Établir un devis / une facture"
                    aria-label="Établir un devis"
                  >
                    <Receipt className="w-4 h-4" />
                  </button>
                )}

                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  rows={1}
                  maxLength={2000}
                  placeholder="Écrivez votre message…"
                  aria-label="Votre message"
                  className={styles.composerInput}
                />
                <button
                  type="submit"
                  disabled={sending || (!draft.trim() && !pendingFile)}
                  className={styles.sendButton}
                  aria-label="Envoyer le message"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </div>
            </form>

            {/* Fenêtre : avertissement sécurité (1re visite) */}
            {safetyOpen && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                <div className="w-full max-w-sm rounded-2xl bg-[#011D46] border border-[#D69E25]/40 p-5 space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="w-11 h-11 rounded-2xl bg-[#D69E25]/15 border border-[#D69E25]/40 flex items-center justify-center shrink-0">
                      <ShieldAlert className="w-5 h-5 text-[#D69E25]" />
                    </span>
                    <h3 className="text-sm font-black text-white">Paiements en sécurité</h3>
                  </div>
                  <div className="space-y-2 text-[11px] leading-relaxed text-slate-300">
                    <p>
                      <strong className="text-[#D69E25]">Payez toujours sur FORTIA HUB.</strong> Tout
                      paiement effectué en dehors de la plateforme (WhatsApp, réseaux sociaux, lien
                      externe, virement direct) vous expose à une <strong>arnaque</strong> et ne peut
                      être ni protégé ni remboursé.
                    </p>
                    <p>
                      Un formateur ou un vendeur sérieux ne vous demandera jamais de payer hors de la
                      plateforme. Les devis et factures reçus ici se règlent directement dans la
                      conversation.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={dismissSafety}
                    className="w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-[11px] font-black hover:bg-amber-400 transition"
                  >
                    J&apos;ai compris
                  </button>
                </div>
              </div>
            )}

            {/* Fenêtre : signaler la conversation */}
            {reportOpen && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                <div className="w-full max-w-md rounded-2xl bg-[#011D46] border border-red-500/30 p-5 space-y-3 max-h-[90vh] overflow-y-auto">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-red-400" /> Signaler la conversation
                    </h3>
                    <button
                      type="button"
                      onClick={() => setReportOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                      aria-label="Fermer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {[
                      ["arnaque", "Arnaque / paiement hors plateforme"],
                      ["contenu", "Contenu inapproprié ou mensonger"],
                      ["insultes", "Insultes / harcèlement"],
                      ["spam", "Spam ou sollicitation abusive"],
                      ["autre", "Autre (je décris ci-dessous)"],
                    ].map(([value, label]) => (
                      <label
                        key={value}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold cursor-pointer transition ${
                          reportReason === value
                            ? "border-red-400/60 bg-red-500/10 text-white"
                            : "border-slate-700 text-slate-300 hover:border-slate-500"
                        }`}
                      >
                        <input
                          type="radio"
                          name="report-reason"
                          checked={reportReason === value}
                          onChange={() => setReportReason(value)}
                          className="accent-red-500"
                        />
                        {label}
                      </label>
                    ))}
                  </div>

                  <textarea
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Décrivez ce qui s'est passé…"
                    className="w-full bg-[#021231] border border-slate-700 rounded-xl px-3 py-2.5 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-red-400"
                  />

                  <div className="space-y-2">
                    <p className="text-[10px] font-bold text-slate-400">
                      Captures d&apos;écran (preuves) — {reportShots.length}/4
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {reportShots.map((url, index) => (
                        <span key={`${url}-${index}`} className="relative">
                          <img
                            src={url}
                            alt="capture"
                            className="w-16 h-16 rounded-lg object-cover border border-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() => setReportShots((c) => c.filter((_, i) => i !== index))}
                            className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center"
                            aria-label="Retirer la capture"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      {reportShots.length < 4 && (
                        <>
                          <input
                            ref={reportInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => onPickShot(e.target.files?.[0] || null)}
                          />
                          <button
                            type="button"
                            onClick={() => reportInputRef.current?.click()}
                            className="w-16 h-16 rounded-lg border border-dashed border-slate-600 text-slate-400 hover:text-white hover:border-red-400 transition flex items-center justify-center"
                            aria-label="Ajouter une capture"
                          >
                            <Paperclip className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={submitReport}
                    disabled={reportBusy}
                    className="w-full py-2.5 rounded-xl bg-red-500 text-white text-[11px] font-black hover:bg-red-400 transition disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {reportBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                    Envoyer le signalement
                  </button>
                  <p className="text-[9px] text-slate-500 leading-relaxed">
                    Votre signalement est transmis à la modération avec l&apos;extrait des derniers
                    messages et vos captures. Un e-mail de confirmation vous sera envoyé.
                  </p>
                </div>
              </div>
            )}
            {/* Fenêtre : établir un devis (formateur / vendeur) */}
            {quoteOpen && (
              <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                <div className="w-full max-w-md rounded-2xl bg-[#011D46] border border-[#D69E25]/40 p-5 space-y-3 max-h-[90vh] overflow-y-auto">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#D69E25]" /> Établir un devis
                    </h3>
                    <button
                      type="button"
                      onClick={() => setQuoteOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                      aria-label="Fermer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {!quoteOptions ? (
                    <p className="text-[11px] text-slate-400 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#D69E25]" /> Chargement de vos
                      contenus…
                    </p>
                  ) : allQuoteOptions.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Vous n&apos;avez pas encore de formation ou de produit publié à proposer.
                    </p>
                  ) : quoteStep === "review" && selectedQuoteOption ? (
                    <>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                        Revue avant envoi
                      </p>
                      <div className="rounded-2xl border border-[#D69E25]/40 bg-[#021231] overflow-hidden">
                        <div className="flex items-center gap-3 p-3">
                          {selectedQuoteOption.image ? (
                            <img
                              src={selectedQuoteOption.image}
                              alt=""
                              className="w-14 h-14 rounded-xl object-cover border border-slate-700 shrink-0"
                            />
                          ) : (
                            <span className="w-14 h-14 rounded-xl bg-white/5 border border-slate-700 flex items-center justify-center shrink-0">
                              {selectedQuoteOption.kind === "product" ? (
                                <Package className="w-5 h-5 text-[#D69E25]" />
                              ) : (
                                <BookOpen className="w-5 h-5 text-[#D69E25]" />
                              )}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-black text-white truncate">
                              {selectedQuoteOption.title}
                            </p>
                            <p className="text-[10px] text-slate-400 font-semibold">
                              {selectedQuoteOption.kind === "product"
                                ? "Produit numérique"
                                : "Formation"}
                            </p>
                          </div>
                        </div>
                        <div className="px-3 pb-3 space-y-1 border-t border-slate-800 pt-2">
                          <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                            <span>Prix d&apos;origine</span>
                            <span className="line-through">{quoteOriginal.toFixed(2)} USD</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-emerald-400 font-bold">
                            <span>Réduction ({quoteDiscount} %)</span>
                            <span>− {(quoteOriginal - quoteFinal).toFixed(2)} USD</span>
                          </div>
                          <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                            <span className="text-[11px] font-black text-white">Montant de la facture</span>
                            <span className="text-lg font-black text-[#D69E25]">
                              {quoteFinal.toFixed(2)} USD
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="text-[10px] text-slate-400 leading-relaxed">
                        Le client recevra cette facture dans le chat et pourra la régler
                        directement (paiement sécurisé sur FORTIA HUB). L&apos;accès au contenu est
                        débloqué dès le paiement confirmé.
                      </p>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setQuoteStep("select")}
                          className="flex-1 py-2.5 rounded-xl border border-slate-700 text-slate-300 text-[11px] font-black hover:border-slate-500 transition"
                        >
                          Modifier
                        </button>
                        <button
                          type="button"
                          onClick={submitQuote}
                          disabled={quoteBusy}
                          className="flex-1 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-[11px] font-black hover:bg-amber-400 transition disabled:opacity-60 flex items-center justify-center gap-2"
                        >
                          {quoteBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Send className="w-4 h-4" />
                          )}
                          Envoyer le devis
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Recherche */}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          value={quoteSearch}
                          onChange={(e) => setQuoteSearch(e.target.value)}
                          placeholder="Rechercher une formation ou un produit…"
                          className="w-full bg-[#021231] border border-slate-700 rounded-xl pl-8 pr-3 py-2.5 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-[#D69E25]"
                        />
                      </div>

                      {/* Cartes des contenus (image + titre + prix) */}
                      <div className="max-h-56 overflow-y-auto scrollbar-none space-y-1.5 pr-1">
                        {filteredQuoteOptions.length === 0 ? (
                          <p className="text-[11px] text-slate-400 text-center py-6">
                            Aucun contenu ne correspond à votre recherche.
                          </p>
                        ) : (
                          filteredQuoteOptions.map((option) => (
                            <button
                              key={option.key}
                              type="button"
                              onClick={() => setQuoteTarget(option.key)}
                              className={`w-full flex items-center gap-2.5 rounded-xl border p-2 text-left transition ${
                                quoteTarget === option.key
                                  ? "border-[#D69E25] bg-[#D69E25]/10"
                                  : "border-slate-700 hover:border-slate-500"
                              }`}
                            >
                              {option.image ? (
                                <img
                                  src={option.image}
                                  alt=""
                                  className="w-11 h-11 rounded-lg object-cover border border-slate-700 shrink-0"
                                  loading="lazy"
                                />
                              ) : (
                                <span className="w-11 h-11 rounded-lg bg-white/5 border border-slate-700 flex items-center justify-center shrink-0">
                                  {option.kind === "product" ? (
                                    <Package className="w-4 h-4 text-[#D69E25]" />
                                  ) : (
                                    <BookOpen className="w-4 h-4 text-[#D69E25]" />
                                  )}
                                </span>
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="block text-[11px] font-bold text-white truncate">
                                  {option.title}
                                </span>
                                <span className="block text-[10px] text-slate-400 font-semibold">
                                  {option.kind === "product" ? "Produit numérique" : "Formation"}
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] font-black text-[#D69E25]">
                                {option.priceUsd.toFixed(2)} USD
                              </span>
                              {quoteTarget === option.key && (
                                <Check className="w-4 h-4 text-[#D69E25] shrink-0" />
                              )}
                            </button>
                          ))
                        )}
                      </div>

                      {/* Réduction + calcul en direct du montant à payer */}
                      {selectedQuoteOption && (
                        <div className="rounded-xl bg-[#021231] border border-slate-700 p-3 space-y-2">
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                            <span>Réduction accordée</span>
                            <span className="text-[#D69E25]">{quoteDiscount} %</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={90}
                            step={5}
                            value={quoteDiscount}
                            onChange={(e) => setQuoteDiscount(Number(e.target.value))}
                            className="w-full accent-[#D69E25]"
                          />
                          <div className="space-y-1 pt-1 border-t border-slate-700">
                            <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
                              <span>Prix d&apos;origine</span>
                              <span className="line-through">{quoteOriginal.toFixed(2)} USD</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-emerald-400 font-bold">
                              <span>Réduction ({quoteDiscount} %)</span>
                              <span>− {(quoteOriginal - quoteFinal).toFixed(2)} USD</span>
                            </div>
                            <div className="flex items-center justify-between pt-1 border-t border-slate-700">
                              <span className="text-[11px] font-black text-white">Le client paiera</span>
                              <span className="text-base font-black text-[#D69E25]">
                                {quoteFinal.toFixed(2)} USD
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setQuoteStep("review")}
                        disabled={!quoteTarget}
                        className="w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-[11px] font-black hover:bg-amber-400 transition disabled:opacity-60"
                      >
                        Continuer — vérifier le devis
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

          </>
        )}
      </section>

      {/* ===== Visionneuse d'image (aucun lien / URL affiché) ===== */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Aperçu de l'image"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition"
            aria-label="Fermer l'aperçu"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightbox}
            alt="Aperçu"
            className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
