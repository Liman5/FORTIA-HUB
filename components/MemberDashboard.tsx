"use client";

import { QrCodeImage } from "@/components/ui/QrCodeImage";
import React, { useState, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import { UserProfile, MarketplaceOrder, TrainingCenter } from '../types';
import { apiDeleteAccount, apiToggleTwoFactor, apiGetTwoFactorStatus, apiTwoFactorSetup } from '../services/api';
import { uploadFileToR2 } from '../lib/services/clientUpload';
import { apiWritePlatform } from '../lib/services/platformWrite';
import { usePwaInstall, promptInstall } from '../lib/pwa/pwaStore';
import {
  getNotifSettings,
  saveNotifSettings,
  getNotificationPermission,
  requestNotificationPermission,
  playNotificationSound,
  subscribeToPush,
  unsubscribeFromPush,
  isPushSupported,
} from '../lib/services/appNotifications';
import { 
  User, 
  BookOpen, 
  CreditCard, 
  CheckCircle, 
  Settings, 
  ShieldCheck,
  Trash2,
  AlertTriangle,
  Lock,
  Loader2,
  X,
  ShoppingBag,
  Wallet,
  Bell,
  KeyRound,
  Smartphone,
  Check,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  LogOut,
  LifeBuoy,
  Moon,
  Sun,
} from 'lucide-react';
import { fetchUnreadSummary } from '@/lib/services/messagingClient';
import { registerFcmToken, unregisterFcmToken, getFcmLastError } from '@/lib/services/fcmClient';
import { ProfileHeader } from '@/components/member/ProfileHeader';
import { MemberArt } from '@/components/member/MemberArt';
import m from '@/components/member/MemberExperience.module.css';
import { useFavorites } from '@/lib/store/favoritesStore';
import { ProfilePersonalCard } from '@/components/member/ProfilePersonalCard';
import { useTheme } from '../lib/store/ThemeProvider';

interface MemberDashboardProps {
  user: UserProfile;
  onLogout?: () => void;
  initialTab?: 'payments' | 'settings';
  orders?: MarketplaceOrder[];
  onOpenVendor?: () => void;
  onOpenInstructor?: () => void;
  providerProfileManager?: React.ReactNode;
  isProviderApproved?: boolean;
  providerTypeLabel?: string;
  hasApprovedStore?: boolean;
  /** Une boutique existe mais est encore en attente d'approbation admin. */
  hasPendingStore?: boolean;
  hasSuspendedStore?: boolean;
  hasProviderProfile?: boolean;
  vendorSales?: number;
  instructorStatus?: TrainingCenter['status'];
  kycStatus?: UserProfile['kycStatus'];
  isAdmin?: boolean;
  /** Ouvre la modale de soumission / suivi du dossier KYC. */
  onOpenKyc?: () => void;
  badgeType?: 'green' | 'gold' | 'none';
  onUpdateProfile?: (updates: Partial<UserProfile>) => void;
}

export const MemberDashboard: React.FC<MemberDashboardProps> = ({
  user,
  onLogout,
  initialTab = 'settings',
  orders = [],
  onOpenVendor,
  onOpenInstructor,
  providerProfileManager,
  isProviderApproved = false,
  providerTypeLabel = 'Freelance',
  hasApprovedStore = false,
  hasPendingStore = false,
  hasSuspendedStore = false,
  hasProviderProfile = false,
  vendorSales,
  instructorStatus,
  kycStatus,
  isAdmin = false,
  onOpenKyc,
  badgeType,
  onUpdateProfile
}) => {
  const { isDarkMode, toggleTheme } = useTheme();
  const [editSignal, setEditSignal] = useState(0);
  /* Favoris : compteur partagé avec la page /favorites (même store). */
  const { count: favoritesCount } = useFavorites();
  const [activeTab, setActiveTab] = useState<'payments' | 'settings'>(initialTab || 'settings');
  const [isProviderFormOpen, setIsProviderFormOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [confirmCheckbox, setConfirmCheckbox] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletionSuccessNotice, setDeletionSuccessNotice] = useState<string | null>(null);

  // ===== Upload Photo de Profil =====
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarSuccess, setAvatarSuccess] = useState(false);

  // ===== Notifications & App (système) =====
  const { isInstalled: pwaInstalled } = usePwaInstall();
  // Valeurs initiales stables (indépendantes de window) pour éviter tout
  // mismatch d'hydratation SSR ; les vraies valeurs sont chargées après montage.
  const [notifSettings, setNotifSettings] = useState<{ enabled: boolean; sound: boolean }>({
    enabled: true,
    sound: true,
  });
  const [notifPermission, setNotifPermission] = useState<string>("unsupported");
  const [notifBusy, setNotifBusy] = useState(false);

  React.useEffect(() => {
    setNotifSettings(getNotifSettings());
    setNotifPermission(getNotificationPermission());
  }, []);

  // ===== Push : appareils abonnés + test d'envoi (diagnostic) =====
  const [pushDevices, setPushDevices] = useState<{ fcm: number; webpush: number; total: number } | null>(null);
  const [pushTestMsg, setPushTestMsg] = useState('');
  const [pushTesting, setPushTesting] = useState(false);
  const [fcmLastError, setFcmLastError] = useState('');

  const refreshPushStatus = React.useCallback(async () => {
    setFcmLastError(getFcmLastError());
    try {
      const res = await fetch('/api/push/status', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) setPushDevices(json.devices);
    } catch {
      // silencieux
    }
  }, []);

  React.useEffect(() => {
    refreshPushStatus();
  }, [refreshPushStatus]);

  const handleTestPush = async () => {
    setPushTesting(true);
    setPushTestMsg('');
    try {
      const res = await fetch('/api/push/test', { method: 'POST' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setPushTestMsg(json?.error || 'Test impossible.');
      } else {
        const total = Number(json.devices?.total || 0);
        setPushTestMsg(
          total > 0
            ? `Notification envoyée sur ${total} appareil(s) — FCM : ${json.devices.fcm}, Web Push : ${json.devices.webpush}.`
            : "Aucun appareil abonné : appuyez d'abord sur « Autoriser » sur cet appareil."
        );
      }
      refreshPushStatus();
    } catch {
      setPushTestMsg('Connexion impossible.');
    }
    setPushTesting(false);
  };

  // ===== Messagerie : compteur de messages non lus (badge numéroté) =====
  const [chatUnread, setChatUnread] = useState(0);
  React.useEffect(() => {
    let mounted = true;
    const load = async () => {
      const summary = await fetchUnreadSummary();
      if (mounted) setChatUnread(summary.total);
    };
    load();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") load();
    }, 25000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  // ===== Sécurité : 2FA =====
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean>(false);
  const [twofaLoading, setTwofaLoading] = useState(false);
  const [twofaOtp, setTwofaOtp] = useState('');
  const [twofaModal, setTwofaModal] = useState<null | 'enable' | 'disable'>(null);
  const [twofaMessage, setTwofaMessage] = useState<string | null>(null);
  const [twofaError, setTwofaError] = useState<string | null>(null);
  const [twofaOtpSent, setTwofaOtpSent] = useState(false);
  const [twofaSetup, setTwofaSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);

  // Charger l'état 2FA depuis le serveur
  React.useEffect(() => {
    let mounted = true;
    apiGetTwoFactorStatus().then((res) => {
      if (mounted) setTwoFactorEnabled(res.enabled);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const refreshNotifPermission = () => {
    setNotifPermission(getNotificationPermission());
  };

  const handleEnableNotifications = async () => {
    setNotifBusy(true);
    const permission = await requestNotificationPermission();
    setNotifPermission(permission);
    if (permission === 'granted') {
      // Canal principal : Web Push VAPID. FCM en appoint si VAPID échoue.
      const pushOk = await subscribeToPush();
      if (!pushOk) await registerFcmToken();
      refreshPushStatus();
    }
    setNotifSettings(getNotifSettings());
    setNotifBusy(false);
  };

  const handleToggleNotifEnabled = async () => {
    const next = !notifSettings.enabled;
    updateNotifSetting({ enabled: next });

    if (next) {
      // Activation : autorise puis abonne au Web Push
      if (getNotificationPermission() === 'granted') {
        await subscribeToPush();
      } else {
        await handleEnableNotifications();
      }
    } else {
      // Désactivation : résilie l'abonnement Web Push et le jeton FCM
      await unsubscribeFromPush();
      await unregisterFcmToken();
    }
    setNotifSettings(getNotifSettings());
  };

  const updateNotifSetting = (partial: Partial<ReturnType<typeof getNotifSettings>>) => {
    const next = { ...getNotifSettings(), ...partial };
    saveNotifSettings(next);
    setNotifSettings(next);
    if (partial.sound === true) {
      playNotificationSound();
    }
  };

  const handleInstallApp = () => {
    promptInstall();
  };

  // ===== 2FA TOTP (Google Authenticator) =====
  const beginTwoFactorSetup = async () => {
    setTwofaMessage(null);
    setTwofaError(null);
    setTwofaLoading(true);
    const res = await apiTwoFactorSetup();
    setTwofaLoading(false);
    if (!res.success || !res.secret) {
      setTwofaError(res.error || "Impossible de générer la clé 2FA.");
      return;
    }
    setTwofaSetup({ secret: res.secret, otpauthUrl: res.otpauthUrl || "" });
  };

  const copyTwoFactorSecret = async () => {
    if (!twofaSetup?.secret) return;
    try {
      await navigator.clipboard.writeText(twofaSetup.secret);
      setTwofaMessage("Clé secrète copiée ! Collez-la dans Google Authenticator.");
    } catch {
      setTwofaMessage("Impossible de copier automatiquement : sélectionnez la clé manuellement.");
    }
  };

  const confirmTwoFactorToggle = async () => {
    if (!twofaModal) return;
    if (!/^\d{6}$/.test(twofaOtp.trim())) {
      setTwofaError("Le code Google Authenticator doit comporter exactement 6 chiffres.");
      return;
    }
    setTwofaLoading(true);
    setTwofaMessage(null);
    setTwofaError(null);
    const enable = twofaModal === 'enable';
    const res = await apiToggleTwoFactor(enable, twofaOtp.trim());
    setTwofaLoading(false);
    if (!res.success) {
      setTwofaError(res.error || "Impossible de modifier la 2FA.");
      return;
    }
    setTwoFactorEnabled(enable);
    setTwofaModal(null);
    setTwofaOtpSent(false);
    setTwofaOtp('');
    setTwofaSetup(null);
    setTwofaMessage(enable
      ? "Authentification à deux facteurs activée : Google Authenticator vous demandera un code à chaque connexion."
      : "Authentification à deux facteurs désactivée.");
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError(null);
    setAvatarSuccess(false);
    
    // Validations
    if (!file.type.startsWith("image/")) {
      setAvatarError("Veuillez sélectionner un fichier image (JPG, PNG, WebP...)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError("L'image ne doit pas dépasser 5 Mo");
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const entityId = user?.id || `user-${Date.now()}`;
      const result = await uploadFileToR2(file, "site-media", entityId, true);
      if (!result.success) {
        setAvatarError(result.error || "Échec de l'upload de la photo");
        setIsUploadingAvatar(false);
        return;
      }
      // Mettre à jour l'avatar dans le store
      if (onUpdateProfile) {
        onUpdateProfile({ avatar: result.url });
      }
      // Persister l'URL R2 dans Supabase (table users.avatar)
      if (user?.id) {
        apiWritePlatform("update-profile", {
          id: user.id,
          avatar: result.url,
        }).then((res) => {
          if (!res.success) {
            console.warn("[Avatar] Non persisté en base Supabase:", res.error);
          }
        });
      }
      setAvatarSuccess(true);
      setTimeout(() => setAvatarSuccess(false), 3000);
    } catch (error) {
      setAvatarError("Erreur lors de l'upload de la photo");
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const handleInitiateAccountDeletion = async () => {
    if (!confirmCheckbox) return;
    setIsDeleting(true);
    const res = await apiDeleteAccount(user.email);
    setIsDeleting(false);
    if (res.success) {
      setDeletionSuccessNotice(
        "Votre demande de suppression est enregistrée. La suppression définitive interviendra après un délai de rétention de 7 jours minimum. Vous pouvez annuler la demande pendant ce délai."
      );
    }
  };

  const handleCancelAccountDeletion = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch("/api/account/deletion", { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success) {
        setDeletionSuccessNotice("Votre demande de suppression a été annulée.");
        setConfirmCheckbox(false);
      } else {
        setDeletionSuccessNotice(data?.error || "Annulation impossible.");
      }
    } catch {
      setDeletionSuccessNotice("Annulation impossible. Vérifiez votre connexion.");
    } finally {
      setIsDeleting(false);
    }
  };

  const enrolledIds = user?.enrolledCourseIds ?? [];
  const purchasedIds = user?.purchasedProductIds ?? [];
  const earnedCertificates = user?.earnedCertificates ?? [];
  const buyerEmail = user?.email?.toLowerCase();
  const myOrders = orders.filter(order => order.buyerUserId && user?.id
    ? order.buyerUserId === user.id : !!buyerEmail && order.buyerEmail?.toLowerCase() === buyerEmail);
  const paymentHistory = [
    ...myOrders.map(order => ({
      id: order.id, date: order.createdAt, amount: Number(order.amountUsd) || 0,
      method: order.paymentGateway, items: [order.productTitle].filter(Boolean),
      status: order.status, orderNumber: order.orderNumber,
    })),
    ...(user?.paymentHistory ?? []).map(payment => ({ ...payment, orderNumber: '' })),
  ].filter((payment, index, records) => records.findIndex(record => record.id === payment.id) === index);
  const mergedProductIds = new Set(purchasedIds.filter(Boolean));
  for (const order of myOrders) if (order.productId && order.status === 'Payé' && (!order.saleScope || order.saleScope === 'digital_product')) mergedProductIds.add(order.productId);
  const profileUnlocked = !!providerProfileManager;
  const storeCanAccess = hasApprovedStore;
  const storePending = !hasApprovedStore && hasPendingStore;
  const storeCanApply = !hasApprovedStore && !hasPendingStore && !hasSuspendedStore && isProviderApproved;
  const instructorUnlocked = isProviderApproved;
  if (!user) return <section className={m.scope}><p className={m.feedback} role="status">Chargement de votre espace membre…</p></section>;

  return (
    <section className={m.scope}>
      <div className={m.wrap}>
        <ProfileHeader user={user} badgeType={badgeType} kycStatus={kycStatus ?? user.kycStatus}
          onOpenKyc={onOpenKyc}
          stats={{ courses: new Set(enrolledIds.filter(Boolean)).size, certificates: earnedCertificates.length, purchases: mergedProductIds.size, favorites: favoritesCount }}
          onEdit={() => {
            setActiveTab("settings");
            setEditSignal(value => value + 1);
            window.requestAnimationFrame(() => document.getElementById("coordonnees")?.scrollIntoView({ block: "start" }));
          }}
        />

        <div className={m.accountGrid}>
          <div className={m.accountPrimary}>
            <div className={m.tabs} aria-label="Sections du compte">
              <button type="button" className={m.tab} aria-pressed={activeTab === "settings"} data-current={activeTab === "settings"} onClick={() => setActiveTab("settings")}>
                <Settings className={m.icon} /> Paramètres
              </button>
              <button type="button" className={m.tab} aria-pressed={activeTab === "payments"} data-current={activeTab === "payments"} onClick={() => setActiveTab("payments")}>
                <CreditCard className={m.icon} /> Paiements
              </button>
            </div>
            {activeTab === "payments" && (
              <section className={m.panel} aria-label="Historique de paiement">
                <div className={m.heading}><h2>Historique des paiements</h2><Link href="/library?onglet=receipts">Mes reçus PDF</Link></div>
                {!paymentHistory.length ? (
                  <div className={m.surface + " " + m.empty}><MemberArt motif="receipts" /><h3>Aucun paiement enregistré</h3><p className={m.muted}>Vos paiements et leur statut apparaîtront ici.</p></div>
                ) : (
                  <ul className={m.surface + " " + m.rows}>{paymentHistory.map(pay => (
                    <li key={pay.id} className={m.row}>
                      <span className={m.iconBox}><Wallet className={m.icon} /></span>
                      <div className={m.rowText}>
                        <strong>{(pay.items || []).join(" · ") || "Paiement Fortia Hub"}</strong>
                        <p className={m.muted}>{[pay.orderNumber || pay.id, pay.date, pay.method].filter(Boolean).join(" · ")}</p>
                        <span className={m.muted}>{pay.status}</span>
                      </div>
                      <span className={m.receiptAmount}>{new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD" }).format(pay.amount)}</span>
                    </li>
                  ))}</ul>
                )}
              </section>
            )}
            {activeTab === "settings" && <div className="space-y-3 ibx-profile-page">
              <div id="coordonnees" className="scroll-mt-20">
                <ProfilePersonalCard user={{ ...user, kycStatus: kycStatus ?? user.kycStatus }} editSignal={editSignal}
                  onSaved={updates => onUpdateProfile?.(updates)} fileInputRef={fileInputRef}
                  onAvatarChange={handleAvatarChange} isUploadingAvatar={isUploadingAvatar}
                  avatarError={avatarError} avatarSuccess={avatarSuccess} />
              </div>

              <details className={m.surface + " " + m.settingsGroup}>
                <summary><span className="inline-flex items-center gap-2"><Bell className={m.icon} /> Notifications et application</span><ChevronDown /></summary>
                <div className={m.settingsBody}>
                              {/* ===== SECTION NOTIFICATIONS & APPLICATION ===== */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-4">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#D69E25]" />
                <span>Notifications & Application</span>
              </h3>

              {/* Statut permission */}
              <div className="flex items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">Notifications système</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {notifPermission === 'granted'
                      ? isPushSupported()
                        ? 'Autorisées + Web Push actif : alertes même lorsque l\u2019app est fermée.'
                        : 'Autorisées — vous recevez les alertes comme une vraie app.'
                      : notifPermission === 'denied'
                      ? 'Bloquées par le navigateur (paramètres du site).'
                      : notifPermission === 'unsupported'
                      ? 'Non supportées sur ce navigateur / cette app.'
                      : 'Permission non demandée. Autorisez pour recevoir les alertes.'}
                  </p>
                </div>
                <button
                  onClick={handleEnableNotifications}
                  disabled={notifBusy || notifPermission === 'granted'}
                  className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black transition disabled:opacity-60 ${
                    notifPermission === 'granted'
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-400'
                      : 'bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] hover:brightness-110'
                  }`}
                >
                  {notifBusy ? 'Demande...' : notifPermission === 'granted' ? 'Autorisée ✓' : 'Autoriser'}
                </button>
              </div>

              {/* Appareils abonnés + test d'envoi */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">Appareils notifiés</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {pushDevices
                      ? pushDevices.total > 0
                        ? `${pushDevices.total} appareil(s) abonné(s) — FCM : ${pushDevices.fcm}, Web Push : ${pushDevices.webpush}.`
                        : "Aucun appareil abonné pour ce compte. Appuyez sur « Autoriser » sur l'appareil à notifier."
                      : "Vérification des appareils…"}
                  </p>
                  {pushTestMsg && (
                    <p className="text-xs font-semibold text-emerald-600 mt-1">{pushTestMsg}</p>
                  )}
                  {pushDevices && pushDevices.fcm === 0 && (
                    <p className="text-xs font-semibold text-amber-600 mt-1">
                      Mode Web Push classique actif (FCM indisponible sur cet appareil
                      {fcmLastError ? ` : ${fcmLastError}` : ""}).
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestPush}
                  disabled={pushTesting}
                  className="shrink-0 px-4 py-2 rounded-xl text-xs font-black border border-[#D69E25]/50 text-[#D69E25] hover:bg-[#D69E25]/10 transition disabled:opacity-60"
                >
                  {pushTesting ? 'Envoi…' : 'Tester'}
                </button>
              </div>

              {/* Aide : afficher les notifications en surimpression (pop-up) */}
              <div className="bg-[#D69E25]/5 p-4 rounded-xl border border-[#D69E25]/25 space-y-1.5">
                <p className="text-xs font-bold text-[#D69E25]">
                  Voir les notifications s&apos;afficher à l&apos;écran (pop-up)
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  L&apos;autorisation se demande automatiquement à l&apos;ouverture de
                  l&apos;application (bouton « Autoriser » du navigateur). Pour que la
                  notification <strong>apparaisse en grand sur l&apos;écran</strong> (et pas
                  seulement l&apos;icône dans la barre d&apos;état), Android doit autoriser les
                  pop-ups pour Chrome / FORTIA HUB :{" "}
                  <em>Paramètres → Applications → Chrome (ou FORTIA HUB) → Notifications →
                  catégorie « Sites » → activer « Afficher en superposition »</em>. Sur iPhone :
                  ajoutez d&apos;abord l&apos;application à l&apos;écran d&apos;accueil.
                </p>
                {notifPermission === 'denied' && (
                  <p className="text-xs text-red-500 font-semibold leading-relaxed">
                    Les notifications sont bloquées pour ce site : dans le navigateur, touchez
                    l&apos;icône 🔒 (à côté de l&apos;adresse) → Notifications → Autoriser, puis
                    rechargez la page.
                  </p>
                )}
              </div>

              {/* Toggle réception des alertes */}
              <div className="flex items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">Recevoir les alertes</p>
                  <p className="text-xs text-slate-500 mt-0.5">Activer ou désactiver les notifications de l'application.</p>
                </div>
                <button
                  onClick={handleToggleNotifEnabled}
                  className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black transition border ${
                    notifSettings.enabled
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : 'bg-white/5 border-white/15 text-slate-600'
                  }`}
                >
                  {notifSettings.enabled ? 'Activé' : 'Désactivé'}
                </button>
              </div>

              {/* Toggle sonnerie */}
              <div className="flex items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">Sonnerie personnalisée</p>
                  <p className="text-xs text-slate-500 mt-0.5">Jouer la sonnerie FORTIA lors de chaque notification.</p>
                </div>
                <button
                  onClick={() => updateNotifSetting({ sound: !notifSettings.sound })}
                  className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black transition border ${
                    notifSettings.sound
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : 'bg-white/5 border-white/15 text-slate-600'
                  }`}
                >
                  {notifSettings.sound ? 'Son activé' : 'Silencieux'}
                </button>
              </div>

              {/* Télécharger l'application */}
              {!pwaInstalled ? (
                <div className="flex items-center justify-between gap-3 bg-[#D69E25]/5 p-4 rounded-xl border border-[#D69E25]/30">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#D69E25]">Application FORTIA HUB</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Téléchargez l'app pour un accès rapide et les notifications système.
                    </p>
                  </div>
                  <button
                    onClick={handleInstallApp}
                    className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] font-black text-xs hover:brightness-110 active:scale-95 transition shadow-md"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Télécharger
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs font-bold text-emerald-400">
                  <Check className="w-4 h-4 shrink-0" />
                  Application installée : accès rapide et notifications système disponibles.
                </div>
              )}
            </div>


                </div>
              </details>

              <details className={m.surface + " " + m.settingsGroup}>
                <summary><span className="inline-flex items-center gap-2"><ShieldCheck className={m.icon} /> Sécurité du compte</span><ChevronDown /></summary>
                <div className={m.settingsBody + " space-y-3"}>
                              {/* ===== SECTION SÉCURITÉ : 2FA ===== */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-4">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#D69E25]" />
                <span>Sécurité : Authentification à deux facteurs (2FA)</span>
              </h3>

              <div className="flex items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">Protection 2FA du compte</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {twoFactorEnabled
                      ? 'Activée — un code par e-mail vous sera demandé à chaque connexion.'
                      : 'Désactivée — vos connexions ne demandent que le mot de passe.'}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setTwofaMessage(null);
                    setTwofaError(null);
                    setTwofaModal(twoFactorEnabled ? 'disable' : 'enable');
                    setTwofaSetup(null);
                    setTwofaOtp('');
                    setTwofaMessage(null);
                    setTwofaError(null);
                  }}
                  className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black transition border ${
                    twoFactorEnabled
                      ? 'bg-red-500/15 border-red-500/40 text-red-400 hover:bg-red-500/25'
                      : 'bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] hover:brightness-110'
                  }`}
                >
                  {twoFactorEnabled ? 'Désactiver' : 'Activer'}
                </button>
              </div>

              {twofaMessage && (
                <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs font-semibold text-emerald-400">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  {twofaMessage}
                </div>
              )}
              {twofaError && (
                <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-xs font-semibold text-red-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {twofaError}
                </div>
              )}
            </div>


                              <div className="bg-red-50 border border-red-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-slate-900">Zone de Danger : Suppression du Compte</h4>
                  <p className="text-xs text-red-400">Procédure de suppression définitive sous 7 jours</p>
                </div>
              </div>

              <div className="bg-white/[0.03] p-4 rounded-xl border border-red-200 text-xs text-slate-500 space-y-2">
                <p className="font-semibold text-red-400">⚠️ Règles de suppression :</p>
                <ul className="list-disc pl-5 space-y-1 text-xs text-slate-500">
                  <li>Délai de <strong className="text-slate-900">7 jours</strong> avant toute suppression.</li>
                  <li>Vous pouvez <strong className="text-slate-900">annuler la demande</strong> pendant ce délai.</li>
                  <li>Suppression <strong className="text-slate-900">définitive</strong> de toutes vos données.</li>
                </ul>
              </div>

              <button
                onClick={() => { setConfirmCheckbox(false); setIsDeleteModalOpen(true); }}
                className="px-5 py-3 bg-red-600 hover:bg-red-500 text-slate-900 font-extrabold text-xs rounded-xl transition flex items-center gap-2 shadow-lg shadow-red-500/20"
              >
                <Trash2 className="w-4 h-4" />
                <span>Demander la suppression définitive (Délai 7 jours)</span>
              </button>
            </div>

                </div>
              </details>
            </div>}
          </div>

          <aside className={m.accountSide} aria-label="Raccourcis et espaces professionnels">
            <section className={m.surface + " " + m.professional} aria-labelledby="compte-pro">
              <div className={m.proHeading}>
                <div><span className={m.eyebrow}>Activité professionnelle</span><h2 id="compte-pro">Mes espaces</h2>
                  <p className={m.muted}>{!isProviderApproved ? "Vérifiez votre identité avant d’ouvrir un espace." : "Retrouvez vos outils professionnels sans quitter votre compte."}</p>
                </div>
                <MemberArt motif="account" />
              </div>

              {!isProviderApproved && onOpenKyc && <button type="button" onClick={onOpenKyc} className={m.proAction}>
                <span className={m.iconBox}><ShieldCheck className={m.icon} /></span>
                <span><strong>{kycStatus === "en_attente" ? "Suivre ma vérification" : kycStatus === "rejete" ? "Corriger mon dossier" : "Vérifier mon identité"}</strong>
                  <small>{kycStatus === "en_attente" ? "Dossier en attente de validation" : "Vérification KYC"}</small></span>
                <ChevronRight className={m.icon} />
              </button>}

              <button type="button" className={m.proAction} disabled={storePending || hasSuspendedStore}
                onClick={() => storeCanAccess || storeCanApply ? onOpenVendor?.() : onOpenKyc?.()}>
                <span className={m.iconBox}><ShoppingBag className={m.icon} /></span>
                <span><strong>{storeCanAccess ? "Accéder à ma boutique" : storePending ? "Boutique en attente" : hasSuspendedStore ? "Boutique suspendue" : "Devenir vendeur"}</strong>
                  <small>{storePending ? "En attente d’approbation" : hasSuspendedStore ? "L’accès à la boutique est suspendu" : storeCanAccess && typeof vendorSales === "number" ? String(vendorSales) + (vendorSales === 1 ? " vente enregistrée" : " ventes enregistrées") : storeCanApply || storeCanAccess ? "Vendre vos produits numériques" : "Vérification requise"}</small></span>
                {storeCanAccess || storeCanApply ? <ChevronRight className={m.icon} /> : <Lock className={m.icon} />}
              </button>

              <button type="button" className={m.proAction} disabled={instructorStatus === "banned"}
                onClick={() => instructorUnlocked ? onOpenInstructor?.() : onOpenKyc?.()}>
                <span className={m.iconBox}><BookOpen className={m.icon} /></span>
                <span><strong>{instructorStatus === "active" && instructorUnlocked ? "Accéder à mon espace formateur" : instructorStatus === "banned" || instructorStatus === "suspended" ? "Centre de formation suspendu" : instructorStatus === "pending" && instructorUnlocked ? "Suivre l’ouverture de mon centre" : "Devenir formateur"}</strong>
                  <small>{instructorStatus === "banned" ? "Accès suspendu" : instructorUnlocked ? "Formations et espace pédagogique" : "Vérification requise"}</small></span>
                {instructorUnlocked && instructorStatus !== "banned" ? <ChevronRight className={m.icon} /> : <Lock className={m.icon} />}
              </button>

              <button type="button" className={m.proAction} aria-expanded={profileUnlocked ? isProviderFormOpen : undefined}
                aria-controls={profileUnlocked ? "provider-profile-section" : undefined}
                onClick={() => profileUnlocked ? setIsProviderFormOpen(value => !value) : onOpenKyc?.()}>
                <span className={m.iconBox}><User className={m.icon} /></span>
                <span><strong>{profileUnlocked && hasProviderProfile ? "Gérer mon profil " + providerTypeLabel.toLowerCase() : "Devenir freelance"}</strong>
                  <small>{profileUnlocked ? "Profil public et prestations" : "Vérification requise"}</small></span>
                {profileUnlocked ? <ChevronDown className={m.icon} /> : <Lock className={m.icon} />}
              </button>
            </section>

            <section className={m.surface} aria-label="Accès rapides">
              <Link className={m.settingsLink} href="/messages"><span className={m.iconBox}><MessageSquare className={m.icon} /></span>
                <span><strong>Messages</strong><small>Vos conversations privées</small></span>{chatUnread > 0 && <span className={m.badge}>{chatUnread > 99 ? "99+" : chatUnread}</span>}<ChevronRight className={m.icon} />
              </Link>
              <button type="button" className={m.settingsLink} onClick={toggleTheme}><span className={m.iconBox}>{isDarkMode ? <Moon className={m.icon} /> : <Sun className={m.icon} />}</span>
                <span><strong>Préférence de thème</strong><small>{isDarkMode ? "Sombre · Passer au thème clair" : "Clair · Passer au thème sombre"}</small></span><ChevronRight className={m.icon} />
              </button>
              <a className={m.settingsLink} href="mailto:support@fortiahub.com"><span className={m.iconBox}><LifeBuoy className={m.icon} /></span>
                <span><strong>Assistance</strong><small>Contacter l’équipe Fortia Hub</small></span><ChevronRight className={m.icon} />
              </a>
              {isAdmin && <Link className={m.settingsLink} href="/admin"><span className={m.iconBox}><ShieldCheck className={m.icon} /></span>
                <span><strong>Administration</strong><small>Espace réservé</small></span><ChevronRight className={m.icon} />
              </Link>}
              {onLogout && <button type="button" className={m.settingsLink} onClick={onLogout}><span className={m.iconBox}><LogOut className={m.icon} /></span>
                <span><strong>Se déconnecter</strong></span><ChevronRight className={m.icon} />
              </button>}
            </section>
          </aside>
        </div>

        {profileUnlocked && <section id="provider-profile-section" hidden={!isProviderFormOpen} aria-label="Mon profil professionnel">
          {isProviderFormOpen ? providerProfileManager : null}
        </section>}
      </div>
      {/* ===== DELETE MODAL ===== */}
      <AnimatePresence>
        {isDeleteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="relative bg-[#021231] border-2 border-red-500/60 rounded-3xl max-w-md w-full p-6 text-white space-y-5 shadow-2xl shadow-red-500/10"
            >
              <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-red-500/60 to-transparent" />
              
              <button
                onClick={() => setIsDeleteModalOpen(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-red-500/20 text-red-400 border border-red-500/40 flex items-center justify-center mx-auto">
                  <Trash2 className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-black text-white">Confirmation de Suppression (7 jours)</h3>
                <p className="text-xs text-slate-300">
                  Vous êtes sur le point d'initier la suppression irréversible du compte <strong className="text-amber-300">{user.email}</strong>.
                </p>
              </div>

              {deletionSuccessNotice ? (
                <div className="p-4 bg-emerald-950/90 border border-emerald-500 rounded-2xl text-emerald-200 text-xs space-y-2 text-center">
                  <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto" />
                  <p className="font-bold">{deletionSuccessNotice}</p>
                  <button
                    type="button"
                    onClick={handleCancelAccountDeletion}
                    disabled={isDeleting}
                    className="mt-2 px-4 py-2 rounded-xl bg-white/10 border border-white/20 text-white font-bold text-[11px] hover:bg-white/20 disabled:opacity-40"
                  >
                    Annuler ma demande de suppression
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3.5 bg-red-950/80 border border-red-500/60 rounded-xl text-red-200 text-xs space-y-1.5">
                    <p className="font-bold flex items-center gap-1.5 text-red-300">
                      <Lock className="w-4 h-4" /> Délai de rétention obligatoire
                    </p>
                    <p className="text-[11px] text-red-200/90 leading-relaxed">
                      Votre compte reste accessible pendant <strong>7 jours</strong>. Vous pouvez annuler la demande à tout moment pendant ce délai. La suppression définitive interviendra au plus tôt après ces 7 jours.
                    </p>
                  </div>

                  <label className="flex items-start gap-2.5 cursor-pointer bg-white/[0.03] p-3 rounded-xl border border-white/10">
                    <input
                      type="checkbox"
                      checked={confirmCheckbox}
                      onChange={(e) => setConfirmCheckbox(e.target.checked)}
                      className="mt-0.5 rounded border-slate-600 text-red-600 focus:ring-red-500"
                    />
                    <span className="text-[11px] text-slate-300 leading-snug">
                      Je confirme vouloir supprimer mon compte et je comprends qu'un délai de rétention de 7 jours s'applique.
                    </span>
                  </label>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsDeleteModalOpen(false)}
                      className="flex-1 py-2.5 bg-white/5 border border-white/10 text-slate-300 font-bold text-xs rounded-xl hover:bg-white/10 transition"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={!confirmCheckbox || isDeleting}
                      onClick={handleInitiateAccountDeletion}
                      className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white font-black text-xs rounded-xl transition flex items-center justify-center gap-1.5 shadow-lg shadow-red-500/20"
                    >
                      {isDeleting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Enregistrement...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="w-4 h-4" />
                          <span>Confirmer (7 jours)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ===== MODAL 2FA (code de sécurité) ===== */}
      <AnimatePresence>
        {twofaModal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="relative bg-[#021231] border-2 border-[#D69E25]/60 rounded-3xl max-w-md w-full p-6 text-white space-y-5 shadow-2xl shadow-[#D69E25]/10"
            >
              <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#D69E25]/60 to-transparent" />

              <button
                onClick={() => {
                  setTwofaModal(null);
                  setTwofaOtpSent(false);
                  setTwofaOtp('');
                  setTwofaSetup(null);
                  setTwofaError(null);
                  setTwofaMessage(null);
                }}
                className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg transition"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#D69E25]/20 text-[#D69E25] border border-[#D69E25]/40 flex items-center justify-center mx-auto">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-black text-white">
                  {twofaModal === 'enable' ? 'Activer la 2FA (Google Authenticator)' : 'Désactiver la 2FA'}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {twofaModal === 'enable'
                    ? 'Scannez le QR Code ou copiez la clé secrète dans Google Authenticator, puis saisissez le code affiché pour confirmer.'
                    : 'Saisissez le code à 6 chiffres actuellement affiché dans Google Authenticator pour confirmer la désactivation.'}
                </p>
              </div>

              {twofaMessage && (
                <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-[11px] font-semibold text-emerald-400">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  {twofaMessage}
                </div>
              )}
              {twofaError && (
                <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-[11px] font-semibold text-red-400">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {twofaError}
                </div>
              )}

              {twofaModal === 'enable' && !twofaSetup ? (
                <button
                  type="button"
                  onClick={beginTwoFactorSetup}
                  disabled={twofaLoading}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] font-black text-xs rounded-xl hover:brightness-110 transition shadow-lg disabled:opacity-50"
                >
                  {twofaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  {twofaLoading ? 'Génération…' : '1. Générer ma clé secrète'}
                </button>
              ) : twofaModal === 'enable' && twofaSetup ? (
                <div className="space-y-4">
                  {twofaSetup.otpauthUrl && (
                    <div className="flex justify-center">
                      <QrCodeImage
                        value={twofaSetup.otpauthUrl}
                        alt="QR Code Google Authenticator"
                        className="h-40 w-40 rounded-xl p-2"
                      />
                    </div>
                  )}
                  <div>
                    <p className="text-[10px] font-bold text-slate-300 mb-1">Clé secrète à copier :</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 bg-[#011D46] border border-[#D69E25]/50 rounded-lg px-3 py-2 text-[11px] font-mono text-amber-300 break-all select-all">
                        {twofaSetup.secret}
                      </code>
                      <button
                        type="button"
                        onClick={copyTwoFactorSecret}
                        className="shrink-0 px-3 py-2 bg-[#D69E25] text-[#021231] font-black text-[11px] rounded-lg"
                      >
                        Copier
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Google Authenticator → « + » → « Saisir une clé » → collez cette clé.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={twofaOtp}
                      onChange={(e) => setTwofaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="2. Saisir les 6 chiffres de Google Authenticator"
                      className="w-full bg-[#011D46] border border-[#D69E25]/60 text-center font-mono text-sm tracking-widest text-amber-300 rounded-xl px-4 py-3 focus:outline-none focus:border-[#D69E25]"
                    />
                    <button
                      type="button"
                      onClick={confirmTwoFactorToggle}
                      disabled={twofaLoading || !twofaOtp}
                      className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] font-black text-xs rounded-xl hover:brightness-110 transition shadow-lg disabled:opacity-50"
                    >
                      {twofaLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Vérification…
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          Activer la 2FA
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={twofaOtp}
                    onChange={(e) => setTwofaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Code Google Authenticator (6 chiffres)"
                    className="w-full bg-[#011D46] border border-[#D69E25]/60 text-center font-mono text-sm tracking-widest text-amber-300 rounded-xl px-4 py-3 focus:outline-none focus:border-[#D69E25]"
                  />
                  <button
                    type="button"
                    onClick={confirmTwoFactorToggle}
                    disabled={twofaLoading || !twofaOtp}
                    className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-[#D69E25] to-[#AB6F10] text-[#021231] font-black text-xs rounded-xl hover:brightness-110 transition shadow-lg disabled:opacity-50"
                  >
                    {twofaLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Vérification…
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        Confirmer la désactivation
                      </>
                    )}
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
};