"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Course, CartItem } from "@/lib/types";
import { ContentCover } from "@/components/discovery/ContentCover";
import { FortiaArtwork } from "@/components/discovery/FortiaArtwork";
import { FavoriteButton } from "@/components/ui/FavoriteButton";
import { publicCatalogueName } from "@/lib/data/explorer";
import styles from "./catalogue.module.css";
import {
  Clock,
  ListVideo,
  ShoppingCart,
  Play,
  Star,
  RotateCcw,
  X,
  ChevronDown,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { formatDisplayPrice, formatPricePair } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import {
  COURSE_VIEWS,
  applyCourseView,
  buildCategoryOptions,
  filterCoursesByCategoryParam,
  getCategoryLabel,
  hasFeaturedCourses,
} from "@/lib/data/courseCategories";

export interface CourseCatalogFilters {
  categorie?: string | null;
  vue?: string | null;
  centre?: string | null;
}

interface CourseCatalogProps {
  courses: Course[];
  onSelectCourse: (course: Course) => void;
  onAddToCart: (item: CartItem) => void;
  onRateCourse?: (courseId: string, rating: number) => void;
  searchQuery: string;
  /** Remonte la saisie au parent (mécanisme de recherche global existant). */
  onSearchChange?: (query: string) => void;
  /** Catégories réelles de la base (table `course_categories`). */
  dbCategories?: { id?: string; code?: string; label?: string }[];
  /** Filtres issus de l'URL : /academy?categorie=…&vue=…&centre=… */
  categoryParam?: string | null;
  viewParam?: string | null;
  centerParam?: string | null;
  centerName?: string | null;
  /** Nombre total de formations côté serveur (compteur de résultats). */
  catalogTotal?: number;
  /** Reste-t-il des formations à charger côté serveur ? */
  hasMoreCourses?: boolean;
  /** Charge la page suivante du catalogue (pagination serveur). */
  onLoadMoreCourses?: () => void;
  /** Synchronise l'URL lorsque l'utilisateur change un filtre. */
  onFiltersChange?: (next: CourseCatalogFilters) => void;
}

/** Nombre de formations affichées avant le bouton « Afficher plus ». */
const PAGE_SIZE = 12;

const LEVELS = ["Débutant", "Intermédiaire", "Avancé", "Expert", "Tous niveaux"];

const PRICE_RANGES: { id: string; label: string; test: (price: number) => boolean }[] = [
  { id: "all", label: "Tous les prix", test: () => true },
  { id: "free", label: "Gratuit", test: (price) => price === 0 },
  { id: "low", label: "Moins de 50 $", test: (price) => price > 0 && price < 50 },
  { id: "mid", label: "50 $ – 100 $", test: (price) => price >= 50 && price <= 100 },
  { id: "high", label: "Plus de 100 $", test: (price) => price > 100 },
];

/**
 * Catalogue des formations : recherche, filtres (catégorie, niveau, prix),
 * vues/tris, compteur de résultats, chargement progressif et état vide.
 * Toutes les données proviennent du store (aucune statistique inventée).
 */
export const CourseCatalog: React.FC<CourseCatalogProps> = ({
  courses,
  onSelectCourse,
  onAddToCart,
  onRateCourse,
  searchQuery,
  onSearchChange,
  dbCategories = [],
  categoryParam = null,
  viewParam = null,
  centerParam = null,
  centerName = null,
  onFiltersChange,
  catalogTotal,
  hasMoreCourses = false,
  onLoadMoreCourses,
}) => {
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const [selectedCategory, setSelectedCategory] = useState<string>(categoryParam || "all");
  const [selectedView, setSelectedView] = useState<string>(viewParam || "all");
  const [selectedLevel, setSelectedLevel] = useState<string>("all");
  const [selectedPrice, setSelectedPrice] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  /** Un filtre est-il actif ? (sert à choisir entre total serveur et résultats locaux) */
  const isFiltering =
    selectedView !== "all" ||
    selectedCategory !== "all" ||
    selectedLevel !== "all" ||
    selectedPrice !== "all" ||
    (searchQuery || "").trim().length > 0 ||
    !!categoryParam ||
    !!centerParam;

  /* Synchronisation avec l'URL : liens directs + boutons Retour/Avancer */
  useEffect(() => {
    setSelectedCategory(categoryParam || "all");
  }, [categoryParam]);

  useEffect(() => {
    setSelectedView(viewParam || "all");
  }, [viewParam]);

  /* Réinitialise l'affichage progressif à chaque changement de filtre */
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedCategory, selectedView, selectedLevel, selectedPrice, searchQuery, centerParam]);

  const categoryOptions = useMemo(
    () => buildCategoryOptions(courses || [], dbCategories, selectedCategory),
    [courses, dbCategories, selectedCategory]
  );

  const views = useMemo(
    () =>
      COURSE_VIEWS.filter(
        (view) => view.id !== "mises-en-avant" || hasFeaturedCourses(courses || [])
      ),
    [courses]
  );

  const filteredCourses = useMemo<Course[]>(() => {
    const q = (searchQuery || "").toLowerCase().trim();

    let list: Course[] = filterCoursesByCategoryParam(
      courses || [],
      selectedCategory === "all" ? null : selectedCategory
    );

    // Filtre par centre de formation (lien « Nos centres » de l'accueil)
    if (centerParam) {
      list = list.filter((course) => String(course?.centerId || "") === centerParam);
    }

    list = list.filter((course) => {
      const levelOk = selectedLevel === "all" || course?.level === selectedLevel;
      const range = PRICE_RANGES.find((r) => r.id === selectedPrice) || PRICE_RANGES[0];
      const priceOk = range.test(Number(course?.price) || 0);
      const searchOk =
        !q ||
        String(course?.title || "").toLowerCase().includes(q) ||
        String(course?.description || "").toLowerCase().includes(q) ||
        String(course?.categoryLabel || "").toLowerCase().includes(q);
      return levelOk && priceOk && searchOk;
    });

    return applyCourseView(list, selectedView);
  }, [courses, selectedCategory, selectedView, selectedLevel, selectedPrice, searchQuery, centerParam]);

  const visibleCourses = filteredCourses.slice(0, visibleCount);

  const categoryTitle = getCategoryLabel(selectedCategory, dbCategories);
  const title = centerParam
    ? `Formations – ${centerName || "Centre de formation"}`
    : selectedCategory === "all"
    ? "Toutes les formations"
    : /^formations?\b/i.test(categoryTitle)
    ? categoryTitle
    : `Formations en ${categoryTitle.toLowerCase()}`;

  const hasActiveFilters =
    selectedCategory !== "all" ||
    selectedView !== "all" ||
    selectedLevel !== "all" ||
    selectedPrice !== "all" ||
    !!centerParam ||
    !!searchQuery;

  const handleSelectCategory = (id: string) => {
    setSelectedCategory(id);
    onFiltersChange?.({ categorie: id === "all" ? null : id });
  };

  const handleSelectView = (id: string) => {
    setSelectedView(id);
    onFiltersChange?.({ vue: id === "all" ? null : id });
  };

  const handleReset = () => {
    setSelectedCategory("all");
    setSelectedView("all");
    setSelectedLevel("all");
    setSelectedPrice("all");
    onSearchChange?.("");
    onFiltersChange?.({ categorie: null, vue: null, centre: null });
  };

  return (
    <section className={`${styles.catalog} relative min-h-[600px] overflow-x-clip py-5`} id="courses-section">
      <div className="ibx-container relative z-10 space-y-4">

        {/* ===================== EN-TÊTE DU CATALOGUE ===================== */}
        <div className="space-y-3">
          <header className={styles.heading}>
            <div>
              <span className={styles.eyebrow}>Fortia Hub / Académie</span>
              <h1>{title}</h1>
              <p>Trouvez votre prochaine formation par thème, niveau ou prix.</p>
            </div>
            <span className={styles.resultCount} aria-live="polite">
              {isFiltering
                ? `${filteredCourses.length} résultat${filteredCourses.length > 1 ? "s" : ""}`
                : `${catalogTotal ?? filteredCourses.length} formation${(catalogTotal ?? filteredCourses.length) > 1 ? "s" : ""}`}
            </span>
          </header>
          {/* Recherche globale : puce retirable + filtres avancés */}
          <div className="flex flex-wrap items-center gap-2">
            {onSearchChange && (
              <label className="relative block min-w-0 flex-[1_1_15rem]">
                <span className="sr-only">Rechercher dans les formations</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  className="ibx-input w-full !pl-9"
                  value={searchQuery}
                  onChange={(event) => onSearchChange(event.target.value)}
                  placeholder="Rechercher une formation…"
                />
              </label>
            )}
            {searchQuery && (
              <button
                type="button"
                className="ibx-chip"
                data-active="true"
                onClick={() => onSearchChange?.("")}
                aria-label={`Retirer la recherche ${searchQuery}`}
              >
                « {searchQuery} »
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className={`ibx-btn ${
                showMoreFilters || selectedLevel !== "all" || selectedPrice !== "all"
                  ? "ibx-btn-primary"
                  : "ibx-btn-outline"
              }`}
              aria-expanded={showMoreFilters} aria-controls="course-filters"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Filtres
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${showMoreFilters ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>

            {hasActiveFilters && (
              <button type="button" onClick={handleReset} className="ibx-btn ibx-btn-ghost">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Réinitialiser
              </button>
            )}
          </div>

          {/* Filtres secondaires : niveau + prix */}
          {showMoreFilters && (
            <div className={styles.filters} id="course-filters">
              <label className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: "var(--ibx-fg-muted)" }}>
                Niveau
                <select
                  value={selectedLevel}
                  onChange={(e) => setSelectedLevel(e.target.value)}
                  className="ibx-select"
                >
                  <option value="all">Tous les niveaux</option>
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: "var(--ibx-fg-muted)" }}>
                Prix
                <select
                  value={selectedPrice}
                  onChange={(e) => setSelectedPrice(e.target.value)}
                  className="ibx-select"
                >
                  {PRICE_RANGES.map((range) => (
                    <option key={range.id} value={range.id}>
                      {range.id === "low" ? `Moins de ${formatDisplayPrice(50, money)}` : range.id === "mid" ? `${formatDisplayPrice(50, money)} à ${formatDisplayPrice(100, money)}` : range.id === "high" ? `Plus de ${formatDisplayPrice(100, money)}` : range.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {/* ========== CATÉGORIES (une seule ligne, défilement fluide) ========== */}
        <div className={styles.categories} role="group" aria-label="Catégories de formations">
          {categoryOptions.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleSelectCategory(cat.id)}
              aria-pressed={selectedCategory === cat.id}
              className={styles.tile}
            >
              <FortiaArtwork label={cat.label} slug={cat.id} className={styles.tileArtwork} mobileArtwork="category" />
              <span>{cat.label}{cat.count > 0 && <small className={styles.tileCount}>{cat.count} formation{cat.count > 1 ? "s" : ""}</small>}</span>
            </button>
          ))}
        </div>

        {/* ===================== VUES / TRIS ===================== */}
        <div className="ibx-scroll-x" role="group" aria-label="Trier les formations">
          <span className="ibx-label shrink-0">Trier</span>
          {views.map((view) => {
            const isActive = selectedView === view.id;
            return (
              <button
                key={view.id}
                type="button"
                onClick={() => handleSelectView(view.id)}
                aria-pressed={isActive}
                className="ibx-chip"
                data-active={isActive ? "true" : "false"}
              >
                {view.label}
              </button>
            );
          })}
        </div>

        {/* ===================== RÉSULTATS ===================== */}
        {filteredCourses.length === 0 ? (
          <div className="ibx-empty">
            <p className="ibx-h3">
              {hasMoreCourses ? "Aucune formation trouvée parmi les résultats chargés." : "Aucune formation disponible dans cette catégorie pour le moment."}
            </p>
            <p className="ibx-small mx-auto mt-1 max-w-md">
              Choisissez une autre catégorie ou parcourez l&apos;ensemble du catalogue.
            </p>
            {hasMoreCourses && onLoadMoreCourses && (
              <button type="button" onClick={onLoadMoreCourses} className="ibx-btn ibx-btn-outline mt-3">
                Charger les formations suivantes
              </button>
            )}
            <button type="button" onClick={handleReset} className="ibx-btn ibx-btn-primary ml-2 mt-3">
              Explorer toutes les formations
            </button>
          </div>
        ) : (
          <>
            <div className={styles.cards}>
              {visibleCourses.map((course) => (
                <CourseCardItem
                  key={course.id}
                  course={course}

                  onSelect={onSelectCourse}
                  onAddToCart={onAddToCart}
                  onRate={onRateCourse}
                />
              ))}
            </div>

            {/* Chargement progressif : liste locale d'abord, puis pages serveur */}
            {(visibleCount < filteredCourses.length || hasMoreCourses) && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (visibleCount < filteredCourses.length) {
                      setVisibleCount((count) => count + PAGE_SIZE);
                      return;
                    }
                    // Liste locale épuisée : on va chercher la page suivante
                    // côté serveur (le catalogue n'est jamais chargé d'un coup).
                    onLoadMoreCourses?.();
                  }}
                  className="ibx-btn ibx-btn-outline"
                >
                  {visibleCount < filteredCourses.length ? (
                    <>
                      Afficher plus ({filteredCourses.length - visibleCount} formation
                      {filteredCourses.length - visibleCount > 1 ? "s" : ""} restante
                      {filteredCourses.length - visibleCount > 1 ? "s" : ""})
                    </>
                  ) : (
                    <>Charger les formations suivantes</>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};

/* Carte de formation : des informations réelles et une couverture toujours stable. */
function CourseCardItem({
  course,
  onSelect,
  onAddToCart,
  onRate,
}: {
  course: Course;
  onSelect: (course: Course) => void;
  onAddToCart: (item: CartItem) => void;
  onRate?: (courseId: string, rating: number) => void;
}) {
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const price = Number(course.price);
  const hasPrice = course.price != null && Number.isFinite(price) && price >= 0;
  const pricePair = hasPrice ? formatPricePair(price, money) : null;
  const instructorName = publicCatalogueName([course.instructor?.name, (course as { instructorName?: string }).instructorName], "Équipe pédagogique");
  const avatarSrc = course.instructor?.avatar;
  const reviewsCount = Number(course.reviewsCount) || 0;
  const rating = Number(course.rating);
  const duration = Number(course.durationHours);
  const lessons = Number(course.lessonsCount);

  return (
    <article className={styles.card} data-kind="course">
      <div className={styles.media}>
        <ContentCover src={course.image} label={course.categoryLabel || course.title} slug={course.category} kind="course" className={styles.mediaCover} />
        <button
          type="button"
          onClick={() => onSelect(course)}
          className={styles.coverButton}
          aria-label={`Voir la formation ${course.title}`}
        />
        <span className={styles.badge}>Formation</span>
        {course.badge && <span className={styles.editorialBadge}>{course.badge}</span>}
        <div className={styles.mediaActions}>
          <FavoriteButton resourceType="course" resourceId={course.id} className={styles.fav} />
        </div>
      </div>
      <div className={styles.body}>
        {course.categoryLabel && <span className={styles.category}>{course.categoryLabel}</span>}
        <h3 className={styles.title}>
          <button type="button" onClick={() => onSelect(course)}>{course.title}</button>
        </h3>
        <div className={styles.creator}>
          {avatarSrc ? <img src={avatarSrc} alt="" loading="lazy" /> : (
            <span aria-hidden="true" className={styles.creatorAvatar}>{instructorName.charAt(0).toUpperCase()}</span>
          )}
          <span title={instructorName}>{instructorName}</span>
        </div>
        <div className={styles.meta}>
          {course.level && <span>{course.level}</span>}
          {duration > 0 && <span><Clock size={11} aria-hidden="true" />{duration.toLocaleString("fr-FR")} h</span>}
          {lessons > 0 && <span><ListVideo size={11} aria-hidden="true" />{lessons} leçon{lessons > 1 ? "s" : ""}</span>}
        </div>
        <div className={styles.reviews}>
          {reviewsCount > 0 && Number.isFinite(rating) && rating > 0 ? (
            <span className={styles.score}><Star size={12} aria-hidden="true" /><strong>{rating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</strong> ({reviewsCount})</span>
          ) : <span>Sans avis</span>}
          {onRate && (
            <details className={styles.ratingAction}>
              <summary>Noter</summary>
              <div className={styles.ratingButtons}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => onRate(course.id, star)}
                    aria-label={`Noter ${star} étoile${star > 1 ? "s" : ""}`}
                  >
                    <Star size={11} aria-hidden="true" fill={reviewsCount > 0 && star <= Math.round(rating) ? "currentColor" : "none"} />
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
        <div className={styles.footer}>
          <p className={styles.price}>
            {pricePair ? pricePair.primary : "Prix sur la fiche"}
            {pricePair?.secondary && <small>{pricePair.secondary}</small>}
          </p>
          <div className={styles.actions}>
            {hasPrice && (
              <button
                type="button"
                onClick={() => onAddToCart({ id: course.id, type: "course", title: course.title, price, image: course.image, categoryLabel: course.categoryLabel })}
                className={styles.iconButton}
                title="Ajouter au panier"
                aria-label={`Ajouter ${course.title} au panier`}
              >
                <ShoppingCart size={14} aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={() => onSelect(course)} className={styles.primary}>
              <Play size={13} aria-hidden="true" /> Voir le cours
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

