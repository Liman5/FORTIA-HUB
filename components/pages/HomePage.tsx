"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, Clock3, MapPin, Pause, Play, Star, Store } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { useCatalog, useMarketplace } from "@/lib/store/domains/contexts";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { buildCategoryOptions, sortByPopularity } from "@/lib/data/courseCategories";
import { buildProductCategories, NON_DIGITAL_TYPES } from "@/lib/data/productCategories";
import { formatPricePair, resolveMoneyConfig, type MoneyConfig } from "@/lib/data/currency";
import { ContentCard } from "@/components/discovery/ContentCard";
import { FortiaArtwork } from "@/components/discovery/FortiaArtwork";
import { storeHref } from "@/lib/data/storeSlug";
import { buildMixedFeed, listFreeCourses, listFreeProducts, toCourseItem, toProductItem, type ExplorerItem } from "@/lib/data/explorer";
import { prepareHomeBanners, type HomeBanner } from "@/lib/data/homeBanners";
import styles from "./FortiaHome.module.css";

export function buildAcademyCategoryUrl(slug: string): string {
  return "/academy?categorie=" + encodeURIComponent(slug);
}

const quickLinks = [
  { href: "/academy", label: "Formations", detail: "Apprendre", art: "Développement personnel", slug: "developpement-personnel", tone: "blue" },
  { href: "/marketplace", label: "Produits numériques", detail: "Télécharger", art: "Commerce", slug: "commerce", tone: "mint" },
  { href: "/services", label: "Services", detail: "Commander", art: "Business", slug: "business", tone: "lilac" },
  { href: "/gratuit", label: "Gratuit", detail: "Accès libre", art: "Ressources", slug: "gratuit", tone: "sand" },
] as const;

const resources = [
  { type: "ebook", label: "Ebooks & guides" },
  { type: "canva_template", label: "Templates Canva" },
  { type: "ai_prompts", label: "Prompts IA" },
  { type: "business_plan", label: "Business plans" },
] as const;

function LearnIllustration() {
  return (
    <svg viewBox="0 0 260 184" className={styles.heroArt} aria-hidden="true" fill="none">
      <path d="M20 153.5h225M33 36h210M43 12v161M121 6v171M199 12v161" stroke="#4F6A8A" strokeOpacity=".24" strokeDasharray="4 5" />
      <ellipse cx="146" cy="150" rx="101" ry="20" fill="#050F21" fillOpacity=".55" />
      <path d="m61 128 71-24 78 27-69 29z" fill="#224D9C" />
      <path d="M61 128v9l80 31v-8z" fill="#123168" />
      <path d="m141 160 69-29v8l-69 29z" fill="#2B61B2" />
      <path d="m76 116 70 24 64-25-63-26z" fill="#E8DCC4" />
      <path d="M76 116v12l70 24v-12z" fill="#F3EAD8" />
      <path d="M210 115v12l-64 25v-12z" fill="#BDAA87" />
      <path d="m76 112 70 24 65-25-63-25z" fill="#DAA744" />
      <path d="m86 101 1-17 49 13 55-23 4 27-54 22z" fill="#1E3F7E" />
      <path d="m86 101 55 22v-12L87 88z" fill="#2B59A0" />
      <path d="M91 90V43l48 13 48-13v47l-48 18z" fill="#F7F0DD" />
      <path d="M139 56v52L91 90V43z" fill="#FFF6E2" />
      <path d="M139 57c-12-10-27-14-45-13v46c20 1 34 7 45 16 12-11 29-17 44-18V44c-17 1-31 6-44 13Z" stroke="#D6C5A4" strokeWidth="1.7" />
      <path d="m102 57 25 10m-25-2 25 10m-25-2 19 8m29-14 24-8m-24 16 24-8m-24 16 17-6" stroke="#A99163" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
      <path d="m82 43 55-20 60 18-55 25z" fill="#E1B761" />
      <path d="m82 43 60 23 55-25v5l-55 26-60-24z" fill="#A97624" />
      <path d="m166 55 17 4v19" stroke="#E7BC67" strokeWidth="2.8" strokeLinecap="round" />
      <path d="m180 81 3-5 4 5v10h-7z" fill="#D7A646" />
      <path d="M44 86V65l18-5v21zM209 104V81l18-6v23z" fill="#335FAD" />
      <path d="m44 65 18-5 9 4-18 6zm165 16 18-6 10 5-18 6z" fill="#6285C6" />
      <path d="m209 104 10 4V86l-10-5zM44 86l9 4V70l-9-5z" fill="#22487E" />
      <circle cx="213" cy="42" r="6" fill="#E1B761" fillOpacity=".72" />
      <circle cx="58" cy="110" r="3.8" fill="#E1B761" fillOpacity=".6" />
    </svg>
  );
}

