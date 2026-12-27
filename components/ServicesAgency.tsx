"use client";

import type { CSSProperties, MouseEvent } from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check, Clock3, Images, Search, X } from "lucide-react";
import type { ServicePackage } from "@/lib/types";
import { FortiaArtwork } from "@/components/discovery/FortiaArtwork";
import { IbxLightbox } from "@/components/ui/IbxLightbox";
import { useAppStore } from "@/lib/store/AppStore";
import { formatPricePair } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import styles from "./services-agency.module.css";

interface ServicesAgencyProps {
  services: ServicePackage[];
}

const ART_KEYS: Readonly<Record<string, string>> = {
  Palette: "design-creation",
  Image: "photographie",
  FileText: "bureautique",
  Video: "montage-video",
  Share2: "marketing-digital",
  UserCheck: "business",
  Briefcase: "business",
};

const MOTION_CLASSES: Readonly<Record<string, string>> = {
  "fade-up": "svc-anim-fade-up",
  "zoom-in": "svc-anim-zoom-in",
  flip: "svc-anim-flip",
  "slide-in": "svc-anim-slide-in",
  pulse: "svc-anim-pulse",
};

function categoryLabel(category: string | undefined) {
  return category?.trim() || "Autres prestations";
}

function textKey(value: string) {
  return value.trim().toLocaleLowerCase("fr-FR").normalize("NFD").replace(/\p{M}/gu, "");
}

function serviceImages(service: ServicePackage): string[] {
  return [
    ...new Set(
      [service.image, ...(Array.isArray(service.images) ? service.images : [])]
        .filter((url): url is string => typeof url === "string" && /^(?:https?:\/\/|\/(?!\/))/i.test(url.trim()))
        .map((url) => url.trim()),
    ),
  ];
}

