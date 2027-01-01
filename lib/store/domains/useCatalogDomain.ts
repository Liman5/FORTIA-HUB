"use client";

// ============================================================
// FORTIA HUB — DOMAINE « ACADÉMIE / CATALOGUE »
// ------------------------------------------------------------
// Extrait de `lib/store/AppStore.tsx` (Phase 2) : formations, catégories,
// centres de formation, commissions et achats de stockage des formateurs,
// chargement progressif du catalogue et progression pédagogique.
//
// Dépendances injectées : la session (`userProfile`, `setUserProfile`,
// `persistUserLearning`) et le rechargement global (`refreshPlatformData`).
// ============================================================

import { useCallback, useEffect, useState, useMemo,useRef } from "react";
import type {
  Course,
  CourseCategoryRecord,
  Certificate,
  TrainingCenter,
  InstructorCommission,
  InstructorStoragePurchase,
  UserProfile,
} from "@/lib/types";
import { fetchCatalog, fetchCourseDetail, fetchAllCourses, CATALOG_DEFAULT_LIMIT } from "@/lib/services/api/catalog";
import { apiWritePlatform } from "@/lib/services/platformWrite";
import { activeOfflineOwner,OFFLINE_LEASE_EVENT } from "@/lib/services/offlineSession";
import { listOffline } from "@/lib/services/offlineVideo";
import { readOfflineSnapshot,saveOfflineSnapshot,captureOfflineCover } from "@/lib/services/offlineSnapshots";
import { clearPlatformCache } from "@/lib/services/platformApi";


export interface CatalogDomainDeps {
  userProfile: UserProfile;
  /** Session active : le centre du formateur connecté en dépend. */
  isUserLoggedIn: boolean;
  setUserProfile: React.Dispatch<React.SetStateAction<UserProfile>>;
  persistUserLearning: (profile: UserProfile) => void;
  refreshPlatformData: () => Promise<void>;
}

