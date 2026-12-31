"use client";

import {DraftList} from "./learning/Studio";

import {studioRequest} from "@/lib/services/studioDrafts";
import {weight} from "@/lib/data/studio";
import {defaultRule,pedagogy} from "@/lib/data/pedagogy";
import React, { useState, useRef, useEffect } from "react";
import {
  GraduationCap,
  Plus,
  Video,
  HardDrive,
  DollarSign,
  Users,
  Trash2,
  EyeOff,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Loader2,
  BookOpen,
  Download,
  UploadCloud,
  Camera,
  Pencil,
  TrendingUp,
  X,
  BadgeCheck,
  Copyright,
  ShieldCheck,
  FileCheck,
  FileText,
  AlertTriangle,
  Info,
} from "lucide-react";
import { TrainingCenter, Course, InstructorStoragePurchase } from "@/lib/types";
import { CategorySelect, buildCourseCategoryOptions } from "@/components/CategorySelect";
import { useCatalog } from "@/lib/store/domains/contexts";
import { uploadCourseVideoDirect, uploadFileToR2, deleteFileFromR2, resolveStorageUrl } from "@/lib/services/clientUpload";
import { hashSecret } from "@/lib/services/offlineVideo";
import { SuccessConfirmationModal } from "./SuccessConfirmationModal";
import { SellerOverview } from "./dashboard/SellerOverview";
import {CourseInsights} from "./learning/CourseInsights";
import { InstructorCourseList } from "./InstructorCourseList";
import { CourseEditorPreview } from "./CoursePreview";
import { formatDisplayPrice } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import w from "./InstructorWorkspace.module.css";
import { useAppStore } from "@/lib/store/AppStore";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import { clearCache } from "@/lib/services/api/http";