function StudioIllustration() {
  return (
    <svg className={styles.heroArtwork} viewBox="0 0 360 205" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="service-studio-board" x1="35" y1="12" x2="245" y2="180" gradientUnits="userSpaceOnUse">
          <stop stopColor="#224A72" />
          <stop offset="1" stopColor="#102D50" />
        </linearGradient>
        <linearGradient id="service-studio-gold" x1="183" y1="50" x2="318" y2="188" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF0C5" />
          <stop offset="1" stopColor="#E0AF45" />
        </linearGradient>
      </defs>
      <path d="M15 156 116 40l143-27 81 102-104 76-136 2z" fill="#0E3057" />
      <circle cx="220" cy="82" r="73" stroke="#315579" strokeDasharray="3 7" />
      <path d="M18 154h49m216-108h49M62 181h236" stroke="#315579" strokeWidth="1.2" strokeLinecap="round" />
      <g transform="rotate(-9 118 101)">
        <rect x="52" y="38" width="137" height="120" rx="14" fill="url(#service-studio-board)" stroke="#567A9F" />
        <path d="M52 61h137" stroke="#567A9F" />
        <circle cx="66" cy="50" r="2" fill="#D9A32B" />
        <circle cx="73" cy="50" r="2" fill="#BCD4EA" />
        <circle cx="80" cy="50" r="2" fill="#BCD4EA" />
        <rect x="69" y="77" width="102" height="54" rx="6" stroke="#7FA4CC" strokeDasharray="3 4" />
        <path d="M102 116l20-32 20 32m-31-12h22" stroke="#F3DCA0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M82 143h42m9 0h23" stroke="#9FBBD8" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g transform="rotate(11 242 122)">
        <rect x="183" y="66" width="117" height="98" rx="11" fill="url(#service-studio-gold)" />
        <path d="M199 109h85m-58-27v59m27-59v59" stroke="#AF761E" strokeOpacity=".37" strokeWidth="1.1" />
        <path d="m202 132 24-26 25 13 31-30" stroke="#14304E" strokeWidth="3.7" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="202" cy="132" r="4" fill="#14304E" />
        <circle cx="226" cy="106" r="4" fill="#14304E" />
        <circle cx="251" cy="119" r="4" fill="#14304E" />
        <circle cx="282" cy="89" r="4" fill="#14304E" />
      </g>
      <g transform="rotate(10 294 158)">
        <rect x="259" y="146" width="60" height="23" rx="6" fill="#FCF5E2" />
        <path d="M270 157h18m6 0h13" stroke="#8A5D18" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function ServiceCover({ service, image }: { service: ServicePackage; image?: string }) {
  const [failed, setFailed] = useState("");
  return (
    <>
      <FortiaArtwork label={service.category || service.title} slug={ART_KEYS[service.iconName]} className={styles.coverFallback} />
      {image && image !== failed && (
        // Respecter les fichiers et les recadrages configurés dans le catalogue.
        <img
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          className={styles.coverImage}
          style={{ objectPosition: service.imagePosition || "50% 50%" }}
          onError={() => setFailed(image)}
        />
      )}
    </>
  );
}

export function ServicesAgency({ services = [] }: ServicesAgencyProps) {
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [gallery, setGallery] = useState<{ images: string[]; index: number; title: string } | null>(null);
  const galleryTrigger = useRef<HTMLButtonElement | null>(null);
  const activeServices = useMemo(
    () => services.filter((service) => service.id && service.isActive !== false)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    [services],
  );
  const categories = useMemo(() => {
    const groups = new Map<string, { key: string; label: string; count: number }>();
    for (const service of activeServices) {
      const label = categoryLabel(service.category);
      const key = textKey(label);
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { key, label, count: 1 });
    }
    return [...groups.values()];
  }, [activeServices]);
  const selectedCategory = categories.some((group) => group.key === category) ? category : "";
  const filtered = useMemo(() => {
    const words = textKey(query).split(/\s+/).filter(Boolean);
    return activeServices.filter((service) => {
      if (selectedCategory && textKey(categoryLabel(service.category)) !== selectedCategory) return false;
      const terms = textKey([service.title, service.category, service.description, ...(service.deliverables || [])].filter(Boolean).join(" "));
      return words.every((word) => terms.includes(word));
    });
  }, [activeServices, query, selectedCategory]);

  function openGallery(event: MouseEvent<HTMLButtonElement>, images: string[], title: string) {
    galleryTrigger.current = event.currentTarget;
    setGallery({ images, index: 0, title });
  }

  const closeGallery = useCallback(() => {
    setGallery(null);
    requestAnimationFrame(() => galleryTrigger.current?.focus());
  }, []);

  return (
    <div className={`ibx-ui ${styles.page}`}>
      <div className={styles.container}>
        <header className={styles.hero}>
          <div className={styles.heroBody}>
            <span className={styles.heroKicker}>Fortia Hub · Services</span>
            <h1>Des experts pour concrétiser votre projet.</h1>
            <p>Identité visuelle, contenus, vidéo ou conseil : trouvez une prestation et découvrez ses livrables avant de commander.</p>
            <a className={styles.heroAction} href="#services-section">Voir les prestations <ArrowDown size={15} aria-hidden="true" /></a>
          </div>
          <StudioIllustration />
        </header>

        <section className={styles.listing} id="services-section" aria-labelledby="services-heading">
          <header className={styles.sectionHeader}>
            <div>
              <p className={styles.kicker}>Le catalogue</p>
              <h2 id="services-heading">Prestations professionnelles</h2>
            </div>
            <span className={styles.resultCount} aria-live="polite" aria-atomic="true">
              {filtered.length} prestation{filtered.length > 1 ? "s" : ""}
            </span>
          </header>
          <div className={styles.discovery}>
            <label className={styles.search}>
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Rechercher une prestation</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Rechercher : logo, vidéo, conseil…"
              />
            </label>
            {categories.length > 1 && (
              <div className={styles.categories} role="group" aria-label="Catégories de prestations">
                <button type="button" aria-pressed={!selectedCategory} onClick={() => setCategory("")}>Toutes</button>
                {categories.map((group) => (
                  <button type="button" key={group.key} aria-pressed={selectedCategory === group.key} onClick={() => setCategory(group.key)}>
                    {group.label}<span>{group.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {filtered.length ? (
            <div className={styles.grid}>
              {filtered.map((service, index) => {
                const images = serviceImages(service);
                const raw = service.startingPrice;
                const hasPrice = raw !== null && raw !== undefined && String(raw).trim() !== "" && Number.isFinite(Number(raw)) && Number(raw) >= 0;
                const price = hasPrice ? formatPricePair(Number(raw), money) : null;
                const accent = service.accentColor && /^#[\da-f]{6}$/i.test(service.accentColor) ? service.accentColor : undefined;
                const cardStyle = { "--service-accent": accent, animationDelay: `${Math.min(index, 4) * 45}ms` } as CSSProperties;
                const detail = `/service/${encodeURIComponent(service.id)}`;
                const deliverables = (service.deliverables || []).filter(Boolean).slice(0, 2);
                return (
                  <article
                    key={service.id}
                    className={`${styles.card} ${MOTION_CLASSES[service.cardAnimation || ""] || ""}`}
                    data-border={service.borderStyle ?? "gold"}
                    style={cardStyle}
                  >
                    <div className={styles.media}>
                      <ServiceCover service={service} image={images[0]} />
                      {images.length > 0 && (
                        <button
                          type="button"
                          className={styles.galleryButton}
                          aria-label={`Photos de ${service.title}`}
                          onClick={(event) => openGallery(event, images, service.title)}
                        >
                          <Images size={14} aria-hidden="true" /> <span>{images.length}</span>
                        </button>
                      )}
                    </div>
                    <div className={styles.cardBody}>
                      <div className={styles.labels}>
                        {service.category && <span>{service.category}</span>}
                        {(service.badgeText || service.featured) && <span className={styles.badge}>{service.badgeText || "En avant"}</span>}
                      </div>
                      <h3><Link href={detail}>{service.title}</Link></h3>
                      {service.description && <p className={styles.description}>{service.description}</p>}
                      {deliverables.length > 0 && (
                        <ul className={styles.deliverables} aria-label="Aperçu des livrables">
                          {deliverables.map((item, i) => <li key={i}><Check size={13} aria-hidden="true" /><span>{item}</span></li>)}
                        </ul>
                      )}
                      {service.estimatedDays && <p className={styles.delay}><Clock3 size={14} aria-hidden="true" /> {service.estimatedDays}</p>}
                    </div>
                    <footer className={styles.cardFooter}>
                      <div className={styles.price}>
                        {price ? <><span>{Number(raw) === 0 ? "Tarif" : "À partir de"}</span><strong>{price.primary}</strong>{price.secondary && <small>{price.secondary}</small>}</> : <span>Tarif sur la fiche</span>}
                      </div>
                      <Link href={detail} className={styles.detail} aria-label={`Voir la prestation ${service.title}`}>
                        Voir la prestation <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </footer>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className={styles.empty}>
              <FortiaArtwork label="Prestations" slug="business" className={styles.emptyArtwork} />
              <h3>{activeServices.length ? "Aucune prestation ne correspond" : "Aucune prestation disponible pour le moment"}</h3>
              <p>{activeServices.length ? "Essayez un autre mot-clé ou parcourez toutes les catégories." : "Les prestations publiées apparaîtront ici."}</p>
              {activeServices.length > 0 && (
                <button type="button" onClick={() => { setQuery(""); setCategory(""); }}>
                  <X size={15} aria-hidden="true" /> Effacer les filtres
                </button>
              )}
            </div>
          )}
        </section>
        <aside className={styles.guide} aria-labelledby="service-guide-heading">
          <h2 id="service-guide-heading">Comment commander ?</h2>
          <ol>
            <li><span aria-hidden="true">01</span><div><strong>Explorez</strong><p>Consultez les livrables, les options et le délai sur la fiche.</p></div></li>
            <li><span aria-hidden="true">02</span><div><strong>Choisissez</strong><p>Ajoutez la prestation à votre panier depuis sa fiche.</p></div></li>
            <li><span aria-hidden="true">03</span><div><strong>Vérifiez</strong><p>Retrouvez le récapitulatif dans le panier avant de payer.</p></div></li>
          </ol>
        </aside>
      </div>

      <IbxLightbox
        images={(gallery?.images || []).map((src, index) => ({ src, alt: `${gallery?.title} · Photo ${index + 1}` }))}
        index={gallery?.index ?? 0}
        open={!!gallery}
        onClose={closeGallery}
        onIndexChange={(next) => setGallery((current) => current ? { ...current, index: next } : null)}
        label={gallery?.title ? `Photos de ${gallery.title}` : "Photos de la prestation"}
      />
    </div>
  );
}