function HomeIntro() {
  return (
    <section className={styles.intro} aria-labelledby="home-title">
      <div className={styles.introCopy}>
        <span className={styles.kicker}>Apprendre · Bâtir · Réussir</span>
        <h1 id="home-title">Développez vos compétences</h1>
        <p>Des formations, des ressources et des experts pour avancer à votre rythme.</p>
        <Link href="/academy" className={styles.introAction}>Explorer les formations <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <LearnIllustration />
    </section>
  );
}

function slideMotion(animation: HomeBanner["animation"]) {
  if (animation === "slide") return { initial: { opacity: 0, x: 28 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -28 } };
  if (animation === "zoom") return { initial: { opacity: 0, scale: 1.06 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 1 } };
  if (animation === "flip") return { initial: { opacity: 0, rotateY: 25 }, animate: { opacity: 1, rotateY: 0 }, exit: { opacity: 0, rotateY: -25 } };
  return { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };
}

function ManagedBanners({ slides }: { slides: HomeBanner[] }) {
  const [selected, setSelected] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(false);
  const root = useRef<HTMLElement>(null);
  const startTouch = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const reduceMotion = useReducedMotion();
  const index = slides.length ? selected % slides.length : 0;
  const slide = slides[index];
  const go = (next: number) => setSelected((next + slides.length) % slides.length);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setInView(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [slides.length]);

  useEffect(() => {
    if (!slide || !inView || reduceMotion || paused || hovered || focused || slides.length < 2) return;
    const timer = window.setTimeout(() => setSelected((current) => (current + 1) % slides.length), slide.interval);
    return () => window.clearTimeout(timer);
  }, [index, inView, slide, slides.length, paused, hovered, focused, reduceMotion]);

  if (!slide) return null;

  function onTouchEnd(event: TouchEvent) {
    const start = startTouch.current;
    startTouch.current = null;
    const end = event.changedTouches[0];
    if (!start || !end || slides.length < 2) return;
    const movement = end.clientX - start.x;
    if (Math.abs(movement) < 42 || Math.abs(movement) < Math.abs(end.clientY - start.y)) return;
    suppressClick.current = true;
    go(index + (movement < 0 ? 1 : -1));
  }

  const image = (
    // Published assets keep their admin-selected focal point and link.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={slide.image} alt={slide.label} style={{ objectPosition: slide.position }} draggable={false} />
  );
  return (
    <section
      ref={root}
      className={styles.banners}
      aria-label="À la une"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div
        className={styles.bannerArt}
        onTouchStart={(event) => {
          suppressClick.current = false;
          const point = event.touches[0];
          startTouch.current = point ? { x: point.clientX, y: point.clientY } : null;
        }}
        onTouchEnd={onTouchEnd}
      >
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            key={slide.id + "|" + slide.image}
            className={styles.bannerSlide}
            {...(reduceMotion || slide.animation === "none" ? {} : slideMotion(slide.animation))}
            transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut" }}
          >
            {slide.href ? (
              <Link
                href={slide.href}
                target={slide.external ? "_blank" : undefined}
                rel={slide.external ? "noopener noreferrer" : undefined}
                prefetch={false}
                onClick={(event) => {
                  if (suppressClick.current) {
                    event.preventDefault();
                    suppressClick.current = false;
                  }
                }}
                aria-label={slide.actionLabel || slide.label}
              >
                {image}
              </Link>
            ) : image}
          </motion.div>
        </AnimatePresence>
      </div>
      {slides.length > 1 && (
        <div className={styles.bannerControls}>
          <button onClick={() => go(index - 1)} type="button" aria-label="Bannière précédente"><ChevronLeft size={16} aria-hidden="true" /></button>
          <div className={styles.bannerDots}>
            {slides.map((item, i) => (
              <button key={item.id + "|" + item.image} onClick={() => go(i)} type="button" aria-label={"Afficher la bannière " + (i + 1)} aria-current={i === index ? "true" : undefined} />
            ))}
          </div>
          <button onClick={() => go(index + 1)} type="button" aria-label="Bannière suivante"><ChevronRight size={16} aria-hidden="true" /></button>
          {!reduceMotion && (
            <button onClick={() => setPaused((value) => !value)} type="button" aria-label={paused ? "Reprendre le défilement" : "Suspendre le défilement"}>
              {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Section({ title, subtitle, action, href, children, className }: { title: string; subtitle?: string; action: string; href: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className={styles.sectionHeader}>
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <Link href={href} className={styles.seeAll}>{action} <ChevronRight size={16} aria-hidden="true" /></Link>
      </div>
      {children}
    </section>
  );
}

function Rail({ children, label, className = "" }: { children: ReactNode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [canLeft, setLeft] = useState(false);
  const [canRight, setRight] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      setLeft(element.scrollLeft > 4);
      setRight(element.scrollWidth - element.scrollLeft - element.clientWidth > 4);
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [children]);
  const move = (direction: number) => {
    const element = ref.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth * 0.82, behavior: reduceMotion ? "instant" : "smooth" });
  };
  return (
    <div className={styles.railWrap}>
      <div ref={ref} className={styles.rail + " " + className} role="group" aria-label={label}>{children}</div>
      {canLeft && <button type="button" className={styles.railPrev} onClick={() => move(-1)} aria-label={"Faire défiler " + label + " vers la gauche"}><ChevronLeft size={18} aria-hidden="true" /></button>}
      {canRight && <button type="button" className={styles.railNext} onClick={() => move(1)} aria-label={"Faire défiler " + label + " vers la droite"}><ChevronRight size={18} aria-hidden="true" /></button>}
    </div>
  );
}

function ItemRail({ items, label, money }: { items: ExplorerItem[]; label: string; money: MoneyConfig }) {
  return (
    <Rail label={label} className={styles.cardRail}>
      {items.map((item) => <div key={item.key} className={styles.contentTile}><ContentCard item={item} money={money} variant="compact" /></div>)}
    </Rail>
  );
}

function CategoryTiles({ entries, href, label }: { entries: { id: string; label: string; count: number; image?: string }[]; href: (id: string) => string; label: string }) {
  return (
    <Rail label={label} className={styles.categoryRail}>
      {entries.map((category) => (
        <Link href={href(category.id)} key={category.id} className={styles.categoryTile}>
          <span className={styles.categoryArt}>
            {category.image ? <img src={category.image} alt="" loading="lazy" /> : <FortiaArtwork label={category.label} slug={category.id} kind="category" />}
          </span>
          <span>{category.label}</span>
          <small>{category.count} {label === "catégories de formation" ? (category.count === 1 ? "formation" : "formations") : (category.count === 1 ? "ressource" : "ressources")}</small>
        </Link>
      ))}
    </Rail>
  );
}

function Portrait({ src, label }: { src?: string; label: string }) {
  if (src) return <img src={src} alt="" loading="lazy" className={styles.portrait} />;
  return <span className={styles.portraitFallback} aria-hidden="true">{(label || "F").slice(0, 1).toLocaleUpperCase("fr-FR")}</span>;
}

export function HomePage() {
  const { marketplaceProducts, freelances, stores } = useMarketplace();
  const { courses, trainingCenters, courseCategories } = useCatalog();
  const { platformLoaded, siteBanners, siteContent } = useAppStore();
  const money = useMemo(() => resolveMoneyConfig(siteContent), [siteContent]);
  const banners = useMemo(() => prepareHomeBanners(siteBanners), [siteBanners]);
  const publishedCourses = useMemo(() => (courses || []).filter((course) => (course as { isPublished?: boolean }).isPublished !== false), [courses]);
  const products = useMemo(() => (marketplaceProducts || []).filter((product) => product?.isPublished && product.isApproved !== false && !NON_DIGITAL_TYPES.includes(String(product.type))), [marketplaceProducts]);
  const popularCourses = useMemo(() => sortByPopularity(publishedCourses).slice(0, 8).map(toCourseItem), [publishedCourses]);
  const shopProducts = useMemo(() => [...products].sort((a, b) => Number(Boolean(b.isPopular)) - Number(Boolean(a.isPopular)) || b.salesCount - a.salesCount || b.rating - a.rating).slice(0, 8).map(toProductItem), [products]);
  const freeCourses = useMemo(() => listFreeCourses(publishedCourses).slice(0, 6).map(toCourseItem), [publishedCourses]);
  const freeProducts = useMemo(() => listFreeProducts(products).slice(0, 6).map(toProductItem), [products]);
  const mix = useMemo(() => buildMixedFeed(publishedCourses, products, 30).filter((item) => ![...popularCourses, ...shopProducts, ...freeCourses, ...freeProducts].some((shown) => shown.key === item.key)).slice(0, 8), [publishedCourses, products, popularCourses, shopProducts, freeCourses, freeProducts]);
  const trainingCategories = useMemo(() => buildCategoryOptions(publishedCourses, courseCategories)
    .filter((category) => category.id !== "all" && category.id !== "gratuit")
    .map((category) => {
      const record = courseCategories.find((row) => row.code === category.id);
      const image = record && ("imageUrl" in record ? record.imageUrl : undefined);
      return { ...category, image: typeof image === "string" && image.trim() ? image : undefined };
    }), [publishedCourses, courseCategories]);
  const productCategories = useMemo(() => buildProductCategories(products).filter((category) => category.slug !== "gratuit").slice(0, 8).map((category) => ({ ...category, id: category.slug })), [products]);
  const activeStores = (stores || []).filter((store) => store?.status === "active").slice(0, 8);
  const centers = (trainingCenters || []).filter((center) => center?.status === "active").slice(0, 8);
  const experts = (freelances || []).filter((profile) => profile?.kycVerified || profile?.canSellServices).slice(0, 8);
  const resourceTiles = resources.flatMap((resource) => {
    const matches = products.filter((product) => product.type === resource.type);
    if (!matches.length) return [];
    const prices = matches.map((product) => Number(product.price)).filter((price) => Number.isFinite(price) && price >= 0);
    return [{ ...resource, price: prices.length ? Math.min(...prices) : undefined }];
  }).filter((tile) => tile.price !== undefined);

  return (
    <div className={styles.page}>
      <div className={styles.flow}>
        <div className={styles.heroStack + (banners.length ? " " + styles.heroWithBanner : "")}>
          <HomeIntro />
          {banners.length > 0 && <ManagedBanners slides={banners} />}
        </div>

        <nav aria-label="Explorer Fortia Hub" className={styles.shortcuts}>
          {quickLinks.map((shortcut) => (
            <Link key={shortcut.href} href={shortcut.href} className={styles.shortcut} data-tone={shortcut.tone}>
              <FortiaArtwork label={shortcut.art} slug={shortcut.slug} kind="category" className={styles.shortcutArt} />
              <span><strong>{shortcut.label}</strong><small>{shortcut.detail}</small></span>
            </Link>
          ))}
        </nav>

        <ErrorBoundary variant="section" label="catalogue d’accueil">
          {trainingCategories.length > 0 && (
            <Section title="Explorer les formations par catégorie" action="Voir tout" href="/academy/categories">
              <CategoryTiles entries={trainingCategories} href={buildAcademyCategoryUrl} label="catégories de formation" />
            </Section>
          )}

          {!platformLoaded && <p className={styles.loading} role="status"><Clock3 size={17} aria-hidden="true" /> Chargement du catalogue…</p>}

          {popularCourses.length > 0 && (
            <Section title="Formations populaires" subtitle="Choisissez quoi apprendre ensuite." action="Voir tout" href="/academy">
              <ItemRail items={popularCourses} label="les formations populaires" money={money} />
            </Section>
          )}

          {shopProducts.length > 0 && (
            <Section title="Produits numériques" subtitle="Des ressources à utiliser dans vos projets." action="Voir tout" href="/marketplace">
              <ItemRail items={shopProducts} label="les produits numériques" money={money} />
            </Section>
          )}

          {productCategories.length > 0 && (
            <Section title="Explorer les produits numériques par catégorie" action="Voir tout" href="/marketplace/categories">
              <CategoryTiles entries={productCategories} href={(id) => "/marketplace?categorie=" + encodeURIComponent(id)} label="catégories de produits numériques" />
            </Section>
          )}

          {(freeCourses.length > 0 || freeProducts.length > 0) && (
            <Section title="Espace gratuit" subtitle="Formations et ressources accessibles sans paiement." action="Voir tout" href="/gratuit" className={styles.freeSection}>
              {freeCourses.length > 0 && <div className={styles.freeRow}><Link href="/gratuit/formations">Formations gratuites <ChevronRight size={15} aria-hidden="true" /></Link><ItemRail items={freeCourses} label="les formations gratuites" money={money} /></div>}
              {freeProducts.length > 0 && <div className={styles.freeRow}><Link href="/gratuit/produits">Produits numériques gratuits <ChevronRight size={15} aria-hidden="true" /></Link><ItemRail items={freeProducts} label="les produits gratuits" money={money} /></div>}
            </Section>
          )}

          {activeStores.length > 0 && (
            <Section title="Boutiques des créateurs" action="Voir tout" href="/marketplace">
              <Rail label="les boutiques">
                {activeStores.map((store) => (
                  <Link href={storeHref(store)} key={store.id} className={styles.directoryTile}>
                    {store.banner ? <img src={store.banner} alt="" loading="lazy" className={styles.directoryCover} /> : <FortiaArtwork label="Commerce" slug="commerce" className={styles.directoryCover} />}
                    <span className={styles.directoryLabel}><Portrait src={store.logo} label={store.name} /><strong>{store.name}</strong></span>
                  </Link>
                ))}
              </Rail>
            </Section>
          )}

          {mix.length > 0 && <Section title="À découvrir aussi" action="Explorer" href="/decouvrir"><ItemRail items={mix} label="les autres contenus" money={money} /></Section>}

          {centers.length > 0 && (
            <Section title="Centres de formation" action="Voir tout" href="/centres">
              <Rail label="les centres">
                {centers.map((center) => (
                  <Link href={"/centres/" + encodeURIComponent(center.id)} key={center.id} className={styles.directoryTile}>
                    {center.banner ? <img src={center.banner} alt="" loading="lazy" className={styles.directoryCover} /> : <FortiaArtwork label="Formations" slug="developpement-personnel" className={styles.directoryCover} />}
                    <span className={styles.directoryLabel}>
                      <Portrait src={center.logo} label={center.centerName} />
                      <span><strong>{center.centerName}</strong>{center.isVerified && <small>Centre vérifié</small>}</span>
                    </span>
                  </Link>
                ))}
              </Rail>
            </Section>
          )}

          {experts.length > 0 && (
            <Section title="Freelances et experts" action="Voir tout" href="/freelances">
              <Rail label="les freelances">
                {experts.map((profile) => (
                  <Link href={"/freelances/" + encodeURIComponent(profile.id)} key={profile.id} className={styles.directoryTile}>
                    <span className={styles.directoryLabel}>
                      <Portrait src={profile.avatar} label={profile.name} />
                      <span><strong>{profile.name} {profile.kycVerified && <BadgeCheck size={14} aria-label="Vérifié" />}</strong><small>{profile.title || profile.category}</small></span>
                    </span>
                    {(profile.rating > 0 || profile.location) && <span className={styles.directoryMeta}>
                      {profile.rating > 0 && <span><Star size={14} aria-hidden="true" /> {profile.rating}</span>}
                      {profile.location && <span><MapPin size={14} aria-hidden="true" /> {profile.location}</span>}
                    </span>}
                  </Link>
                ))}
              </Rail>
            </Section>
          )}

          {resourceTiles.length > 0 && (
            <Section title="Ressources numériques" action="Voir tout" href="/marketplace/ressources">
              <Rail label="les ressources numériques">
                {resourceTiles.map((tile) => (
                  <Link href={"/marketplace/ressources?type=" + encodeURIComponent(tile.type)} key={tile.type} className={styles.categoryTile}>
                    <span className={styles.categoryArt}><FortiaArtwork label={tile.label} kind="product" format={tile.type} /></span>
                    <span>{tile.label}</span>
                    <small>{tile.price === 0 ? "Gratuit" : "Dès " + formatPricePair(tile.price ?? 0, money).primary}</small>
                  </Link>
                ))}
              </Rail>
            </Section>
          )}

          {platformLoaded && publishedCourses.length === 0 && products.length === 0 && (
            <p className={styles.empty}><Store size={18} aria-hidden="true" /> Le catalogue n’affiche pas encore de contenu.</p>
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
