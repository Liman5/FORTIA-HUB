"use client";

import React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Lock,
  Play,
  ShoppingCart,
  Star,
  UserCheck,
} from "lucide-react";
import { useAuth, useCommerce } from "@/lib/store/domains/contexts";
import { courseLearnHref } from "@/lib/data/courseLearnLink";
import { PublicCoursePreview } from "@/components/CoursePreview";
import { useAppStore } from "@/lib/store/AppStore";
import { formatPricePair } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";

import { ReviewsSection } from "@/components/reviews/ReviewsSection";
import { ContactInstructorButton } from "@/components/messaging/ContactInstructorButton";
export interface CourseDetailData {
  contact: boolean;
  quizCount: number;
  certificate: boolean;
  id: string;
  slug: string;
  title: string;
  categoryLabel: string;
  description: string;
  fullDescription: string;
  level: string;
  durationHours: number;
  lessonsCount: number;
  price: number;
  rating: number;
  reviewsCount: number;
  studentsCount: number;
  image: string;
  badge: string;
  instructorName: string;
  instructorRole: string;
  instructorAvatar: string;
  outcomes: string[];
  chapters: {
    id: string;
    title: string;
    lessons: { id: string; title: string; duration: string; type: string }[];
  }[];
}

/**
 * Fiche formation (page dédiée /course/[slug]).
 * • Toutes les informations + prix en USD **et en FCFA**.
 * • Paywall : sans achat, le programme reste visible mais verrouillé.
 * • Après paiement, l'accès est reconnu (enrolled_course_ids côté serveur).
 */
export function CourseDetail({
  course,
  hasAccess,
  isLoggedIn,
}: {
  course: CourseDetailData;
  hasAccess: boolean;
  isLoggedIn: boolean;
}) {
  const router = useRouter();
  const { addToCart } = useCommerce();
  const { isUserLoggedIn, userProfile } = useAuth();
  const { siteContent } = useAppStore();

  const price = Number(course.price) || 0;
  const isFree = price === 0;
  const displayPrice = formatPricePair(price, useDisplayMoneyConfig(siteContent));
  const progress = Number(userProfile?.courseProgress?.[course.id]) || 0;
  const lessonsCount =
    course.lessonsCount ||
    course.chapters.reduce(
      (total, chapter) => total + chapter.lessons.length,
      0,
    );

  const openPlayer = () => router.push(courseLearnHref(course));

  const buy = () => {
    if (!isUserLoggedIn && !isLoggedIn) {
      router.push("/login");
      return;
    }
    addToCart({
      id: course.id,
      type: "course",
      title: course.title,
      price,
      image: course.image,
      categoryLabel: course.categoryLabel,
    });
    router.push("/cart?payer=1");
  };

  const [tab, select] = React.useState("Aperçu");
  const owned =
    hasAccess || userProfile?.enrolledCourseIds?.includes(course.id);
  return (
    <main className="max-w-5xl mx-auto px-2 sm:px-6 py-4 pb-28 text-[#071b39] dark:text-slate-100">
      <article className="overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-lg">
        <header className="bg-[#061e41] text-white flex gap-3 items-center py-3 px-4 text-sm">
          <button onClick={() => router.back()} aria-label="Retour">
            <ArrowLeft />
          </button>
          {course.categoryLabel}
        </header>
        <div className="grid lg:grid-cols-2 gap-4 p-3 sm:p-5">
          <div>
            <div className="aspect-video bg-[#061e41] rounded-xl overflow-hidden grid place-items-center">
              {course.image ? (
                <img
                  className="h-full w-full object-contain min-h-0"
                  src={course.image}
                  alt=""
                />
              ) : (
                <BookOpen className="text-amber-400" size={50} />
              )}
            </div>
            <PublicCoursePreview courseId={course.id} />
          </div>
          <section className="min-w-0">
            <p className="text-amber-700 dark:text-amber-400 font-bold uppercase text-xs">
              {course.level}
            </p>
            <h1 className="font-extrabold text-2xl leading-tight my-2 wrap-anywhere">
              {course.title}
            </h1>
            <p className="text-sm opacity-85">{course.description}</p>
            <div className="flex flex-wrap items-center gap-2 text-sm my-4">
              <Star size={17} fill="#ffbc19" stroke="#ffbc19" />
              {course.reviewsCount
                ? course.rating.toFixed(1) +
                  " (" +
                  course.reviewsCount +
                  " avis)"
                : "Aucun avis"}
              <UserCheck className="ml-3 text-amber-600" size={18} />
              {course.studentsCount} inscrits
            </div>
            <nav className="flex justify-between gap-2 text-xs sm:text-sm border-b border-slate-300">
              {["Aperçu", "Programme", "Formateur", "Avis"].map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => select(t)}
                  className={
                    "py-3 font-bold border-b-2 " +
                    (tab === t
                      ? "border-amber-500"
                      : "border-transparent opacity-70")
                  }
                >
                  {t}
                </button>
              ))}
            </nav>
            <div className="py-4 space-y-3 text-sm">
              {tab === "Aperçu" && (
                <>
                  {course.fullDescription !== course.description && (
                    <p className="whitespace-pre-line">
                      {course.fullDescription}
                    </p>
                  )}
                  {[
                    course.chapters.length +
                      " modules · " +
                      lessonsCount +
                      " leçons" +
                      (course.durationHours
                        ? " · " + course.durationHours + " h"
                        : ""),
                    course.quizCount && "Quiz inclus",
                    course.certificate && "Attestation de fin",
                    ...course.outcomes,
                  ]
                    .filter(Boolean)
                    .map((s, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <CheckCircle2
                          size={17}
                          className="text-amber-600 shrink-0"
                        />
                        {s}
                      </div>
                    ))}
                </>
              )}
              {tab === "Programme" &&
                course.chapters.map((c) => (
                  <details key={c.id}>
                    <summary className="font-bold cursor-pointer">
                      {c.title}
                    </summary>
                    {c.lessons.map((l) => (
                      <p key={l.id} className="flex items-center gap-2 py-2">
                        {!owned && <Lock size={14} />}
                        {l.title}
                        <small className="ml-auto">{l.duration}</small>
                      </p>
                    ))}
                  </details>
                ))}
              {tab === "Formateur" && (
                <>
                  <h2 className="font-bold">{course.instructorName}</h2>
                  <p>{course.instructorRole}</p>
                  {course.contact && (
                    <ContactInstructorButton courseId={course.id} />
                  )}
                </>
              )}
              {tab === "Avis" && (
                <ReviewsSection type="course" targetId={course.id} />
              )}
            </div>
            <footer className="flex items-center justify-between flex-wrap gap-3 border-t border-slate-200 pt-4">
              <strong>
                {owned
                  ? isFree
                    ? "Gratuit"
                    : progress + " %"
                  : displayPrice.primary}
                {!owned && (
                  <small className="block opacity-70">
                    {displayPrice.secondary}
                  </small>
                )}
              </strong>
              <button
                className="inline-flex gap-2 items-center rounded-xl px-4 py-3 font-bold text-sm bg-linear-to-b from-amber-300 to-amber-500 text-[#051934]"
                onClick={owned ? openPlayer : buy}
              >
                {owned ? (
                  <>
                    <Play size={17} />
                    {progress ? "Continuer" : "Commencer"}
                  </>
                ) : (
                  <>
                    <ShoppingCart size={17} />
                    Ajouter au panier
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      </article>
    </main>
  );
}
