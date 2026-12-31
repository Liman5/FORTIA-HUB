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

import styles from "./DetailPresentation.module.css";
import { ReviewsSection } from "@/components/reviews/ReviewsSection";
import { ContactInstructorButton } from "@/components/messaging/ContactInstructorButton";
import { CourseFormulaPicker } from "@/components/protection/CourseFormulaPicker";
export interface CourseDetailData {
  contact: boolean;
  baseAvailable?: boolean;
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

  const baseAvailable = course.baseAvailable !== false;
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

  const openPlayer = () => {if(baseAvailable)router.push(courseLearnHref(course));};

  const buy = () => {
    if(!baseAvailable)return;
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
    baseAvailable && (hasAccess || userProfile?.enrolledCourseIds?.includes(course.id));
  return (
    <main className={styles.coursePage}>
      <article className={styles.courseArticle}>
        <header className={styles.categoryBar}>
          <button type="button" onClick={() => router.back()} aria-label="Retour" className={styles.backButton}>
            <ArrowLeft />
          </button>
          {course.categoryLabel}
        </header>
        <div className={styles.courseGrid}>
          <div className={styles.mediaColumn}>
            <div className={styles.cover}>
              {course.image ? (
                <img
                  className={styles.coverImage}
                  src={course.image}
                  alt={course.title}
                />
              ) : (
                <BookOpen className={styles.accent} size={50} />
              )}
            </div>
            <PublicCoursePreview courseId={course.id} poster={course.image} />
          </div>
          <section className={styles.courseInfo}>
            <p className={styles.level}>
              {course.level}
            </p>
            <h1 className={styles.title}>
              {course.title}
            </h1>
            <p className={styles.description}>{course.description}</p>
            <div className={styles.metrics}>
              <span><Star size={17} fill="currentColor" className={styles.accent} aria-hidden="true" />
              {course.reviewsCount
                ? course.rating.toFixed(1) +
                  " (" +
                  course.reviewsCount +
                  " avis)"
                : "Aucun avis"}
              </span><span><UserCheck className={styles.accent} size={18} aria-hidden="true" />
              {course.studentsCount} inscrits</span>
            </div>
            <nav className={styles.tabs} aria-label="Informations de la formation">
              {["Aperçu", "Programme", "Formateur", "Avis"].map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  onClick={() => select(t)}
                  className={styles.tab}
                >
                  {t}
                </button>
              ))}
            </nav>
            <div className={styles.tabPanel}>
              {tab === "Aperçu" && (
                <>
                  {course.fullDescription !== course.description && (
                    <p className="whitespace-pre-line">
                      {course.fullDescription}
                    </p>
                  )}
                  {[
                    baseAvailable?course.chapters.length +
                      " modules · " +
                      lessonsCount +
                      " leçons" +
                      (course.durationHours
                        ? " · " + course.durationHours + " h"
                        : ""):"Formation en visioconférence",
                    baseAvailable&&course.quizCount && "Quiz inclus",
                    baseAvailable&&course.certificate && "Attestation de fin",
                    ...course.outcomes,
                  ]
                    .filter(Boolean)
                    .map((s, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <CheckCircle2
                          size={17}
                          className={styles.accent}
                        />
                        {s}
                      </div>
                    ))}
                </>
              )}
              {tab === "Programme" && !baseAvailable && <p>Le calendrier, les séances et les objectifs sont détaillés dans chaque créneau en direct ci-dessous.</p>}
              {tab === "Programme" && baseAvailable &&
                course.chapters.map((c) => (
                  <details key={c.id} className={styles.chapter}>
                    <summary className="font-bold cursor-pointer">
                      {c.title}
                    </summary>
                    {c.lessons.map((l) => (
                      <p key={l.id} className={styles.lesson}>
                        {!owned && <Lock size={14} />}
                        {l.title}
                        <small className={styles.duration}>{l.duration}</small>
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
            <CourseFormulaPicker key={course.id} courseId={course.id} courseSlug={course.slug} standardAvailable={baseAvailable} standardPrice={isFree?"Gratuit":displayPrice.primary} loggedIn={isUserLoggedIn||isLoggedIn}>
            <footer className={styles.purchase}>
              <strong>
                {owned
                  ? isFree
                    ? "Gratuit"
                    : progress + " %"
                  : displayPrice.primary}
                {!owned && (
                  <small className={styles.secondaryPrice}>
                    {displayPrice.secondary}
                  </small>
                )}
              </strong>
              <button
                className={styles.primaryButton}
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
            </CourseFormulaPicker>
          </section>
        </div>
      </article>
    </main>
  );
}