export function useCatalogDomain({
  userProfile,
  isUserLoggedIn,
  setUserProfile,
  persistUserLearning,
  refreshPlatformData,
}: CatalogDomainDeps) {

  const [courses, setCourses] = useState<Course[]>([]);

  // Backfill a real thumbnail for earlier completed local downloads as their
  // catalogue entries become available online; never fetch arbitrary private URLs.
  const coverAttempts=useRef(new Set<string>());
  useEffect(()=>{
    if(!isUserLoggedIn||!userProfile?.id||!courses.length)return;
    let active=true;
    const update=async()=>{
      const owner=activeOfflineOwner();if(!owner||owner!==userProfile.id||!navigator.onLine)return;
      const rows=await listOffline(owner).catch(()=>[]);
      for(const id of new Set(rows.filter(r=>r.status==="ready").map(r=>r.courseId))){
        if(!active||activeOfflineOwner()!==owner)return;
        const course=courses.find(c=>c.id===id);if(!course?.image)continue;
        const key=owner+":"+id;if(coverAttempts.current.has(key))continue;
        coverAttempts.current.add(key);
        if(await readOfflineSnapshot(owner,"cover:"+id))continue;
        const cover=await captureOfflineCover(course.image);
        if(active&&cover&&activeOfflineOwner()===owner)await saveOfflineSnapshot(owner,"cover:"+id,{cover});
        else coverAttempts.current.delete(key);
      }
    };
    void update();window.addEventListener(OFFLINE_LEASE_EVENT,update);window.addEventListener("online",update);
    return()=>{active=false;window.removeEventListener(OFFLINE_LEASE_EVENT,update);window.removeEventListener("online",update);};
  },[courses,isUserLoggedIn,userProfile?.id]);

  const [catalogTotal, setCatalogTotal] = useState(0);

  const [catalogHasMore, setCatalogHasMore] = useState(false);

  const loadMoreCourses = useCallback(async () => {
    if (!catalogHasMore) return;
    const nextPage = Math.floor(courses.length / CATALOG_DEFAULT_LIMIT) + 1;
    const result = await fetchCatalog({ page: nextPage, limit: CATALOG_DEFAULT_LIMIT }, true);
    if (!result) return;

    setCourses((prev) => {
      const known = new Set(prev.map((c) => c.id));
      const additions = (result.courses as Course[]).filter((c) => !known.has(c.id));
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
    setCatalogTotal(result.total);
    setCatalogHasMore(result.hasMore);
  }, [catalogHasMore, courses.length]);

  const loadAllCourses = useCallback(async () => {
    const result = await fetchAllCourses(true);
    if (!result) return;
    setCourses(result.courses as Course[]);
    setCatalogTotal(result.total);
    setCatalogHasMore(false);
  }, []);

  const ensureCoursesByIds = useCallback(async (ids: string[]) => {
    if (!ids?.length) return;
    const missing = ids.filter((id) => id && !courses.some((c) => c.id === id)).slice(0, 12);
    if (missing.length === 0) return;

    const details = await Promise.all(missing.map((id) => fetchCourseDetail(id, true)));
    const found = details.filter(Boolean) as Course[];
    if (found.length === 0) return;

    setCourses((prev) => {
      const known = new Set(prev.map((c) => c.id));
      return [...prev, ...found.filter((c) => !known.has(c.id))];
    });
  }, [courses]);

  const [trainingCenters, setTrainingCenters] = useState<TrainingCenter[]>([]);

  const [courseCategories, setCourseCategories] = useState<CourseCategoryRecord[]>([]);
  const [instructorCommissions, setInstructorCommissions] = useState<InstructorCommission[]>([]);
  const [instructorStoragePurchases, setInstructorStoragePurchases] = useState<InstructorStoragePurchase[]>([]);
  const [instructorCenter, setInstructorCenter] = useState<TrainingCenter | null>(null);

  const createTrainingCenter = useCallback(
    async (data:{centerName:string;description:string}) => {
      const ownerId=userProfile?.id;
      if(!ownerId)return {success:false,error:"Connectez-vous."};
      const response=await apiWritePlatform("create-training-center",{ownerId,...data});
      if(!response.success||!response.center||response.center.ownerId!==ownerId)return {success:false,error:response.error||"Le centre n’a pas été confirmé."};
      const center=response.center;
      setTrainingCenters(prev=>[center,...prev.filter(c=>c.id!==center.id)]);
      setInstructorCenter(center);
      clearPlatformCache();
      void refreshPlatformData();
      window.dispatchEvent(new Event("fortia:wallet"));
      return {success:true};
    },[userProfile?.id,refreshPlatformData]
  );

  const updateInstructorCourse = useCallback(
    async (
      courseId: string,
      updates: Partial<Course>
    ): Promise<{ success: boolean; error?: string; id?: string }> => {
      setCourses((prev) =>
        prev.map((c) => (c.id === courseId ? { ...c, ...updates } : c))
      );
      const res = await apiWritePlatform("update-course", {
        id: courseId,
        title: updates.title,
        slug: updates.slug,
        category: updates.category,
        categoryLabel: updates.categoryLabel,
        description: updates.description,
        fullDescription: updates.fullDescription,
        level: updates.level,
        durationHours: updates.durationHours,
        lessonsCount: updates.lessonsCount,
        price: updates.price,
        image: updates.image,
        badge: updates.badge,
        instructorName: updates.instructor?.name,
        instructorRole: updates.instructor?.role,
        instructorAvatar: updates.instructor?.avatar,
        learningOutcomes: updates.learningOutcomes,
        isPublished: (updates as any).isPublished,
        chapters: updates.chapters,
        pedagogy: updates.pedagogy,
        quiz: updates.quiz,
      });
      if (!res.success) {
        return {
          success: false,
          error: res.error || "La formation n'a pas pu être mise à jour.",
        };
      }
      clearPlatformCache();
      await refreshPlatformData();
      await loadAllCourses();
      return { success: true, id: courseId };
    },
    [refreshPlatformData, loadAllCourses]
  );

  const rateCourse = useCallback(
    (courseId: string, rating: number) => {
      const userId = userProfile?.id;
      if (!userId) {
        alert("Connectez-vous pour noter une formation.");
        return;
      }
      const clamped = Math.max(1, Math.min(5, Math.round(rating)));

      apiWritePlatform("rate-course", {
        courseId,
        userId,
        rating: clamped,
      }).then((res: any) => {
        if (res?.alreadyRated) {
          alert("⭐ Vous avez déjà noté cette formation. Un seul vote est autorisé par personne.");
          return;
        }
        if (res?.success && typeof res.rating === "number") {
          setCourses((prev) =>
            prev.map((c) =>
              c.id === courseId
                ? { ...c, rating: res.rating, reviewsCount: res.reviewsCount }
                : c
            )
          );
        }
      });
    },
    [userProfile?.id]
  );

  const addInstructorCourse = useCallback(
    async (course: Course): Promise<{ success: boolean; id?: string; error?: string }> => {
      const tempId = String(course.id || `course-${Date.now()}`);
      const instructorId = userProfile?.id;
      if (!instructorId) {
        return {
          success: false,
          error: "Session expirée : reconnectez-vous pour publier une formation.",
        };
      }

      // Un identifiant de centre local (« center-1792… », créé hors ligne) ne
      // doit JAMAIS être envoyé en base : PostgreSQL rejette un UUID invalide et
      // la formation n'était alors jamais enregistrée (échec silencieux).
      const UUID_PATTERN =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const candidateCenterId = String(course.centerId || instructorCenter?.id || "");
      const centerId = UUID_PATTERN.test(candidateCenterId) ? candidateCenterId : "";

      const optimistic: Course = {
        ...(course as any),
        id: tempId,
        instructorId,
        centerId,
      } as Course;
      setCourses((prev) => [optimistic, ...prev]);

      const res = await apiWritePlatform("submit-course-by-instructor", {
        title: course.title,
        slug: course.slug || `cours-${Date.now()}`,
        instructorId,
        centerId: centerId || undefined,
        // Le serveur résout la catégorie par son CODE (« crypto », « ai »…).
        category: course.category,
        categoryLabel: course.categoryLabel || course.category,
        description: course.description,
        fullDescription: course.fullDescription,
        level: course.level,
        durationHours: course.durationHours,
        lessonsCount: course.lessonsCount,
        price: course.price,
        image: course.image,
        instructorName: course.instructor?.name,
        instructorRole: course.instructor?.role,
        instructorAvatar: course.instructor?.avatar,
        learningOutcomes: course.learningOutcomes,
        chapters: course.chapters || [],
        quiz: course.quiz || [],
        pedagogy:course.pedagogy,
        isPublished: (course as Course & {isPublished?:boolean}).isPublished??true,
      });

      if (!res.success || !res.id) {
        // Échec RÉEL : on retire la ligne optimiste (le formateur ne doit pas
        // croire à une publication qui n'existe pas en base).
        setCourses((prev) => prev.filter((c) => c.id !== tempId));
        return {
          success: false,
          error: res.error || "La formation n'a pas pu être enregistrée.",
        };
      }

      setCourses((prev) =>
        prev.map((c) => (c.id === tempId ? { ...c, id: res.id as string } : c))
      );
      clearPlatformCache();
      await refreshPlatformData();
      // Relecture depuis la base : ce qui est affiché est exactement ce qui est
      // enregistré (y compris les brouillons) — plus de « publié mais invisible ».
      await loadAllCourses();
      return { success: true, id: res.id };
    },
    [userProfile, instructorCenter, refreshPlatformData, loadAllCourses]
  );

  const addCourseCategory = useCallback(
    (payload: { label: string; code?: string; description?: string; iconName?: string }) => {
      const label = String(payload.label || "").trim();
      if (!label) {
        alert("Le nom de la catégorie est obligatoire.");
        return;
      }

      const tempId = `cat-${Date.now()}`;
      setCourseCategories((prev) => [
        ...prev,
        {
          id: tempId,
          code:
            payload.code ||
            label
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, ""),
          label,
          description: payload.description || "",
          iconName: payload.iconName || "",
          displayOrder: prev.length + 1,
          isActive: true,
        },
      ]);

      apiWritePlatform("create-course-category", {
        label,
        code: payload.code || "",
        description: payload.description || "",
        iconName: payload.iconName || "",
      }).then((res) => {
        if (res.success && res.id) {
          setCourseCategories((prev) =>
            prev.map((c) => (c.id === tempId ? { ...c, id: res.id as string } : c))
          );
        } else {
          alert(res.error || "Catégorie créée localement mais non enregistrée en base.");
        }
      });
    },
    []
  );

  const updateCourseCategory = useCallback((category: CourseCategoryRecord) => {
    setCourseCategories((prev) => prev.map((c) => (c.id === category.id ? category : c)));
    // Le libellé affiché sur les formations suit la catégorie (cohérence immédiate)
    setCourses((prev) =>
      prev.map((course) =>
        (course as any).categoryId === category.id || (course as any).category?.id === category.id
          ? ({ ...course, categoryLabel: category.label } as Course)
          : course
      )
    );
    apiWritePlatform("update-course-category", {
      id: category.id,
      label: category.label,
      description: category.description || "",
      iconName: category.iconName || "",
      displayOrder: category.displayOrder ?? 0,
      isActive: category.isActive ?? true,
    });
  }, []);

  const toggleCourseFeatured = useCallback((courseId: string, isFeatured: boolean) => {
    setCourses((prev) =>
      prev.map((course) => (course.id === courseId ? ({ ...course, isFeatured } as Course) : course))
    );
    apiWritePlatform("set-course-featured", { courseId, isFeatured });
  }, []);

  const deleteCourseCategory = useCallback(async (id: string): Promise<boolean> => {
    const res = await apiWritePlatform("delete-course-category", { id });
    if (!res.success) {
      alert(res.error || "Suppression impossible : cette catégorie est peut-être encore utilisée.");
      return false;
    }
    setCourseCategories((prev) => prev.filter((c) => c.id !== id));
    return true;
  }, []);

  const suspendInstructorCourse = useCallback((courseId: string) => {
    setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, isPublished: false } : c)));
    apiWritePlatform("suspend-course", { id: courseId });
  }, []);

  const deleteInstructorCourse = useCallback((courseId: string) => {
    setCourses((prev) => prev.filter((c) => c.id !== courseId));
    apiWritePlatform("delete-course", { id: courseId });
  }, []);

  const adminAddInstructor = useCallback(
    (_data:{email:string;centerName:string;description?:string;storageQuotaGb?:number}) => {
      alert("Le compte doit être vérifié. Son titulaire ouvre ensuite son propre centre depuis l’espace professionnel.");
    },[]
  );

  const addCourse = useCallback(
    (course: Course) => {
      setCourses((prev) => [course, ...prev]);
      apiWritePlatform("create-course", {
        title: course.title,
        slug: course.slug || `cours-${Date.now()}`,
        category: course.category,
        categoryLabel: course.categoryLabel || course.category,
        description: course.description,
        fullDescription: course.fullDescription,
        level: course.level,
        durationHours: course.durationHours,
        lessonsCount: course.lessonsCount,
        price: course.price,
        image: course.image,
        badge: course.badge,
        instructorName: course.instructor?.name || "",
        instructorRole: course.instructor?.role || "",
        instructorAvatar: course.instructor?.avatar || "",
        learningOutcomes: course.learningOutcomes || [],
        isPublished: (course as any).isPublished ?? true,
      });
    },
    [setCourses]
  );
  const updateCourse = useCallback(
    (course: Course) => {
      setCourses((prev) => prev.map((c) => (c.id === course.id ? course : c)));
      apiWritePlatform("update-course", {
        id: course.id,
        title: course.title,
        description: course.description,
        fullDescription: course.fullDescription,
        level: course.level,
        durationHours: course.durationHours,
        price: course.price,
        image: course.image,
        badge: course.badge,
        instructorName: course.instructor?.name || "",
        instructorRole: course.instructor?.role || "",
        instructorAvatar: course.instructor?.avatar || "",
        learningOutcomes: course.learningOutcomes || [],
        isPublished: (course as any).isPublished ?? true,
      });
    },
    [setCourses]
  );
  const deleteCourse = useCallback(
    (id: string) => setCourses((prev) => prev.filter((c) => c.id !== id)),
    [setCourses]
  );

  const recordCourseProgress = useCallback(
    (courseId: string, percent: number) => {
      if (!courseId || !userProfile) return;
      const safePct = Math.max(0, Math.min(100, Math.round(percent || 0)));
      const updated: UserProfile = {
        ...userProfile,
        courseProgress: {
          ...(userProfile.courseProgress || {}),
          [courseId]: safePct,
        },
      };
      persistUserLearning(updated);
    },
    [userProfile, persistUserLearning]
  );

  const grantCertificate = useCallback(
    (certificate: Certificate) => {
      // Phase 3 : l'attestation est délivrée par le serveur (vérification
      // progression + quiz). Ici on l'enregistre localement pour l'affichage,
      // sans jamais fabriquer de certificat de secours.
      if (!certificate?.id || !userProfile) return;
      const existing = userProfile.earnedCertificates || [];
      if (existing.some((entry) => entry.id === certificate.id)) return;

      const updated: UserProfile = {
        ...userProfile,
        earnedCertificates: [...existing, certificate],
      };
      setUserProfile(updated);
      try {
        localStorage.setItem("fortia_user_profile", JSON.stringify(updated));
      } catch {
        /* stockage local indisponible : l'attestation reste en base */
      }
    },
    [userProfile, setUserProfile]
  );

  const ensureCourseEnrollment = useCallback(
    (courseId: string) => {
      if (!courseId || !userProfile) return;
      const enrolled = userProfile.enrolledCourseIds || [];
      if (enrolled.includes(courseId)) return;
      const updated: UserProfile = {
        ...userProfile,
        enrolledCourseIds: [...enrolled, courseId],
        courseProgress: {
          ...(userProfile.courseProgress || {}),
          [courseId]: userProfile.courseProgress?.[courseId] ?? 0,
        },
      };
      persistUserLearning(updated);
    },
    [userProfile, persistUserLearning]
  );

  // --- Centre de formation du formateur connecté (synchronisé avec le profil) ---
  useEffect(() => {
    if (!isUserLoggedIn || !userProfile?.id) {
      setInstructorCenter(null);
      return;
    }
    // UN SEUL centre par compte : on sélectionne toujours le même de façon
    // déterministe (centre actif d'abord, puis le plus récent). Cela évite
    // qu'un compte affiche successivement plusieurs centres (IBX, IBXPRESS…).
    const owned = trainingCenters.filter((c) => c.ownerId === userProfile.id);
    const score = (c: TrainingCenter) => (c.status === "active" ? 2 : c.status === "pending" ? 1 : 0);
    const found =
      owned.sort((a, b) => {
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      })[0] || null;
    setInstructorCenter(found);
  }, [isUserLoggedIn, userProfile?.id, trainingCenters]);

  // Objet mémoïsé : son identité ne change que lorsqu'un état du domaine change
  // (les actions sont stables) — d'où des re-rendus strictement ciblés.
  return useMemo(
    () => ({
    setInstructorCenter,
    setInstructorStoragePurchases,
    setInstructorCommissions,
    setCourseCategories,
    setCourses,
    courses,
    addCourse,
    updateCourse,
    deleteCourse,
    courseCategories,
    addCourseCategory,
    updateCourseCategory,
    deleteCourseCategory,
    toggleCourseFeatured,
    trainingCenters,
    setTrainingCenters,
    instructorCommissions,
    instructorStoragePurchases,
    instructorCenter,
    createTrainingCenter,
    addInstructorCourse,
    updateInstructorCourse,
    suspendInstructorCourse,
    deleteInstructorCourse,
    rateCourse,
    recordCourseProgress,
    ensureCourseEnrollment,
    grantCertificate,
    adminAddInstructor,
    catalogTotal,
    setCatalogTotal,
    catalogHasMore,
    setCatalogHasMore,
    loadMoreCourses,
    loadAllCourses,
    ensureCoursesByIds,    }),
    [
      userProfile,
      isUserLoggedIn,
      setUserProfile,
      persistUserLearning,
      refreshPlatformData,
      courses,
      catalogTotal,
      catalogHasMore,
      trainingCenters,
      courseCategories,
      instructorCommissions,
      instructorStoragePurchases,
      instructorCenter,
    ]
  );
}
