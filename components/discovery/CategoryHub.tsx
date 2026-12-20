"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Search } from "lucide-react";
import { buildCategoryOptions, normalizeText } from "@/lib/data/courseCategories";
import { REFERENCE_PRODUCT_CATEGORIES } from "@/components/CategorySelect";
import { buildProductCategories } from "@/lib/data/productCategories";
import { useCatalog, useMarketplace } from "@/lib/store/domains/contexts";
import { useAppStore } from "@/lib/store/AppStore";
import { FortiaArtwork } from "./FortiaArtwork";
import styles from "./category-hub.module.css";

type Kind = "course" | "product" | "resource";
const resourceTypes = new Set([
  "ebook", "canva_template", "ai_prompts", "business_plan", "whitepaper", "contract", "pitch_deck",
  "premium_pack", "template_excel", "notion", "audio", "photo_pack", "preset", "plugin", "mockup",
]);

const copy = {
  course: { path: "/academy", back: "Toutes les formations", overline: "Fortia Academy", title: "Explorer les formations", description: "Choisissez un domaine et retrouvez les formations qui lui sont consacrées." },
  product: { path: "/marketplace", back: "Boutique numérique", overline: "Boutique Fortia", title: "Explorer les produits numériques", description: "Parcourez les ressources de la boutique par catégorie." },
  resource: { path: "/marketplace", back: "Boutique numérique", overline: "Ressources Fortia", title: "Explorer par type de ressource", description: "Retrouvez les e-books, modèles et autres formats disponibles dans la boutique." },
};

export function CategoryHub({ kind }: { kind: Kind }) {
  const { courses, courseCategories, catalogHasMore } = useCatalog();
  const { marketplaceProducts } = useMarketplace();
  const { platformLoaded } = useAppStore();
  const [query, setQuery] = useState("");
  const heading = copy[kind];
  const items = useMemo(() => {
    const products = (marketplaceProducts || []).filter(p => p.isPublished !== false);
    if (kind === "course") {
      const published = (courses || []).filter(c => (c as { isPublished?: boolean }).isPublished !== false);
      const active = (courseCategories || []).filter(c => c.isActive !== false);
      const current = buildCategoryOptions(published, active).filter(c => c.id !== "all");
      // Keep active categories with no content in the first page discoverable, without showing a false count.
      const visible = new Map(current.map(c => [c.id, c]));
      for (const c of active) {
        if (!c.code || !c.label || visible.has(c.code)) continue;
        const option = buildCategoryOptions(published, [c], c.code).find(row => row.id === c.code);
        if (option) visible.set(c.code, option);
      }
      return [...visible.values()].map(c => ({
        id: c.id, label: c.label, count: catalogHasMore ? null : c.count,
        href: "/academy?categorie=" + encodeURIComponent(c.id),
      }));
    }
    if (kind === "resource") {
      return REFERENCE_PRODUCT_CATEGORIES.filter(c => resourceTypes.has(c.code)).map(c => ({
        id: c.code, label: c.label, count: products.filter(p => p.type === c.code).length,
        href: "/marketplace/ressources?type=" + encodeURIComponent(c.code),
      })).filter(c => c.count > 0);
    }
    return buildProductCategories(products).map(c => ({
      id: c.slug, label: c.label, count: c.count, href: "/marketplace?categorie=" + encodeURIComponent(c.slug),
    }));
  }, [catalogHasMore, courseCategories, courses, kind, marketplaceProducts]);

  const term = normalizeText(query.trim());
  const visible = items.filter(item => !term || normalizeText(item.label + " " + item.id).includes(term));

  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <Link href={heading.path} className={styles.back}><ArrowLeft size={16} aria-hidden="true" /> {heading.back}</Link>
        <header className={kind === "product" ? styles.header + " " + styles.productHeader : styles.header}>
          <div>
            <p className={styles.eyebrow}>{heading.overline}</p>
            <h1>{heading.title}</h1>
            <p>{heading.description}</p>
          </div>
          {kind === "product" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.productPhoto} src="/fortia-banners/fortia-boutique-creatrice.webp" alt=""
              width={660} height={430} fetchPriority="high" decoding="async" />
          ) : <FortiaArtwork label={heading.overline} kind={kind === "course" ? "course" : "product"} className={styles.heroArt} />}
        </header>
        <label className={styles.search}>
          <Search aria-hidden="true" size={18} />
          <span className="sr-only">Rechercher une catégorie</span>
          <input value={query} onChange={e => setQuery(e.target.value)} type="search" placeholder="Rechercher une catégorie" />
        </label>
        {!platformLoaded ? <p className={styles.empty} role="status">Chargement des catégories…</p> : (
          visible.length ? (
            <ul className={styles.grid} aria-label="Catégories disponibles">
              {visible.map(item => (
                <li key={item.id}>
                  <Link href={item.href} className={styles.item}>
                    <FortiaArtwork label={item.label} slug={item.id} kind={kind === "resource" ? "product" : "category"} className={styles.art} />
                    <span className={styles.itemText}>
                      <strong>{item.label}</strong>
                      {item.count !== null && <small>{item.count} contenu{item.count !== 1 ? "s" : ""}</small>}
                    </span>
                    <ArrowUpRight className={styles.arrow} aria-hidden="true" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty} role="status">{term ? "Aucune catégorie ne correspond à cette recherche." : "Aucune catégorie n’est disponible pour le moment."}</p>
        )}
      </div>
    </main>
  );
}