interface InstructorDashboardProps {
  embedded?: boolean;
  section?: "lectures" | "drafts" | "students" | "storage" | "settings";
  center: TrainingCenter | null;
  /** Identifiant du compte connecté : permet de retrouver ses formations même
   *  si aucun centre de formation n'a encore été enregistré. */
  userId?: string;
  courses: Course[];
  storagePurchases: InstructorStoragePurchase[];
  isUserLoggedIn: boolean;
  userEmail?: string;
  onCreateCenter: (data: { centerName: string; description: string }) => Promise<{success:boolean;error?:string}>;
  onAddCourse: (
    course: Course
  ) => Promise<{ success: boolean; id?: string; error?: string }> | void;
  onUpdateCourse: (
    courseId: string,
    updates: Partial<Course>
  ) => Promise<{ success: boolean; id?: string; error?: string }> | void;
  onSuspendCourse: (courseId: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onBuyStorage: (center: TrainingCenter, amountGb: number, amountUsd: number) => void;
  onActivateCenter?: (center: TrainingCenter) => Promise<{success:boolean;error?:string}>;
  onOpenAuthModal: () => void;
}

export const InstructorDashboard: React.FC<InstructorDashboardProps> = ({
  center: providedCenter, section, embedded = false,
  userId,
  courses,
  storagePurchases,
  isUserLoggedIn,
  userEmail,
  onCreateCenter,
  onAddCourse,
  onUpdateCourse,
  onSuspendCourse,
  onDeleteCourse,
  onBuyStorage,
  onActivateCenter,
  onOpenAuthModal,
}) => {
  const [localTab, setActiveTab] = useState<"overview" | "lectures" | "drafts" | "students" | "earnings" | "storage" | "settings">("overview");
  const activeTab = embedded ? (section || "lectures") : localTab;
  const [showCenterSetup, setShowCenterSetup] = useState(false);
  useEffect(() => { if (providedCenter?.id) setShowCenterSetup(false); }, [providedCenter?.id]);

  const [centerName, setCenterName] = useState("");
  const [centerDesc, setCenterDesc] = useState("");

 const goToCourseForm=()=>window.location.assign("/instructor/studio");
 const editCourse=(course:Course)=>window.location.assign("/instructor/studio?course="+course.id);
 const askDeleteCourse=(id:string,title?:string)=>{if(confirm("Retirer « "+title+" » de la vente ? Les acheteurs conservent leur accès."))onSuspendCourse(id)};
 const [storage,loadStorage]=useState<{plans:{gb:number;usd:number}[];reserved:number;inventory:{contentType:string;size:number}[]}>();
 useEffect(()=>{if(embedded)return;const tab=new URLSearchParams(location.search).get("tab");if(tab==="courses")setActiveTab("lectures");if(tab==="students")setActiveTab("students");if(tab==="storage"||tab==="lectures"||tab==="drafts")setActiveTab(tab)},[embedded]);

  // Formations rattachées au compte connecté (même sans centre enregistré)
  const ownedCourses = (courses || []).filter((c) => !!userId && c.instructorId === userId);

  /**
   * Espace de travail : le centre enregistré du formateur, ou — s'il a déjà
   * publié des formations — un espace provisoire qui lui permet de les voir et
   * de les gérer. Aucun champ n'est inventé (valeurs vides / neutres).
   * ⚠️ Ce calcul doit précéder tout `useState`/`useEffect` qui lit `center`.
   */
  const center: TrainingCenter | null =
    providedCenter && providedCenter.id
      ? providedCenter
      : ownedCourses.length > 0
        ? {
            id: "",
            ownerId: userId || "",
            centerName: "Mon Espace Formateur",
            slug: "",
            description: "",
            logo: "",
            banner: "",
            status: "pending",
            isVerified: false,
            feePaid: false,
            feeAmountUsd: 0,
            storageQuotaGb: 4,
            storageUsedBytes: 0,
            createdAt: "",
          }
        : providedCenter;

  // Image de couverture : upload fichier (pas seulement URL)

  // === Identité du centre : présentation (le visuel vient du profil membre) ===
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileBio, setProfileBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  // Règles de la plateforme (petit bouton d'information anti-abus)
  const [showRules, setShowRules] = useState(false);
  // Photo du centre : import R2 + aperçu immédiat (temps réel)
  const logoFileRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string>("");
  const { setTrainingCenters, refreshPlatformData, siteContent } = useAppStore();

  /** Applique la mise à jour du centre dans le store (affichage instantané). */
  const patchCenter = (updates: Partial<TrainingCenter>) => {
    if (!center?.id) return;
    setTrainingCenters((prev) =>
      prev.map((c) => (c.id === center.id ? { ...c, ...updates } : c))
    );
  };

  /** Import de la photo du centre dans Cloudflare R2 puis enregistrement. */
  const handleLogoUpload = async (file?: File) => {
    if (!file) return;
    if (!center?.id) {
      alert("Créez d'abord votre centre de formation.");
      return;
    }
    // Aperçu instantané (avant même la fin de l'upload)
    const localUrl = URL.createObjectURL(file);
    setLogoPreview(localUrl);
    setUploadingLogo(true);
    try {
      // Bucket public "store-images" (autorise aux formateurs connectés) :
      // plus besoin de session administrateur pour la photo du centre.
      const up = await uploadFileToR2(file, "store-images", center.id, true);
      if (!up.success || !up.url) {
        setLogoPreview("");
        alert(up.error || "Import de l'image impossible.");
        return;
      }
      const saved = await apiWritePlatform("update-training-center-config", {
        centerId: center.id,
        logo: up.url,
      });
      if ((saved as { success?: boolean })?.success) {
        patchCenter({ logo: up.url });
        clearCache(["marketplace", "catalog", "site"]);
        // Relecture serveur : la photo reste affichée après un rechargement.
        refreshPlatformData(true);
        setLogoPreview(up.url);
      } else {
        setLogoPreview("");
        alert((saved as { error?: string })?.error || "Enregistrement impossible.");
      }
    } finally {
      setUploadingLogo(false);
      if (logoFileRef.current) logoFileRef.current.value = "";
    }
  };



  /** Enregistre l'identité du centre (nom, présentation) puis rafraîchit. */
  const saveCenterProfile = async () => {
    if (!center?.id) {
      alert("Créez d'abord votre centre de formation.");
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiWritePlatform("update-training-center-config", {
        centerId: center.id,
        centerName: profileName.trim() || center.centerName,
        description: profileBio,
      });
      if ((res as { success?: boolean })?.success) {
        // Mise à jour IMMÉDIATE de l'affichage (plus de rechargement dépendant
        // du cache) : le nom et la présentation changent à l'écran sur-le-champ.
        patchCenter({
          centerName: profileName.trim() || center.centerName,
          description: profileBio,
        });
        clearCache(["marketplace", "catalog", "site"]);
        refreshPlatformData(true);
        setProfileSaved(true);
        window.setTimeout(() => {
          setProfileSaved(false);
          setIsProfileOpen(false);
        }, 1500);
      } else {
        alert((res as { error?: string })?.error || "Enregistrement impossible.");
      }
    } finally {
      setSavingProfile(false);
    }
  };
  // Quota de stockage réellement utilisé (quota plateforme du formateur)
  const [usedBytes, setUsedBytes] = useState<number>(() => Number(center?.storageUsedBytes || 0));
  useEffect(() => {
    setUsedBytes(Number(center?.storageUsedBytes || 0));
  }, [center?.id, center?.storageUsedBytes]);


  const myCourses = (courses ?? []).filter(course =>
    (!!userId && course.instructorId === userId) ||
    (!!center?.ownerId && course.instructorId === center.ownerId) ||
    (!!center?.id && course.centerId === center.id)
  );
  const totalStudents = myCourses.reduce((sum, course) => sum + (Number(course.studentsCount) || 0), 0);

  const quotaGb = center?.id ? Number(center.storageQuotaGb) : 0;
  const hasRealQuota = Number.isFinite(quotaGb) && quotaGb > 0;
  const usedGb = Math.max(0, usedBytes) / (1024 ** 3);
  const usedPct = hasRealQuota ? Math.min((usedGb / quotaGb) * 100, 100) : 0;
  const usedLabel = hasRealQuota ? usedGb.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " / " + quotaGb + " Go" : "Non renseigné";
  const money = useDisplayMoneyConfig(siteContent);
  const { rate } = money;
  const canActivateCenter = !!center?.id && center.status === "pending" && !!onActivateCenter;
  const [centerBusy,setCenterBusy]=useState(false);
  const [centerError,setCenterError]=useState("");
  const accountStoragePurchases = center?.ownerId ? storagePurchases.filter(purchase => purchase.instructorId === center.ownerId) : [];
 useEffect(()=>{if(center?.id&&activeTab==="storage")studioRequest({action:"info",draft:crypto.randomUUID(),center:center.id}).then(loadStorage).catch(()=>loadStorage(undefined))},[activeTab,center?.id]);


  async function appealCourse(course: Course) {
    const message = window.prompt("Expliquez pourquoi votre formation respecte les règles (contenu authentique, droits d’auteur, pas de fausses promesses…).", "");
    if (message === null) return;
    if (!message.trim()) {
      alert("La demande doit contenir une explication.");
      return;
    }
    const res = await apiWritePlatform("appeal-moderation", { targetType: "course", targetId: course.id, message: message.trim() });
    if (res.success) {
      alert("Demande d'examen envoyée à l'administration.");
      window.location.reload();
    } else alert(res.error || "Envoi impossible.");
  }


  if (!isUserLoggedIn) return (
    <div className={w.studioHero}>
      <span className={w.eyebrow}>Fortia Hub · Studio pédagogique</span>
      <div><h1>Espace formateur</h1><p>Connectez-vous pour gérer votre centre, publier vos formations et suivre leur activité.</p></div>
      <div><button type="button" className={w.primary} onClick={onOpenAuthModal}>Se connecter <ArrowRight className={w.icon} /></button></div>
    </div>
  );

  if (!center || showCenterSetup) return (
    <div className={w.frame}>
      <header className={w.studioHero}>
        <span className={w.eyebrow}>Fortia Hub · Studio pédagogique</span>
        <div><h1>Ouvrir un centre de formation</h1><p>Configurez votre espace pour publier vos cours et retrouver vos inscriptions au même endroit.</p></div>
        {showCenterSetup && <div><button type="button" className={w.heroSecondary} onClick={() => setShowCenterSetup(false)}><ArrowLeft className={w.icon} />Retour à mes formations</button></div>}
      </header>
      <div className={w.setupGrid}>
        <form className={w.panel + " " + w.structured} onSubmit={async event => {
          event.preventDefault();
          if(centerBusy)return;
          setCenterError("");
          if (!centerName.trim()) { alert("Veuillez indiquer le nom de votre centre."); return; }
          setCenterBusy(true);
          try{const result=await onCreateCenter({centerName:centerName.trim(),description:centerDesc});if(result.success)setShowCenterSetup(false);else setCenterError(result.error||"Création impossible.");}finally{setCenterBusy(false);}
        }}>
          <div><h2 className={w.sectionTitle}>Informations du centre</h2><p className={w.muted}>Votre nom de centre sera visible dans l’Académie.</p></div>
          <label className={w.formLabel}>Nom du centre <input type="text" required value={centerName} onChange={event => setCenterName(event.target.value)} placeholder="Ex. Académie Digital Pro" /></label>
          <label className={w.formLabel}>Présentation du centre <textarea rows={4} value={centerDesc} onChange={event => setCenterDesc(event.target.value)} placeholder="Présentez les formations que vous proposez." /></label>
          {centerError&&<p role="alert">{centerError}</p>}<div><button type="submit" disabled={centerBusy} className={w.primary}>{centerBusy?"Ouverture…":"Ouvrir mon centre"} <ArrowRight className={w.icon} /></button></div>
        </form>
        <aside className={w.panel + " " + w.setupExplainer}>
          <h2 className={w.sectionTitle}>Les prochaines étapes</h2>
          <ol>
            <li><span>1</span><div><strong>Créez votre centre</strong><p className={w.muted}>Indiquez son nom et sa présentation.</p></div></li>
            <li><span>2</span><div><strong>Activez votre espace</strong><p className={w.muted}>Votre vérification professionnelle suffit ; aucun paiement d’ouverture supplémentaire.</p></div></li>
            <li><span>3</span><div><strong>Préparez vos formations</strong><p className={w.muted}>Organisez vos chapitres, vos leçons et vos quiz.</p></div></li>
          </ol>
        </aside>
      </div>
    </div>
  );

  const centerStatus = !center.id ? "legacy" : center.status;
  const centerStatusText = !center.id ? "Centre non configuré" : center.status === "active" ? "Centre actif" :
    center.status === "suspended" || center.status === "banned" ? "Centre suspendu" : "Activation en attente";
  const courseListProps = {
    courses: myCourses, rate, onEdit: editCourse, onSuspend: onSuspendCourse, onDelete: askDeleteCourse,
    onAppeal: (course: Course) => void appealCourse(course), onCreate: goToCourseForm,
  };
  return (
    <div className={w.frame}>
      {(!embedded || activeTab === "settings") && <header className={embedded ? w.panel : w.studioHero}>
        <div className={w.centerIdentity}>
          <span className={w.picture}>
            {logoPreview || center.logo ? <img src={logoPreview || center.logo} alt="" /> : <GraduationCap size={26} />}
            {center.id && <button type="button" className={w.pictureButton} aria-label="Changer la photo du centre"
              disabled={uploadingLogo} onClick={() => logoFileRef.current?.click()}>
              {uploadingLogo ? <Loader2 className={w.icon + " motion-safe:animate-spin"} /> : <Camera className={w.icon} />}
            </button>}
          </span>
          <input ref={logoFileRef} type="file" accept="image/*" className="hidden" onChange={event => handleLogoUpload(event.target.files?.[0])} />
          <div><span className={w.eyebrow}>Centre de formation</span><h2>{center.centerName || "Mon centre de formation"}</h2>
            <span className={w.heroState} data-status={centerStatus}>{centerStatusText}</span>
            {center.description && <p className="line-clamp-2 mt-2">{center.description}</p>}
          </div>
        </div>
        <div className={w.heroActions}>
          {!embedded && <button type="button" className={w.primary} onClick={goToCourseForm}><Plus className={w.icon} />Créer une formation</button>}
          {center.id ? <button type="button" className={w.heroSecondary} onClick={() => {
            setProfileName(center.centerName); setProfileBio(center.description || ""); setIsProfileOpen(true);
          }}><Pencil className={w.icon} />Modifier le centre</button>
            : <button type="button" className={w.heroSecondary} onClick={() => setShowCenterSetup(true)}>Configurer mon centre</button>}
          <button type="button" className={w.heroSecondary} onClick={() => setShowRules(true)}><Info className={w.icon} />Règles de publication</button>
        </div>
      </header>}

      {!embedded && <nav className={w.nav} aria-label="Outils du formateur">
        {([
          ["overview", "Vue d’ensemble", TrendingUp],
          ["lectures", "Formations", BookOpen],
          ["drafts","Mes brouillons",Pencil],["students","Mes apprenants",Users],["earnings","Revenus",DollarSign],
          ["storage", "Stockage", HardDrive],
        ] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-pressed={activeTab === key} onClick={() => setActiveTab(key)}>
            <Icon className={w.icon} />{label}{key === "lectures" && <span className={w.navCount}>{myCourses.length}</span>}
          </button>
        ))}
      </nav>}
      {embedded && activeTab === "lectures" && <div className={w.headerRow}>
        <span className={w.muted}>{center.centerName} · {centerStatusText}</span>
        <button type="button" className={w.secondary} onClick={() => setShowRules(true)}><Info className={w.icon} />Règles de publication</button>
      </div>}

      {canActivateCenter && <div className={w.notice}>
        <div><strong>Activez votre centre</strong><p className={w.muted}>Votre identité professionnelle suffit. Reprenez votre centre historique sans nouvelle vérification ni frais.</p></div>
        <div>{centerError&&<p role="alert">{centerError}</p>}<button type="button" className={w.primary} disabled={centerBusy} onClick={async()=>{if(centerBusy||!onActivateCenter)return;setCenterBusy(true);setCenterError("");try{const result=await onActivateCenter(center);if(!result.success)setCenterError(result.error||"Activation impossible.");}finally{setCenterBusy(false)}}}>{centerBusy?"Activation…":"Activer mon centre"}</button></div>
      </div>}

      {activeTab === "overview" && <div className={w.structured}>
        <div className={w.summary}>
          {[
            { icon: BookOpen, name: "Formations rattachées", value: String(myCourses.length) },
            { icon: Users, name: "Inscriptions aux cours", value: myCourses.some(course => Number.isFinite(course.studentsCount)) ? String(totalStudents) : "—" },
            { icon: HardDrive, name: "Stockage", value: usedLabel },
          ].map(({ icon: Icon, name, value }) => <div key={name} className={w.stat}>
            <span className={w.statIcon}><Icon className={w.icon} /></span><div><strong>{value}</strong><p>{name}</p></div>
          </div>)}
        </div>
        <section className={w.panel} aria-label="Activité réelle"><SellerOverview role="instructor" /></section>
        <InstructorCourseList {...courseListProps} compact onViewAll={() => setActiveTab("lectures")} />
      </div>}
      {activeTab === "lectures" && <>
        <a href="/instructor/protection" className={w.secondary}><ShieldCheck className={w.icon}/>Suivi des formations accompagnées</a>
        <InstructorCourseList {...courseListProps}/>
        {embedded && myCourses.length > 0 && <details className={w.panel}><summary className={w.sectionTitle}>Statistiques par formation</summary><CourseInsights courses={myCourses}/></details>}
      </>}
 {activeTab==="drafts"&&userId&&<DraftList owner={userId}/>}
 {activeTab==="students"&&<><a href="/instructor/protection" className={w.secondary}><ShieldCheck className={w.icon}/>Calendrier et confirmations (Fortia Protection)</a><CourseInsights courses={myCourses}/></>}
 {activeTab==="earnings"&&<a href="/professional/wallet" className={w.primary}>Ouvrir FORTIA WALLET</a>}


      {activeTab === "storage" && <div className={w.structured}>
        <section className={w.panel}>
          <div className={w.headerRow}><div><h2 className={w.sectionTitle}>Stockage vidéo</h2><p className={w.muted}>{hasRealQuota ? usedLabel + " utilisés" : "Aucun quota confirmé pour cet espace."}</p></div><HardDrive className={w.icon} /></div>
          {hasRealQuota && <progress className={w.storageProgress} aria-label="Utilisation du stockage vidéo" value={usedPct} max={100} />}
        </section>
        {center.id ? <section className={w.panel}>
          <h2 className={w.sectionTitle}>Ajouter de l’espace</h2><p className={w.muted}>Vérifiez le montant définitif à l’étape du paiement.</p>
{!storage&&<small>Tarifs indisponibles ou en cours de chargement.</small>}
 {storage&&<><p>Réservé · {weight(storage.reserved)} · Disponible · {weight(Math.max(0,quotaGb*1024**3-usedBytes-storage.reserved))}</p>
 <p>{storage.inventory.length} fichiers vérifiés dans le studio</p><div className={w.planGrid}>{["video","audio","application/pdf","image"].map((mime,i)=>{const items=storage.inventory.filter(a=>a.contentType.startsWith(mime));return <div key={mime}>{["Vidéos","Audios","PDF","Images"][i]} · {items.length}<br/>{weight(items.reduce((n,x)=>n+x.size,0))}</div>})}</div></>}
 <div className={w.planGrid}>{storage?.plans.map(plan=>(
 <button key={plan.gb} className={w.secondary} onClick={()=>onBuyStorage(center,plan.gb,plan.usd)}><strong>+ {plan.gb} Go</strong><small>{formatDisplayPrice(plan.usd,money)} · permanent</small></button>
          ))}</div>
        </section> : <div className={w.notice}><div><strong>Configurez d’abord votre centre</strong><p className={w.muted}>Vous pourrez ensuite consulter et augmenter son quota.</p></div>
          <button type="button" className={w.secondary} onClick={() => setShowCenterSetup(true)}>Configurer mon centre</button>
        </div>}
        {accountStoragePurchases.length > 0 && <section className={w.panel}>
          <h2 className={w.sectionTitle}>Historique d’achat</h2>
          <ul className={w.structured + " mt-3"}>{accountStoragePurchases.map(purchase => <li className={w.notice} key={purchase.id}>
            <strong>{purchase.amountGb} Go</strong><span className={w.muted}>{formatDisplayPrice(purchase.amountUsd, money)}</span><span className={w.badge}>{purchase.status}</span>
          </li>)}</ul>
        </section>}
      </div>}


        {/* ===== Règles de publication (anti-abus) ===== */}
        {showRules && (
          <div className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3">
            <div className="w-full max-w-md bg-[#021231] border border-[#D69E25]/40 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 bg-[#011D46] border-b border-[#D69E25]/25">
                <h3 className="text-sm font-black" style={{ color: "#F8FAFC" }}>
                  Règles de publication — à respecter
                </h3>
                <button
                  onClick={() => setShowRules(false)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-2.5 text-[11px] leading-relaxed text-slate-300">
                {[
                  {
                    icon: BadgeCheck,
                    title: "Contenu authentique",
                    text: "Votre formation doit être créée par vous, sans copie d'une autre formation.",
                  },
                  {
                    icon: Copyright,
                    title: "Droits d'auteur",
                    text: "Images, vidéos, musiques et documents doivent être libres de droits ou autorisés.",
                  },
                  {
                    icon: ShieldCheck,
                    title: "Aucune fausse promesse",
                    text: "Pas de gains garantis, de fausses certifications ni d'usurpation d'identité.",
                  },
                  {
                    icon: FileCheck,
                    title: "Livrables réels",
                    text: "Les fichiers annoncés doivent exister et correspondre à la description.",
                  },
                ].map((rule) => (
                  <div key={rule.title} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#D69E25]/15 text-[#D69E25]">
                      <rule.icon className="h-3.5 w-3.5" />
                    </span>
                    <p>
                      <strong className="text-white">{rule.title}</strong> — {rule.text}
                    </p>
                  </div>
                ))}
                <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-red-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <p>
                    En cas de non-respect : <strong>suspension immédiate</strong>,{" "}
                    <strong>fonds gelés</strong>, motif affiché sur votre espace et possibilité de{" "}
                    <strong>demander un examen</strong> à l'administration.
                  </p>
                </div>
              </div>
              <div className="px-4 pb-4">
                <button
                  onClick={() => setShowRules(false)}
                  className="w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-xs font-black hover:bg-amber-400 transition"
                >
                  J'ai compris
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ===== Modale : identité du centre (nom + présentation) ===== */}
        {isProfileOpen && (
          <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3">
            <div className="w-full max-w-md bg-[#021231] border border-[#D69E25]/40 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 bg-[#011D46] border-b border-[#D69E25]/25">
                <h3 className="text-sm font-black flex items-center gap-2" style={{ color: "#F8FAFC" }}>
                  <Pencil className="w-4 h-4 text-[#D69E25]" />
                  Présentation de mon centre
                </h3>
                <button
                  onClick={() => setIsProfileOpen(false)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">Nom du centre</label>
                  <input
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2.5 bg-[#011D46] border border-slate-700 rounded-xl text-sm text-white placeholder:text-slate-500 focus:border-[#D69E25] focus:outline-none"
                    placeholder="Ex. IBXPRESS Academy"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Présentation <span className="text-slate-500 font-normal">({profileBio.length}/400)</span>
                  </label>
                  <textarea
                    value={profileBio}
                    onChange={(e) => setProfileBio(e.target.value.slice(0, 400))}
                    rows={4}
                    className="w-full px-3 py-2.5 bg-[#011D46] border border-slate-700 rounded-xl text-sm text-white placeholder:text-slate-500 focus:border-[#D69E25] focus:outline-none resize-none"
                    placeholder="Ce que vous enseignez, votre expérience, à qui s'adressent vos formations…"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  La photo de profil se change en cliquant sur le logo, en haut de la page.
                </p>
              </div>

              <div className="px-4 pb-4">
                {profileSaved ? (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 px-3 py-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    <p className="text-[11px] font-bold text-emerald-200">
                      Modifications enregistrées — actualisation de la page…
                    </p>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setIsProfileOpen(false)}
                      className="flex-1 py-2.5 rounded-xl bg-[#011D46] border border-slate-700 text-slate-300 text-xs font-black hover:bg-[#032454] transition"
                    >
                      Annuler
                    </button>
                    <button
                      onClick={saveCenterProfile}
                      disabled={savingProfile}
                      className="flex-1 py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-xs font-black hover:bg-amber-400 transition flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      Enregistrer
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
    </div>
  );
};
