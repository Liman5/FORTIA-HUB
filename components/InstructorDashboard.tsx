"use client";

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
import { InstructorCourseList } from "./InstructorCourseList";
import { CourseEditorPreview } from "./CoursePreview";
import { formatFcfa, resolveMoneyConfig } from "@/lib/data/currency";
import w from "./InstructorWorkspace.module.css";
import { useAppStore } from "@/lib/store/AppStore";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import { clearCache } from "@/lib/services/api/http";

interface InstructorDashboardProps {
  center: TrainingCenter | null;
  /** Identifiant du compte connecté : permet de retrouver ses formations même
   *  si aucun centre de formation n'a encore été enregistré. */
  userId?: string;
  courses: Course[];
  storagePurchases: InstructorStoragePurchase[];
  isUserLoggedIn: boolean;
  userEmail?: string;
  onCreateCenter: (data: { centerName: string; description: string }) => void;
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
  onPayCenterFee?: (center: TrainingCenter) => void;
  onOpenAuthModal: () => void;
}

export const InstructorDashboard: React.FC<InstructorDashboardProps> = ({
  center: providedCenter,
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
  onPayCenterFee,
  onOpenAuthModal,
}) => {
  const [activeTab, setActiveTab] = useState<"overview" | "lectures" | "add" | "storage">("overview");
  const [showCenterSetup, setShowCenterSetup] = useState(false);
  useEffect(() => { if (providedCenter?.id) setShowCenterSetup(false); }, [providedCenter?.id]);
  const [showCourseSuccess, setShowCourseSuccess] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [centerName, setCenterName] = useState("");
  const [centerDesc, setCenterDesc] = useState("");

  // New course form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("ai");
  const [categoryLabel, setCategoryLabel] = useState("Intelligence Artificielle");
  const { courseCategories } = useCatalog();
  const categoryOptions = React.useMemo(
    () => buildCourseCategoryOptions(courseCategories as any),
    [courseCategories]
  );
  const [price, setPrice] = useState(25);
  const [description, setDescription] = useState("");
  const [image, setImage] = useState("");
  const [durationHours, setDurationHours] = useState(1);
  const [lessonsCount, setLessonsCount] = useState(1);
  const [level, setLevel] = useState("Debutant");

  // Chapters & lessons builder
  const [chapters, setChapters] = useState<
    {
      title: string;
      lessons: {
        id?: string;
        title: string;
        duration: string;
        type: "video" | "article" | "pdf";
        videoUrl: string;
        content?: string;
        videoProtected?: boolean;
        videoCodeHash?: string;
      }[];
    }[]
  >([]);
  const [chapterTitle, setChapterTitle] = useState("");
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonDuration, setLessonDuration] = useState("15 min");
  const [lessonType, setLessonType] = useState<"video" | "article" | "pdf">("video");
  const [lessonVideoUrl, setLessonVideoUrl] = useState("");
  const [activeChapterIdx, setActiveChapterIdx] = useState<number | null>(null);

  // Quiz builder
  const [quizQuestions, setQuizQuestions] = useState<
    { question: string; options: string[]; correctAnswer: number; explanation: string }[]
  >([]);
  const [quizQuestion, setQuizQuestion] = useState("");
  const [quizOptions, setQuizOptions] = useState<string[]>(["", "", "", ""]);
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizExplanation, setQuizExplanation] = useState("");

  // Video file upload
  const videoFileRef = useRef<HTMLInputElement>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState("");
  const [videoSecretCode, setVideoSecretCode] = useState("");

  // PDF file upload (supports de cours PDF, chapitre par chapitre)
  const pdfFileRef = useRef<HTMLInputElement>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  /**
   * Type de leçon côté formulaire : « pdf » est mémorisé en base comme
   * « article » avec `content = "pdf"` (l'enum `lesson_type` ne connaît que
   * video / article / quiz). On reconstruit donc le type local à l'édition.
   */
  const toLocalLessonType = (lesson: any): "video" | "article" | "pdf" => {
    const raw = String(lesson?.type || "video");
    const content = String(lesson?.content || "").toLowerCase();
    const url = String(lesson?.videoUrl || "");
    if (raw === "pdf") return "pdf";
    if (raw === "article" && (content === "pdf" || /\.pdf(\?|#|$)/i.test(url))) return "pdf";
    if (raw === "quiz") return "article";
    return raw === "article" ? "article" : "video";
  };

  // ===== Gestion fichiers vidéo R2 : suppression / remplacement =====
  const extractR2Key = (url?: string): string | null => {
    if (!url) return null;
    const idx = url.indexOf("course-media/");
    return idx === -1 ? null : url.slice(idx);
  };
  const deleteVideoFromR2 = (url?: string) => {
    const key = extractR2Key(url);
    if (key) deleteFileFromR2(key).catch(() => {});
  };

  const askAndRemoveLesson = (ci: number, li: number) => {
    const lesson = chapters[ci]?.lessons[li];
    if (!lesson) return;
    if (!window.confirm(`Supprimer la leçon « ${lesson.title} » ?\nLe fichier (vidéo ou PDF) sera supprimé de Cloudflare et de la base.`)) return;
    // Libère l'espace du quota plateforme selon la taille réelle du fichier
    resolveStorageUrl(lesson.videoUrl)
      .then((url) => (url ? fetch(url, { method: "HEAD" }) : null))
      .then((r) => {
        if (!r) return;
        const len = r.headers.get("content-length");
        if (len) {
          const n = Number(len);
          setUsedBytes((b) => Math.max(0, b - n));
          apiWritePlatform("register-course-media-storage", { centerId: center?.id, deltaBytes: -n });
        }
      })
      .catch(() => {});
    deleteVideoFromR2(lesson.videoUrl);
    setChapters((prev) =>
      prev.map((ch, i) => (i === ci ? { ...ch, lessons: ch.lessons.filter((_, j) => j !== li) } : ch))
    );
  };

  const askDeleteCourse = (id: string, title?: string) => {
    if (!window.confirm(`Supprimer la formation « ${title || ""} » ?\nToutes ses vidéos seront supprimées de Cloudflare et de la base.`)) return;
    const c = courses.find((x) => x.id === id);
    (c?.chapters || []).forEach((ch) => (ch.lessons || []).forEach((l) => deleteVideoFromR2(l.videoUrl)));
    onDeleteCourse(id);
  };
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
  const coverFileRef = useRef<HTMLInputElement>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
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

  /** Ouvre le formulaire « Créer une formation » et amène l'utilisateur dessus. */
  const goToCourseForm = () => {
    setActiveTab("add");
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        document.getElementById("course-form")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      }, 80);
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
  const uploadQuotaGb = center?.storageQuotaGb || 4;
  const quotaBytes = uploadQuotaGb * 1024 ** 3;
  const quotaGb = center?.id ? Number(center.storageQuotaGb) : 0;
  const hasRealQuota = Number.isFinite(quotaGb) && quotaGb > 0;
  const usedGb = Math.max(0, usedBytes) / (1024 ** 3);
  const usedPct = hasRealQuota ? Math.min((usedGb / quotaGb) * 100, 100) : 0;
  const usedLabel = hasRealQuota ? usedGb.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " / " + quotaGb + " Go" : "Non renseigné";
  const rate = resolveMoneyConfig(siteContent).rate;
  const centerFee = Number(center?.feeAmountUsd);
  const feeLabel = Number.isFinite(centerFee) && centerFee > 0 ? formatFcfa(centerFee, rate) : "";
  const canActivateCenter = !!center?.id && !center.feePaid && center.status === "pending" && !!onPayCenterFee;
  const accountStoragePurchases = center?.ownerId ? storagePurchases.filter(purchase => purchase.instructorId === center.ownerId) : [];
  const editorLessonCount = chapters.reduce((sum, chapter) => sum + chapter.lessons.length, 0);

  function editCourse(course: Course) {
    setEditingCourseId(course.id);
    setEditingCourse(course);
    setTitle(course.title);
    setCategory(String(course.category || (course as Course & { categoryId?: string }).categoryId || "ai"));
    setCategoryLabel(String(course.categoryLabel || course.category || "Intelligence Artificielle"));
    setPrice(course.price != null && Number.isFinite(Number(course.price)) ? Number(course.price) : 25);
    setDescription(course.description || "");
    setImage(course.image || "");
    setDurationHours(course.durationHours || 1);
    setLessonsCount(course.lessonsCount || 1);
    setLevel(String(course.level || "Debutant").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_]/g, ""));
    setChapters((course.chapters || []).map(chapter => ({
      title: chapter.title,
      lessons: (chapter.lessons || []).map(lesson => ({
        title: lesson.title, duration: lesson.duration || "15 min", type: toLocalLessonType(lesson),
        videoUrl: lesson.videoUrl || "", content: lesson.content || "", videoProtected: lesson.videoProtected,
        videoCodeHash: lesson.videoCodeHash || "",
      })),
    })));
    setQuizQuestions((course.quiz || []).map(question => ({ ...question, correctAnswer: question.correctAnswer ?? 0 })));
    setActiveChapterIdx(null);
    goToCourseForm();
  }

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
        <form className={w.panel + " " + w.structured} onSubmit={event => {
          event.preventDefault();
          if (!centerName.trim()) { alert("Veuillez indiquer le nom de votre centre."); return; }
          onCreateCenter({ centerName: centerName.trim(), description: centerDesc });
        }}>
          <div><h2 className={w.sectionTitle}>Informations du centre</h2><p className={w.muted}>Votre nom de centre sera visible dans l’Académie.</p></div>
          <label className={w.formLabel}>Nom du centre <input type="text" required value={centerName} onChange={event => setCenterName(event.target.value)} placeholder="Ex. Académie Digital Pro" /></label>
          <label className={w.formLabel}>Présentation du centre <textarea rows={4} value={centerDesc} onChange={event => setCenterDesc(event.target.value)} placeholder="Présentez les formations que vous proposez." /></label>
          <div><button type="submit" className={w.primary}>Créer mon centre <ArrowRight className={w.icon} /></button></div>
        </form>
        <aside className={w.panel + " " + w.setupExplainer}>
          <h2 className={w.sectionTitle}>Les prochaines étapes</h2>
          <ol>
            <li><span>1</span><div><strong>Créez votre centre</strong><p className={w.muted}>Indiquez son nom et sa présentation.</p></div></li>
            <li><span>2</span><div><strong>Activez votre espace</strong><p className={w.muted}>Le montant des frais s’affichera sur l’écran de paiement avant confirmation.</p></div></li>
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
      <header className={w.studioHero}>
        <div className={w.centerIdentity}>
          <span className={w.picture}>
            {logoPreview || center.logo ? <img src={logoPreview || center.logo} alt="" /> : <GraduationCap size={26} />}
            {center.id && <button type="button" className={w.pictureButton} aria-label="Changer la photo du centre"
              disabled={uploadingLogo} onClick={() => logoFileRef.current?.click()}>
              {uploadingLogo ? <Loader2 className={w.icon + " motion-safe:animate-spin"} /> : <Camera className={w.icon} />}
            </button>}
          </span>
          <input ref={logoFileRef} type="file" accept="image/*" className="hidden" onChange={event => handleLogoUpload(event.target.files?.[0])} />
          <div><span className={w.eyebrow}>Fortia Hub · Espace formateur</span><h1>{center.centerName || "Mon centre de formation"}</h1>
            <span className={w.heroState} data-status={centerStatus}>{centerStatusText}</span>
            {center.description && <p className="line-clamp-2 mt-2">{center.description}</p>}
          </div>
        </div>
        <div className={w.heroActions}>
          <button type="button" className={w.primary} onClick={goToCourseForm}><Plus className={w.icon} />{editingCourseId ? "Ouvrir l’éditeur" : "Créer une formation"}</button>
          {center.id ? <button type="button" className={w.heroSecondary} onClick={() => {
            setProfileName(center.centerName); setProfileBio(center.description || ""); setIsProfileOpen(true);
          }}><Pencil className={w.icon} />Modifier le centre</button>
            : <button type="button" className={w.heroSecondary} onClick={() => setShowCenterSetup(true)}>Configurer mon centre</button>}
          <button type="button" className={w.heroSecondary} onClick={() => setShowRules(true)}><Info className={w.icon} />Règles de publication</button>
        </div>
      </header>

      <nav className={w.nav} aria-label="Outils du formateur">
        {([
          ["overview", "Vue d’ensemble", TrendingUp],
          ["lectures", "Formations", BookOpen],
          ["add", "Éditeur", Pencil],
          ["storage", "Stockage", HardDrive],
        ] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-pressed={activeTab === key} onClick={() => setActiveTab(key)}>
            <Icon className={w.icon} />{label}{key === "lectures" && <span className={w.navCount}>{myCourses.length}</span>}
          </button>
        ))}
      </nav>

      {canActivateCenter && <div className={w.notice}>
        <div><strong>Activez votre centre</strong><p className={w.muted}>Vérifiez le montant et réglez les frais d’ouverture sur l’écran de paiement.</p></div>
        <button type="button" className={w.primary} onClick={() => onPayCenterFee?.(center)}>{feeLabel ? "Payer " + feeLabel : "Voir les frais d’ouverture"}</button>
      </div>}

      {activeTab === "overview" && <div className={w.structured}>
        <div className={w.summary}>
          {[
            { icon: BookOpen, name: "Formations rattachées", value: String(myCourses.length) },
            { icon: Users, name: "Inscriptions aux cours", value: myCourses.some(course => Number.isFinite(course.studentsCount)) ? String(totalStudents) : "—" },
            { icon: HardDrive, name: "Stockage vidéo", value: usedLabel },
          ].map(({ icon: Icon, name, value }) => <div key={name} className={w.stat}>
            <span className={w.statIcon}><Icon className={w.icon} /></span><div><strong>{value}</strong><p>{name}</p></div>
          </div>)}
        </div>
        <section className={w.panel} aria-label="Activité réelle"><SellerOverview role="instructor" /></section>
        <InstructorCourseList {...courseListProps} compact onViewAll={() => setActiveTab("lectures")} />
      </div>}
      {activeTab === "lectures" && <InstructorCourseList {...courseListProps} />}
        {/* Add course */}
        {activeTab === "add" && (
          <div
            id="course-form"
            className={w.panel + " " + w.editor + " space-y-5"}
          >
            <h3 className="font-bold text-base flex items-center gap-2">
              <Plus className={w.icon} /> {editingCourseId ? "Modifier la formation" : "Préparer une nouvelle formation"}
            </h3>

            <ol className={w.steps} aria-label="Préparation de la formation">
              <li><a href="#cours-informations" data-complete={!!title.trim()}><strong>1. Informations</strong><small>{title.trim() ? "Titre renseigné" : "Titre à renseigner"}</small></a></li>
              <li><a href="#cours-programme" data-complete={editorLessonCount > 0}><strong>2. Programme</strong><small>{chapters.length} chapitre(s) · {editorLessonCount} leçon(s)</small></a></li>
              <li><a href="#cours-quiz" data-complete={quizQuestions.length > 0}><strong>3. Quiz</strong><small>{quizQuestions.length} question(s)</small></a></li>
              <li><a href="#cours-demo"><strong>4. Démo</strong><small>Facultative · 30 s</small></a></li>
              <li><a href="#cours-publication"><strong>5. Publication</strong><small>Vérifier puis enregistrer</small></a></li>
            </ol>
            <p className={w.muted}>Ajoutez au moins un chapitre pour organiser vos leçons. Vérifiez le programme avant de publier.</p>
            <section id="cours-informations" className={w.editorGroup} aria-labelledby="cours-informations-titre">
              <div><h4 id="cours-informations-titre">Informations de la formation</h4><p className={w.muted}>Ces informations apparaissent sur la fiche du cours.</p></div>
              <div>
              <label htmlFor="formateur-titre" className="text-xs text-slate-300 block mb-1 font-bold">Titre de la formation *</label>
              <input id="formateur-titre" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Masterclass IA 2026" className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Catégorie</label>
                <CategorySelect
                  value={category}
                  labelValue={categoryLabel}
                  categories={categoryOptions}
                  onChange={(code, label) => {
                    setCategory(code);
                    setCategoryLabel(label);
                  }}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white"
                  inputClassName="w-full mt-2 bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white"
                />
              </div>
              <div>
                <label htmlFor="formateur-prix" className="text-xs text-slate-300 block mb-1">Prix ($ US) *</label>
                <input id="formateur-prix" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="formateur-duree" className="text-xs text-slate-300 block mb-1">Durée (heures)</label>
                <input id="formateur-duree" type="number" min="1" value={durationHours} onChange={(e) => setDurationHours(Number(e.target.value))} className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white" />
              </div>
              <div>
                <label htmlFor="formateur-nombre" className="text-xs text-slate-300 block mb-1">Nombre de leçons</label>
                <input id="formateur-nombre" type="number" min="1" value={lessonsCount} onChange={(e) => setLessonsCount(Number(e.target.value))} className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white" />
              </div>
            </div>
            <div>
              <label htmlFor="formateur-niveau" className="text-xs text-slate-300 block mb-1">Niveau</label>
              <select id="formateur-niveau" value={level} onChange={(e) => setLevel(e.target.value)} className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white">
                <option value="Debutant">Débutant</option>
                <option value="Intermediaire">Intermédiaire</option>
                <option value="Avance">Avancé</option>
                <option value="Expert">Expert</option>
                <option value="Tous_niveaux">Tous niveaux</option>
              </select>
            </div>
            <div>
              <label htmlFor="formateur-description" className="text-xs text-slate-300 block mb-1">Description</label>
              <textarea id="formateur-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Décrivez votre formation..." className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white" />
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-300 block font-bold">Image de couverture</label>
              {image && (
                <div className="relative w-full sm:w-64 rounded-xl overflow-hidden border border-slate-700">
                  <img src={image} alt="Aperçu couverture" className="w-full h-32 object-cover" />
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={coverFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (!file.type?.startsWith("image/")) {
                      alert("Veuillez choisir une image (JPG, PNG, WebP…).");
                      return;
                    }
                    setUploadingCover(true);
                    try {
                      const result = await uploadFileToR2(file, "store-images", center?.id || "instructor", true);
                      if (result.success) {
                        setImage(result.url);
                      } else {
                        alert(result.error || "Erreur lors de l'upload de l'image.");
                      }
                    } finally {
                      setUploadingCover(false);
                      if (coverFileRef.current) coverFileRef.current.value = "";
                    }
                  }}
                />
                <input
                  type="text"
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                  placeholder="URL externe ou cliquez sur Parcourir…"
                  className="flex-1 bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white"
                />
                <button
                  type="button"
                  onClick={() => !uploadingCover && coverFileRef.current?.click()}
                  disabled={uploadingCover}
                  className="shrink-0 px-4 py-3 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <UploadCloud className="w-4 h-4" />
                  {uploadingCover ? "Upload…" : "📁 Parcourir"}
                </button>
              </div>
            </div>
            </section>

            {/* ===== ÉDITEUR CHAPITRES & LEÇONS (vidéos) ===== */}
            <div id="cours-programme" className="pt-4 border-t border-slate-800 space-y-4">
              <h4 className="font-bold text-sm text-[#D69E25] flex items-center gap-2">
                <Video className="w-4 h-4" /> Chapitres & Leçons (Vidéos, PDF & Articles)
              </h4>
              <p className="text-[10px] text-slate-400">
                Chaque chapitre contient des leçons : vidéo, support PDF (cours en PDF, chapitre par chapitre) ou article.
                Les vidéos et les PDF apparaissent dans le lecteur de formation.
              </p>

              {chapters.map((ch, ci) => (
                <div key={ci} className="bg-[#021231] border border-slate-700 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">Chapitre {ci + 1} : {ch.title}</span>
                    <button onClick={() => setChapters(chapters.filter((_, i) => i !== ci))} className="text-red-400 text-[10px]">Supprimer</button>
                  </div>
                  {ch.lessons.map((l, li) => (
                    <div key={li} className="flex items-center justify-between text-[11px] text-slate-300 bg-[#011D46] rounded-lg p-2">
                      <span className="flex items-center gap-1.5">
                        {l.type === "video" ? (
                          <Video className="w-3.5 h-3.5 text-[#D69E25]" />
                        ) : l.type === "pdf" ? (
                          <FileText className="w-3.5 h-3.5 text-rose-400" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                        )}
                        {l.title} • {l.duration}
                      </span>
                      {l.type === "video" && l.videoUrl ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/40 rounded-full px-2 py-0.5">
                          <CheckCircle2 className="w-3 h-3" /> Vidéo enregistrée ✓
                        </span>
                      ) : l.type === "video" && !l.videoUrl ? (
                        <span className="shrink-0 text-[10px] font-bold text-red-400">Vidéo manquante ⚠</span>
                      ) : l.type === "pdf" && l.videoUrl ? (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/40 rounded-full px-2 py-0.5">
                          <CheckCircle2 className="w-3 h-3" /> PDF enregistré ✓
                        </span>
                      ) : l.type === "pdf" ? (
                        <span className="shrink-0 text-[10px] font-bold text-red-400">PDF manquant ⚠</span>
                      ) : (
                        <span className="shrink-0 text-[10px] font-bold text-sky-400">Leçon Article</span>
                      )}
                      <button
                        type="button"
                        onClick={() => askAndRemoveLesson(ci, li)}
                        className="shrink-0 p-1 rounded-md text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition"
                        title="Supprimer cette leçon (DB + Cloudflare)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ))}

              {chapters.length === 0 && (
                <p className="text-[11px] text-slate-500 italic">Aucun chapitre ajouté. Ajoutez vos chapitres avec leurs leçons vidéo ci-dessous.</p>
              )}

              {/* Chapitre en cours de création */}
              <div className="bg-[#021231] border border-slate-700 rounded-xl p-3.5 space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={chapterTitle}
                    onChange={(e) => setChapterTitle(e.target.value)}
                    placeholder="Titre du chapitre (Ex: Introduction)"
                    className="flex-1 bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                  />
                  <button
                    onClick={() => {
                      if (!chapterTitle.trim()) { alert("Indiquez un titre de chapitre."); return; }
                      setChapters([...chapters, { title: chapterTitle, lessons: [] }]);
                      setActiveChapterIdx(chapters.length);
                      setChapterTitle("");
                    }}
                    className="px-4 py-2 bg-[#D69E25] text-[#021231] font-bold text-xs rounded-lg"
                  >
                    + Chapitre
                  </button>
                </div>
              </div>

              {/* Ajout leçon au chapitre sélectionné */}
              {activeChapterIdx !== null && chapters[activeChapterIdx] && (
                <div className="bg-[#021231] border border-[#D69E25]/40 rounded-xl p-3.5 space-y-2.5">
                  <p className="text-[10px] font-bold text-[#D69E25]">
                    Ajouter une leçon au chapitre : {chapters[activeChapterIdx].title}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      placeholder="Titre de la leçon"
                      className="bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                    />
                    <input
                      type="text"
                      value={lessonDuration}
                      onChange={(e) => setLessonDuration(e.target.value)}
                      placeholder="Durée (Ex: 15 min)"
                      className="bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                    />
                  </div>
                  <div className="flex flex-col gap-2.5 w-full">
                    <select
                      value={lessonType}
                      onChange={(e) => {
                        setLessonType(e.target.value as "video" | "article" | "pdf");
                        // Un fichier déjà choisi ne doit pas être réutilisé pour
                        // un autre type de leçon (vidéo ↔ PDF).
                        setLessonVideoUrl("");
                        setVideoUploadProgress("");
                        setVideoSecretCode("");
                      }}
                      className="bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                    >
                      <option value="video">Leçon Vidéo</option>
                      <option value="pdf">Leçon PDF (support de cours)</option>
                      <option value="article">Leçon Article</option>
                    </select>

                    {lessonType === "video" && (
                      <>
                        {usedPct >= 80 && (
                          <div
                            className={`rounded-lg border p-2.5 text-[11px] font-bold ${
                              usedPct >= 100
                                ? "bg-red-500/15 border-red-500/50 text-red-300"
                                : "bg-amber-500/10 border-amber-500/40 text-amber-300"
                            }`}
                          >
                            {usedPct >= 100
                              ? `🚫 Stockage plein (${quotaGb} Go) — supprimez des vidéos pour libérer de l'espace avant d'uploader.`
                              : `⚠️ Stockage utilisé : ${usedGb.toFixed(2)} / ${quotaGb} Go (${Math.round(usedPct)} %). Pensez à libérer de l'espace.`}
                          </div>
                        )}
                        <input
                          ref={videoFileRef}
                          type="file"
                          accept="video/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (!file.type?.startsWith("video/")) {
                              setVideoUploadProgress("");
                              alert("Veuillez choisir un fichier vidéo (MP4, MOV, WebM, MKV…).");
                              return;
                            }
                            // Remplacement d'une vidéo déjà insérée → suppression de l'ancienne sur Cloudflare
                            if (lessonVideoUrl) {
                              const ok = window.confirm(
                                "Remplacer la vidéo actuelle ?\nL'ancienne vidéo sera supprimée de Cloudflare pour libérer de l'espace."
                              );
                              if (!ok) {
                                if (videoFileRef.current) videoFileRef.current.value = "";
                                return;
                              }
                              deleteVideoFromR2(lessonVideoUrl);
                            }
                            if (usedBytes + file.size > quotaBytes) {
                              alert(
                                `Stockage du centre atteint (${uploadQuotaGb} Go utilisés) : supprimez d'abord des vidéos pour libérer de l'espace avant d'en uploader de nouvelles.`
                              );
                              if (videoFileRef.current) videoFileRef.current.value = "";
                              return;
                            }
                            setUploadingVideo(true);
                            setVideoUploadProgress("Préparation de l'upload de la vidéo…");
                            try {
                              const result = await uploadCourseVideoDirect(
                                file,
                                center?.id || userId || "instructor",
                                (pct) => {
                                  setVideoUploadProgress(`Upload vidéo : ${pct}%`);
                                }
                              );
                              if (result.success) {
                                setLessonVideoUrl(result.url);
                                setVideoUploadProgress("");
                                // Comptabilise le poids réel dans le quota du formateur
                                setUsedBytes((b) => b + file.size);
                                apiWritePlatform("register-course-media-storage", {
                                  centerId: center?.id,
                                  deltaBytes: file.size,
                                });
                              } else {
                                setVideoUploadProgress("");
                                alert(
                                  (result.error || "Erreur lors de l'upload de la vidéo.") +
                                    "\n\nLa vidéo n'a PAS été enregistrée : cliquez de nouveau sur « Fichier » pour réessayer."
                                );
                              }
                            } catch (err: any) {
                              setVideoUploadProgress("");
                              alert(
                                (err?.message || "Erreur lors de l'upload de la vidéo.") +
                                  "\n\nLa vidéo n'a PAS été enregistrée : cliquez de nouveau sur « Fichier » pour réessayer."
                              );
                            } finally {
                              setUploadingVideo(false);
                              if (videoFileRef.current) videoFileRef.current.value = "";
                            }
                          }}
                        />
                        <div className="flex flex-1 flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={lessonVideoUrl}
                            onChange={(e) => setLessonVideoUrl(e.target.value)}
                            placeholder="URL vidéo (MP4, R2...) ou cliquez pour choisir un fichier"
                            className="flex-1 bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                          />
                          <button
                            type="button"
                            onClick={() => !uploadingVideo && videoFileRef.current?.click()}
                            disabled={uploadingVideo}
                            className="px-3 py-2 bg-[#D69E25] text-[#021231] font-bold text-xs rounded-lg hover:bg-amber-400 transition flex items-center gap-1.5 shrink-0"
                          >
                            {uploadingVideo ? (
                              <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Upload…</>
                            ) : lessonVideoUrl ? (
                              <><CheckCircle2 className="w-3.5 h-3.5" /> Vidéo uploadée ✓</>
                            ) : (
                              <><UploadCloud className="w-3.5 h-3.5" /> Fichier</>
                            )}
                          </button>
                        </div>

                        {lessonVideoUrl && !uploadingVideo && (
                          <div className="space-y-2 w-full max-w-full overflow-hidden">
                            <div className="w-full rounded-xl overflow-hidden border border-emerald-500/40 bg-black">
                              <video
                                key={lessonVideoUrl}
                                src={lessonVideoUrl}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full max-h-60 bg-black object-contain"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Vidéo prête — elle s&apos;affichera dans le lecteur de la formation.
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  const urlToRemove = lessonVideoUrl;
                                  setLessonVideoUrl("");
                                  setVideoUploadProgress("");
                                  if (urlToRemove) {
                                    if (!window.confirm("Retirer cette vidéo ?\nLe fichier sera supprimé de Cloudflare et l'espace libéré.")) {
                                      setLessonVideoUrl(urlToRemove);
                                      return;
                                    }
                                    fetch(urlToRemove, { method: "HEAD" })
                                      .then((r) => {
                                        const len = r.headers.get("content-length");
                                        if (len) {
                                          const n = Number(len);
                                          setUsedBytes((b) => Math.max(0, b - n));
                                          apiWritePlatform("register-course-media-storage", { centerId: center?.id, deltaBytes: -n });
                                        }
                                      })
                                      .catch(() => {});
                                    deleteVideoFromR2(urlToRemove);
                                  }
                                }}
                                className="text-[10px] text-slate-400 hover:text-red-400 font-bold transition"
                                title="Retirer cette vidéo"
                              >
                                ✕ Retirer
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    {lessonType === "article" && (
                      <input
                        type="text"
                        value={lessonVideoUrl}
                        onChange={(e) => setLessonVideoUrl(e.target.value)}
                        placeholder="Contenu / URL article"
                        className="flex-1 bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                      />
                    )}
                    {lessonType === "pdf" && (
                      <>
                        <input
                          ref={pdfFileRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
                            if (!isPdf) {
                              alert("Veuillez choisir un fichier PDF (support de cours).");
                              if (pdfFileRef.current) pdfFileRef.current.value = "";
                              return;
                            }
                            if (lessonVideoUrl) {
                              const ok = window.confirm(
                                "Remplacer le support PDF actuel ?\nL'ancien fichier sera supprimé de Cloudflare pour libérer de l'espace."
                              );
                              if (!ok) {
                                if (pdfFileRef.current) pdfFileRef.current.value = "";
                                return;
                              }
                              deleteVideoFromR2(lessonVideoUrl);
                            }
                            if (usedBytes + file.size > quotaBytes) {
                              alert(
                                `Stockage du centre atteint (${uploadQuotaGb} Go utilisés) : supprimez d'abord des fichiers pour libérer de l'espace avant d'en uploader de nouveaux.`
                              );
                              if (pdfFileRef.current) pdfFileRef.current.value = "";
                              return;
                            }
                            setUploadingPdf(true);
                            try {
                              const result = await uploadFileToR2(
                                file,
                                "course-media",
                                center?.id || userId || "instructor",
                                false
                              );
                              if (result.success) {
                                setLessonVideoUrl(result.url);
                                setUsedBytes((b) => b + file.size);
                                apiWritePlatform("register-course-media-storage", {
                                  centerId: center?.id,
                                  deltaBytes: file.size,
                                });
                              } else {
                                alert(result.error || "Erreur lors de l'upload du support PDF.");
                              }
                            } catch (err: any) {
                              alert(err?.message || "Erreur lors de l'upload du support PDF.");
                            } finally {
                              setUploadingPdf(false);
                              if (pdfFileRef.current) pdfFileRef.current.value = "";
                            }
                          }}
                        />
                        <div className="flex flex-1 flex-col sm:flex-row gap-2 w-full">
                          <input
                            type="text"
                            value={lessonVideoUrl}
                            onChange={(e) => setLessonVideoUrl(e.target.value)}
                            placeholder="URL du support PDF ou cliquez sur « Fichier PDF »"
                            className="flex-1 bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                          />
                          <button
                            type="button"
                            onClick={() => !uploadingPdf && pdfFileRef.current?.click()}
                            disabled={uploadingPdf}
                            className="px-3 py-2 bg-[#D69E25] text-[#021231] font-bold text-xs rounded-lg hover:bg-amber-400 transition flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                          >
                            {uploadingPdf ? (
                              <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Upload…</>
                            ) : lessonVideoUrl ? (
                              <><CheckCircle2 className="w-3.5 h-3.5" /> PDF prêt ✓</>
                            ) : (
                              <><UploadCloud className="w-3.5 h-3.5" /> Fichier PDF</>
                            )}
                          </button>
                        </div>
                        {lessonVideoUrl && (
                          <div className="flex items-center justify-between gap-2 w-full">
                            <p className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                              <FileText className="w-3.5 h-3.5" /> Support PDF prêt — il s&apos;affichera dans le lecteur de la formation.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                const urlToRemove = lessonVideoUrl;
                                if (!urlToRemove) return;
                                if (!window.confirm("Retirer ce support PDF ?\nLe fichier sera supprimé de Cloudflare et l'espace libéré.")) return;
                                setLessonVideoUrl("");
                                resolveStorageUrl(urlToRemove)
                                  .then((url) => (url ? fetch(url, { method: "HEAD" }) : null))
                                  .then((r) => {
                                    if (!r) return;
                                    const len = r.headers.get("content-length");
                                    if (len) {
                                      const n = Number(len);
                                      setUsedBytes((b) => Math.max(0, b - n));
                                      apiWritePlatform("register-course-media-storage", { centerId: center?.id, deltaBytes: -n });
                                    }
                                  })
                                  .catch(() => {});
                                deleteVideoFromR2(urlToRemove);
                              }}
                              className="text-[10px] text-slate-400 hover:text-red-400 font-bold transition"
                              title="Retirer ce support PDF"
                            >
                              ✕ Retirer
                            </button>
                          </div>
                        )}
                      </>
                    )}

                  </div>
                  {videoUploadProgress && (
                    <p className="text-[10px] text-[#D69E25] flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> {videoUploadProgress}
                    </p>
                  )}
                  {lessonType === "video" && lessonVideoUrl && (
                    <div className="space-y-1.5">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={videoSecretCode}
                          onChange={(e) => setVideoSecretCode(e.target.value)}
                          placeholder="🔒 Code secret (facultatif) — protège la copie hors-ligne"
                          className="flex-1 bg-[#011D46] border border-amber-500/40 text-xs rounded-lg p-2.5 text-white placeholder:text-slate-500"
                        />
                        {videoSecretCode.trim() && (
                          <button
                            type="button"
                            onClick={() => setVideoSecretCode("")}
                            className="px-3 py-2 bg-slate-800 text-slate-300 hover:text-red-400 text-[10px] font-bold rounded-lg"
                          >
                            ✕ Retirer le code
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400 leading-relaxed">
                        {videoSecretCode.trim().length >= 4
                          ? "✅ La copie hors-ligne sera chiffrée. Communiquez ce code aux apprenants (description / commentaire) — sans lui, la vidéo restera illisible hors connexion."
                          : "Si vous saisissez un code (4 caractères min.), la copie hors-ligne sera chiffrée AES et ne pourra être lue qu'avec ce code."}
                      </p>
                    </div>
                  )}
                  <button
                    onClick={async () => {
                      if (!lessonTitle.trim()) { alert("Indiquez un titre de leçon."); return; }
                      let videoProtected = false;
                      let videoCodeHash = "";
                      const code = videoSecretCode.trim();
                      if (lessonType === "video" && code) {
                        if (code.length < 4) { alert("Le code secret doit contenir au moins 4 caractères."); return; }
                        videoProtected = true;
                        videoCodeHash = await hashSecret(code);
                      }
                      const updated = [...chapters];
                      updated[activeChapterIdx] = {
                        ...updated[activeChapterIdx],
                        lessons: [
                          ...updated[activeChapterIdx].lessons,
                          {
                            id: `lesson-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                            title: lessonTitle,
                            duration: lessonDuration,
                            type: lessonType,
                            videoUrl: lessonVideoUrl,
                            content: lessonType === "pdf" ? "pdf" : "",
                            videoProtected,
                            videoCodeHash,
                          },
                        ],
                      };
                      setChapters(updated);
                      setLessonTitle(""); setLessonDuration("15 min"); setLessonVideoUrl(""); setVideoSecretCode("");
                    }}
                    className="px-4 py-2 bg-sky-600 text-white font-bold text-xs rounded-lg"
                  >
                    + Ajouter la Leçon
                  </button>
                </div>
              )}
            </div>

            {/* ===== ÉDITEUR QUIZ D'ÉVALUATION ===== */}
            <div id="cours-quiz" className="pt-4 border-t border-slate-800 space-y-4">
              <h4 className="font-bold text-sm text-[#D69E25] flex items-center gap-2">
                <DollarSign className="w-4 h-4" /> Quiz d'Évaluation
              </h4>
              <p className="text-[10px] text-slate-400">
                Ajoutez les questions du quiz final de la formation (avec options et bonne réponse).
              </p>

              {quizQuestions.map((q, qi) => (
                <div key={qi} className="bg-[#021231] border border-slate-700 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">Q{qi + 1} : {q.question}</span>
                    <button onClick={() => setQuizQuestions(quizQuestions.filter((_, i) => i !== qi))} className="text-red-400 text-[10px]">Supprimer</button>
                  </div>
                  <div className="mt-2 space-y-1">
                    {q.options.map((opt, oi) => (
                      <div key={oi} className={`text-[11px] p-1.5 rounded ${oi === q.correctAnswer ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400"}`}>
                        {oi === q.correctAnswer ? "✓ " : "• "}{opt}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {quizQuestions.length === 0 && (
                <p className="text-[11px] text-slate-500 italic">Aucune question de quiz ajoutée.</p>
              )}

              <div className="bg-[#021231] border border-[#D69E25]/40 rounded-xl p-3.5 space-y-2.5">
                <input
                  type="text"
                  value={quizQuestion}
                  onChange={(e) => setQuizQuestion(e.target.value)}
                  placeholder="Question (Ex: Qu'est-ce que la blockchain ?)"
                  className="w-full bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quizOptions.map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="quizCorrect"
                        checked={quizCorrect === oi}
                        onChange={() => setQuizCorrect(oi)}
                        className="w-3.5 h-3.5"
                      />
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...quizOptions];
                          next[oi] = e.target.value;
                          setQuizOptions(next);
                        }}
                        placeholder={`Option ${oi + 1}${quizCorrect === oi ? " (bonne réponse)" : ""}`}
                        className="flex-1 bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2 text-white"
                      />
                    </div>
                  ))}
                </div>
                <input
                  type="text"
                  value={quizExplanation}
                  onChange={(e) => setQuizExplanation(e.target.value)}
                  placeholder="Explication de la bonne réponse (optionnel)"
                  className="w-full bg-[#011D46] border border-slate-700 text-xs rounded-lg p-2.5 text-white"
                />
                <button
                  onClick={() => {
                    if (!quizQuestion.trim() || quizOptions.some((o) => !o.trim())) { alert("Remplissez la question et les 4 options."); return; }
                    setQuizQuestions([...quizQuestions, { question: quizQuestion, options: [...quizOptions], correctAnswer: quizCorrect, explanation: quizExplanation }]);
                    setQuizQuestion(""); setQuizOptions(["", "", "", ""]); setQuizCorrect(0); setQuizExplanation("");
                  }}
                  className="px-4 py-2 bg-emerald-600 text-white font-bold text-xs rounded-lg"
                >
                  + Ajouter la Question
                </button>
              </div>
            </div>

            <CourseEditorPreview key={editingCourseId || "new-course"} courseId={editingCourseId} />

            <button id="cours-publication"
              onClick={async () => {
                if (!title.trim()) { alert("Veuillez indiquer un titre."); return; }
                // AJOUT AUTOMATIQUE : la leçon en cours est enregistrée sans obliger
                // à cliquer sur « + Ajouter la Leçon » (chapitre auto-créé si besoin).
                if (videoSecretCode.trim()) {
                  alert("Une leçon protégée par code secret doit être ajoutée via le bouton « + Ajouter la Leçon ».");
                  return;
                }
                let workingChapters = [...chapters];
                const pendingTitle = lessonTitle.trim();
                if (pendingTitle) {
                  if (workingChapters.length === 0) {
                    workingChapters = [{ title: chapterTitle.trim() || "Chapitre 1", lessons: [] }];
                    setChapters(workingChapters);
                  }
                  const ci =
                    activeChapterIdx !== null && workingChapters[activeChapterIdx]
                      ? activeChapterIdx
                      : workingChapters.length - 1;
                  const lastLesson = workingChapters[ci].lessons[workingChapters[ci].lessons.length - 1];
                  if (!lastLesson || lastLesson.title !== pendingTitle) {
                    workingChapters[ci] = {
                      ...workingChapters[ci],
                      lessons: [
                        ...workingChapters[ci].lessons,
                        {
                          id: `lesson-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          title: lessonTitle,
                          duration: lessonDuration,
                          type: lessonType,
                          videoUrl: lessonVideoUrl,
                          content: lessonType === "pdf" ? "pdf" : "",
                          videoProtected: false,
                          videoCodeHash: "",
                        },
                      ],
                    };
                    setChapters(workingChapters);
                    setLessonTitle("");
                    setLessonDuration("15 min");
                    setLessonVideoUrl("");
                    setVideoSecretCode("");
                  }
                }
                const totalLessons = workingChapters.reduce((s, ch) => s + ch.lessons.length, 0);
                if (totalLessons === 0) {
                  alert("Ajoutez au moins une leçon (titre + vidéo ou PDF) en cliquant sur « + Ajouter la Leçon » avant de publier la formation.");
                  return;
                }
                // Une leçon vidéo/PDF sans fichier ne doit pas être publiée : c'est
                // exactement ce qui arrivait lorsqu'un upload était interrompu.
                const missingFile = workingChapters
                  .flatMap((ch) => ch.lessons)
                  .find(
                    (l) =>
                      (l.type === "video" || l.type === "pdf") &&
                      !String(l.videoUrl || "").trim()
                  );
                if (missingFile) {
                  alert(
                    `Le fichier de la leçon « ${missingFile.title} » est manquant (upload interrompu ?).\n` +
                      "Cliquez de nouveau sur « Fichier » / « Fichier PDF » pour terminer l'envoi, puis republiez."
                  );
                  return;
                }

                if (editingCourseId) {
                  // MODE ÉDITION : mettre à jour la formation existante
                  const updateResult = await onUpdateCourse(editingCourseId, {
                    title,
                    category: category as any,
                    categoryLabel: categoryLabel || category,
                    description,
                    fullDescription: description,
                    durationHours,
                    lessonsCount: totalLessons || lessonsCount,
                    price,
                    image,
                    level: level as any,
                    chapters: workingChapters.map((ch, ci) => ({
                      id: `chapter-${Date.now()}-${ci}`,
                      title: ch.title,
                      lessons: ch.lessons.map((l, li) => ({
                        id: `lesson-${Date.now()}-${ci}-${li}`,
                        title: l.title,
                        duration: l.duration,
                        // L'enum SQL lesson_type ne connaît que video/article/quiz :
                        // une leçon PDF est stockée en « article » + content = "pdf".
                        type: l.type === "pdf" ? "article" : l.type,
                        videoUrl: l.videoUrl,
                        content: l.type === "pdf" ? "pdf" : l.content || "",
                        videoProtected: (l as any).videoProtected,
                        videoCodeHash: (l as any).videoCodeHash || "",
                      })),
                    })),
                    quiz: quizQuestions.map((q, qi) => ({
                      id: `quiz-${Date.now()}-${qi}`,
                      question: q.question,
                      options: q.options,
                      correctAnswer: q.correctAnswer,
                      explanation: q.explanation,
                    })),
                  } as any);
                  if (updateResult && updateResult.success === false) {
                    alert(
                      updateResult.error ||
                        "La formation n'a pas pu être mise à jour. Vérifiez votre connexion puis réessayez."
                    );
                    return;
                  }
                } else {
                  // MODE CRÉATION
                  const createResult = await onAddCourse({
                    id: `course-${Date.now()}`,
                    title,
                    slug: title
                      .toLowerCase()
                      .normalize("NFD")
                      .replace(/[\u0300-\u036f]/g, "")
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-+|-+$/g, ""),
                    // Toujours un formateur valide, même si le centre n'a pas
                    // encore d'ownerId enregistré.
                    instructorId: center.ownerId || userId || "",
                    centerId: center.id,
                    category: category as any,
                    categoryLabel: categoryLabel || category,
                    description,
                    fullDescription: description,
                    level: level as any,
                    durationHours,
                    lessonsCount: totalLessons || lessonsCount,
                    price,
                    rating: 5.0,
                    reviewsCount: 0,
                    studentsCount: 0,
                    image,
                    instructor: { name: userEmail || "Formateur", role: "Formateur", avatar: "" },
                    learningOutcomes: [],
                    chapters: workingChapters.map((ch, ci) => ({
                      id: `chapter-${Date.now()}-${ci}`,
                      title: ch.title,
                      lessons: ch.lessons.map((l, li) => ({
                        id: `lesson-${Date.now()}-${ci}-${li}`,
                        title: l.title,
                        duration: l.duration,
                        // L'enum SQL lesson_type ne connaît que video/article/quiz :
                        // une leçon PDF est stockée en « article » + content = "pdf".
                        type: l.type === "pdf" ? "article" : l.type,
                        videoUrl: l.videoUrl,
                        content: l.type === "pdf" ? "pdf" : l.content || "",
                        videoProtected: (l as any).videoProtected,
                        videoCodeHash: (l as any).videoCodeHash || "",
                      })),
                    })),
                    quiz: quizQuestions.map((q, qi) => ({
                      id: `quiz-${Date.now()}-${qi}`,
                      question: q.question,
                      options: q.options,
                      correctAnswer: q.correctAnswer,
                      explanation: q.explanation,
                    })),
                  });
                  if (createResult && createResult.success === false) {
                    alert(
                      createResult.error ||
                        "La formation n'a pas pu être publiée. Vérifiez votre connexion puis réessayez."
                    );
                    return;
                  }
                }
                setEditingCourseId(null); setEditingCourse(null);
                setTitle(""); setDescription(""); setImage("");
                setChapters([]); setQuizQuestions([]); setActiveChapterIdx(null);
                setShowCourseSuccess(true);
                // On affiche immédiatement la liste des formations : le formateur
                // voit sa publication sans avoir à changer d'onglet.
                setActiveTab("lectures");
              }}
              className="w-full py-3.5 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow-lg flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              {editingCourseId ? "Enregistrer les Modifications" : "Publier la Formation (avec cours & quiz)"}
            </button>
          </div>
        )}


      {activeTab === "storage" && <div className={w.structured}>
        <section className={w.panel}>
          <div className={w.headerRow}><div><h2 className={w.sectionTitle}>Stockage vidéo</h2><p className={w.muted}>{hasRealQuota ? usedLabel + " utilisés" : "Aucun quota confirmé pour cet espace."}</p></div><HardDrive className={w.icon} /></div>
          {hasRealQuota && <progress className={w.storageProgress} aria-label="Utilisation du stockage vidéo" value={usedPct} max={100} />}
        </section>
        {center.id ? <section className={w.panel}>
          <h2 className={w.sectionTitle}>Ajouter de l’espace</h2><p className={w.muted}>Vérifiez le montant définitif à l’étape du paiement.</p>
          <div className={w.planGrid}>{[{ gb: 10, usd: 3 }, { gb: 25, usd: 6 }, { gb: 50, usd: 10 }].map(plan => (
            <button key={plan.gb} type="button" className={w.secondary} onClick={() => onBuyStorage(center, plan.gb, plan.usd)}><strong>{plan.gb} Go</strong><small>Voir le prix et le paiement</small></button>
          ))}</div>
        </section> : <div className={w.notice}><div><strong>Configurez d’abord votre centre</strong><p className={w.muted}>Vous pourrez ensuite consulter et augmenter son quota.</p></div>
          <button type="button" className={w.secondary} onClick={() => setShowCenterSetup(true)}>Configurer mon centre</button>
        </div>}
        {accountStoragePurchases.length > 0 && <section className={w.panel}>
          <h2 className={w.sectionTitle}>Historique d’achat</h2>
          <ul className={w.structured + " mt-3"}>{accountStoragePurchases.map(purchase => <li className={w.notice} key={purchase.id}>
            <strong>{purchase.amountGb} Go</strong><span className={w.muted}>{formatFcfa(purchase.amountUsd, rate)}</span><span className={w.badge}>{purchase.status}</span>
          </li>)}</ul>
        </section>}
      </div>}

        {/* Popup de confirmation d'enregistrement de la formation */}
        <SuccessConfirmationModal
          isOpen={showCourseSuccess}
          onClose={() => setShowCourseSuccess(false)}
          title="Formation enregistrée !"
          message="Votre formation est enregistrée. Retrouvez son statut de publication dans la liste de vos formations."
        />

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
