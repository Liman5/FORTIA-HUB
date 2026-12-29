"use client";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { ContentCover } from "@/components/discovery/ContentCover";
import { FortiaArtwork } from "@/components/discovery/FortiaArtwork";
import { REFERENCE_PRODUCT_CATEGORIES } from "@/components/CategorySelect";
import { publicCatalogueName } from "@/lib/data/explorer";
import styles from "./catalogue.module.css";
import { trackProductEvent } from "@/lib/services/track";
import { CartItem, VendorStore, MarketplaceProduct } from "@/lib/types";
import {
  Download,
  FileText,
  Search,
  ShoppingCart,
  Store,
  Star,
  X,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { IbxLightbox } from "@/components/ui/IbxLightbox";
import { FavoriteButton } from "@/components/ui/FavoriteButton";
import { buildProductCategories, matchesProductCategory } from "@/lib/data/productCategories";
import { formatDisplayPrice, formatPricePair } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import { useAppStore } from "@/lib/store/AppStore";

interface DigitalShopProps {
  products: MarketplaceProduct[];
  stores?: VendorStore[];
  onAddToCart: (item: CartItem) => void;
  onInstantBuy: (item: CartItem) => void;
  searchQuery: string;
  isAdmin?: boolean;
  onDeleteProduct?: (id: string) => void;
  onEditProduct?: (product: MarketplaceProduct) => void;
  onOpenStore?: (store: VendorStore) => void;
  onClearSearch?: () => void;
  onSearchChange?: (query: string) => void;
  initialFilter?: string | null;
  initialCategory?: string | null;
  onFilterChange?: (filterId: string) => void;
  onCategoryChange?: (slug: string) => void;
  onResetFilters?: () => void;
}

/** Les visuels valides des vendeurs restent prioritaires sur les illustrations. */
function productGallery(product: MarketplaceProduct): string[] {
  return Array.from(new Set([product.image, product.bannerImage, ...(Array.isArray(product.images) ? product.images : [])]
    .filter((url): url is string => typeof url === "string" && Boolean(url.trim()))
    .map((url) => url.trim())));
}

function formatLabel(code: string): string {
  return REFERENCE_PRODUCT_CATEGORIES.find((kind) => kind.code === code)?.label || code.replace(/[_-]/g, " ");
}

/** Boutique des produits numériques, avec filtres conservés dans l’URL. */
export const DigitalShop: React.FC<DigitalShopProps> = ({
  products,
  stores = [],
  onAddToCart,
  onInstantBuy,
  searchQuery,
  isAdmin,
  onOpenStore,
  onClearSearch,
  onSearchChange,
  initialFilter,
  onFilterChange,
  initialCategory,
  onCategoryChange,
  onResetFilters,
}) => {
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);

  const [visibleCount, setVisibleCount] = useState(12);
  const [selectedFilter, setSelectedFilter] = useState<string>(initialFilter || "all");
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || "");
  /** Rail horizontal des boutiques : référence + défilement par flèches. */
  const storesRef = React.useRef<HTMLDivElement>(null);
  /** Galerie plein écran : plusieurs images si le produit en possède. */
  const [zoom, setZoom] = useState<{ images: string[]; index: number } | null>(null);

  /* Synchronise le format avec l'URL (liens directs ?type=…) */
  useEffect(() => {
    setSelectedFilter(initialFilter || "all");
  }, [initialFilter]);

  /* Synchronise la catégorie (domaine) avec l'URL (?categorie=…) */
  useEffect(() => {
    setSelectedCategory(initialCategory || "");
  }, [initialCategory]);

  useEffect(() => {
    setVisibleCount(12);
  }, [selectedCategory, selectedFilter, searchQuery]);

  /** Domaines réellement utilisés par les produits publiés. */
  const categories = useMemo(() => buildProductCategories(products || []), [products]);

  const filteredProducts = useMemo(() => {
    const q = (searchQuery || "").trim().toLowerCase();
    return (products || []).filter((prod) => {
      if (!prod.isPublished && !isAdmin) return false;
      const matchesFormat = selectedFilter === "all" || prod.type === selectedFilter;
      const matchesCategory = !selectedCategory || matchesProductCategory(prod, selectedCategory);
      const matchesSearch =
        !q ||
        (prod.title && prod.title.toLowerCase().includes(q)) ||
        (prod.description && prod.description.toLowerCase().includes(q)) ||
        (prod.typeLabel && prod.typeLabel.toLowerCase().includes(q)) ||
        (prod.storeName && prod.storeName.toLowerCase().includes(q));
      return matchesFormat && matchesCategory && matchesSearch;
    });
  }, [products, isAdmin, selectedFilter, selectedCategory, searchQuery]);

  /** Produits affichés : les plus récents d'abord. */
  const visibleProducts = useMemo(
    () =>
      [...filteredProducts].sort(
        (a, b) =>
          new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
      ),
    [filteredProducts]
  );

  const formats = useMemo(() => Array.from(new Set((products || [])
    .filter((product) => product.isPublished || isAdmin)
    .map((product) => product.type)
    .filter(Boolean)))
    .sort((a, b) => formatLabel(a).localeCompare(formatLabel(b), "fr")), [products, isAdmin]);

  const hasActiveFilters = selectedFilter !== "all" || !!searchQuery || !!selectedCategory;

  /** Libellé lisible de la catégorie active (donnée réelle). */
  const activeCategoryLabel = useMemo(() => {
    if (!selectedCategory) return "";
    const match = categories.find((item) => item.slug === selectedCategory);
    return match?.label || selectedCategory.replace(/-/g, " ");
  }, [categories, selectedCategory]);

  const handleReset = () => {
    setSelectedFilter("all");
    setSelectedCategory("");
    onClearSearch?.();
    if (onResetFilters) onResetFilters();
    else {
      onFilterChange?.("");
      onCategoryChange?.("");
    }
  };

  /** Défilement horizontal des boutiques (flèches). */
  const scrollStores = (direction: 1 | -1) => {
    const el = storesRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(180, el.clientWidth * 0.7),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  const handleCategorySelect = (slug: string) => {
    setSelectedCategory(slug);
    onCategoryChange?.(slug);
  };

  /** Ouvre l'aperçu plein écran (galerie si le produit a 2 images). */
  const openZoom = (prod: MarketplaceProduct, startIndex = 0) => {
    const images = productGallery(prod);
    if (images.length === 0) return;
    setZoom({ images, index: Math.min(startIndex, images.length - 1) });
  };


  return (
    <section className={`${styles.catalog} relative pb-14 pt-6`} id="shop-section">
      <div className="ibx-container space-y-4">
        <header className={styles.heading}>
          <div>
            <span className={styles.eyebrow}>Fortia Hub / Marketplace</span>
            <h2>Produits numériques</h2>
            <p>Explorez les ressources par domaine ou format, puis retrouvez vos achats dans la bibliothèque.</p>
          </div>
          <span className={styles.resultCount} aria-live="polite">
            {visibleProducts.length} produit{visibleProducts.length > 1 ? "s" : ""}
          </span>
        </header>
        <div className={styles.filters}>
          {onSearchChange && (
            <label className="relative">
              <span className="sr-only">Rechercher un produit numérique</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                className="ibx-input w-full !pl-9"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Rechercher un produit…"
              />
            </label>
          )}
          {(formats.length > 0 || selectedFilter !== "all") && (
            <label>
              Format
              <select
                className="ibx-select"
                value={selectedFilter}
                onChange={(event) => {
                  const value = event.target.value;
                  setSelectedFilter(value);
                  onFilterChange?.(value === "all" ? "" : value);
                }}
              >
                <option value="all">Tous les formats</option>
                {selectedFilter !== "all" && !formats.some((format) => format === selectedFilter) && (
                  <option value={selectedFilter}>{formatLabel(selectedFilter)}</option>
                )}
                {formats.map((format) => <option key={format} value={format}>{formatLabel(format)}</option>)}
              </select>
            </label>
          )}
        </div>
        {categories.length > 0 && (
          <div className={styles.categories} role="group" aria-label="Catégories des produits numériques">
            <button className={styles.tile} type="button" aria-pressed={!selectedCategory} onClick={() => handleCategorySelect("")}>
              <FortiaArtwork label="Tout le catalogue" kind="product" className={styles.tileArtwork} mobileArtwork="category" />
              <span>Tout le catalogue</span>
            </button>
            {categories.map((item) => (
              <button className={styles.tile} type="button" key={item.slug} aria-pressed={selectedCategory === item.slug} onClick={() => handleCategorySelect(item.slug)}>
                <FortiaArtwork label={item.label} slug={item.slug} className={styles.tileArtwork} mobileArtwork="category" />
                <span>{item.label}<small className={styles.tileCount}>{item.count} produit{item.count > 1 ? "s" : ""}</small></span>
              </button>
            ))}
          </div>
        )}
        {/* ================= BOUTIQUES (carrousel horizontal) ================= */}
        {stores.length > 0 && (
          <section aria-label="Boutiques de la marketplace" className="ibx-card p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <p className="ibx-label">Boutiques</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => scrollStores(-1)}
                  className="ibx-btn ibx-btn-ghost !px-1.5 !py-1"
                  aria-label="Boutiques précédentes"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollStores(1)}
                  className="ibx-btn ibx-btn-ghost !px-1.5 !py-1"
                  aria-label="Boutiques suivantes"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div
              ref={storesRef}
              role="group"
              aria-label="Défilement horizontal des boutiques"
              className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {stores.map((store) => (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => onOpenStore?.(store)}
                  className="ibx-card-flat ibx-interactive flex w-[152px] shrink-0 snap-start items-center gap-2 p-1.5 text-left"
                  title={store.name}
                  aria-label={`Ouvrir la boutique ${store.name}`}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[var(--ibx-radius-sm)]"
                    style={{
                      backgroundColor: "var(--ibx-surface-muted)",
                      color: "var(--ibx-accent-strong)",
                    }}
                    aria-hidden="true"
                  >
                    {store.logo ? (
                      <img src={store.logo} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Store className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="ibx-tiny block truncate !text-[9.5px] font-bold">{store.name}</span>
                    <span className="ibx-tiny block truncate !text-[9px]">
                      {Number(store.salesCount) || 0} vente
                      {(Number(store.salesCount) || 0) > 1 ? "s" : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* ================= COMPTEUR DE RESULTATS ================= */}
        {hasActiveFilters && <div className="flex flex-wrap items-center gap-2">
          {selectedCategory && (
            <button
              type="button"
              className="ibx-chip"
              data-active="true"
              onClick={() => handleCategorySelect("")}
              aria-label={`Retirer le filtre de catégorie ${activeCategoryLabel}`}
            >
              Catégorie : {activeCategoryLabel}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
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
          {selectedFilter !== "all" && (
            <button
              type="button"
              className="ibx-chip"
              data-active="true"
              onClick={() => {
                setSelectedFilter("all");
                onFilterChange?.("");
              }}
              aria-label="Retirer le filtre de format"
            >
              Format : {formatLabel(selectedFilter)}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {hasActiveFilters && (
            <button type="button" onClick={handleReset} className="ibx-btn ibx-btn-ghost !px-2 !py-1">
              <X className="h-3 w-3" aria-hidden="true" />
              Réinitialiser
            </button>
          )}
        </div>}


        {/* ================= GRILLE DE PRODUITS ================= */}
        {visibleProducts.length === 0 ? (
          <div className="ibx-empty">
            <p className="ibx-h3">Aucun produit ne correspond à votre recherche</p>
            <p className="ibx-small mt-1">
              Essayez de réinitialiser les filtres ou de modifier les mots-clés.
            </p>
            <button type="button" onClick={handleReset} className="ibx-btn ibx-btn-primary mt-3">
              Réinitialiser les filtres
            </button>
          </div>
        ) : (
          <>
            <div className={styles.cards}>
              {visibleProducts.slice(0, visibleCount).map((prod) => {
                const store = stores.find((item) => item.id === prod.storeId);
                const createdBy = publicCatalogueName([store?.name, prod.storeName], "Boutique Fortia Hub");
                const rawPrice = Number(prod.price);
                const hasPrice = prod.price != null && Number.isFinite(rawPrice) && rawPrice >= 0;
                const pricePair = hasPrice ? formatPricePair(rawPrice, money) : null;
                const isFree = hasPrice && rawPrice === 0;
                const rating = Number(prod.rating);
                const reviews = Number(prod.reviewsCount) || 0;
                const originalPrice = Number(prod.originalPrice);
                const isSale = hasPrice && rawPrice > 0 && Number.isFinite(originalPrice) && originalPrice > rawPrice;
                const percentOff = isSale ? Math.max(Math.floor((1 - rawPrice / originalPrice) * 100), 0) : 0;
                const image = prod.image || prod.bannerImage;
                const productPath = `/product/${encodeURIComponent(String(prod.slug || prod.id))}`;
                const fileFormat = prod.fileFormat?.trim();
                const gallery = productGallery(prod);
                const cartItem: CartItem = {
                  id: prod.id,
                  type: "product",
                  title: prod.title,
                  price: prod.price,
                  image: prod.image,
                  categoryLabel: prod.typeLabel,
                };
                const trackOpen = () => trackProductEvent("click", prod.id, prod.storeId);
                return (
                  <article key={prod.id} className={styles.card} data-kind="product">
                    <div className={styles.media}>
                      <ContentCover src={image} label={prod.typeLabel || prod.title} slug={prod.type} kind="product" format={fileFormat || prod.type} className={styles.mediaCover} />
                      <Link href={productPath} onClick={trackOpen} aria-label={`Ouvrir ${prod.title}`} className={styles.coverButton} />
                      <span className={styles.badge}>Produit numérique</span>
                      {isSale && percentOff > 0 ? <span className={styles.editorialBadge}>−{percentOff} %</span> :
                        prod.isPopular && !isAdmin ? <span className={styles.editorialBadge}>Populaire</span> : null}
                      <div className={styles.mediaActions}>
                        {gallery.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openZoom(prod)}
                            className={styles.iconButton}
                            aria-label={`Agrandir l’image de ${prod.title}`}
                            title="Agrandir l’image"
                          >
                            <ZoomIn size={14} aria-hidden="true" />
                          </button>
                        )}
                        <FavoriteButton resourceType="product" resourceId={prod.id} className={styles.fav} />
                      </div>
                    </div>
                    <div className={styles.body}>
                      {prod.typeLabel && <span className={styles.category}>{prod.typeLabel}</span>}
                      <h3 className={styles.title}><Link href={productPath} onClick={trackOpen}>{prod.title}</Link></h3>
                      <div className={styles.creator}>
                        <Store size={13} aria-hidden="true" />
                        {store && onOpenStore ? (
                          <button type="button" title={createdBy} onClick={() => onOpenStore(store)}>{createdBy}</button>
                        ) : <span title={createdBy}>{createdBy}</span>}
                      </div>
                      <div className={styles.meta}>
                        {fileFormat && <span><FileText size={11} aria-hidden="true" />{fileFormat}</span>}
                        {prod.fileSize && <span>{prod.fileSize}</span>}
                      </div>
                      <div className={styles.reviews}>
                        {reviews > 0 && Number.isFinite(rating) && rating > 0 ? (
                          <span className={styles.score}><Star size={12} aria-hidden="true" /><strong>{rating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</strong> ({reviews})</span>
                        ) : <span>Sans avis</span>}
                      </div>
                      <div className={styles.footer}>
                        <p className={styles.price}>
                          {pricePair ? pricePair.primary : "Prix sur la fiche"}
                          {isSale && <del>{formatDisplayPrice(originalPrice, money)}</del>}
                          {pricePair?.secondary && <small>{pricePair.secondary}</small>}
                        </p>
                        <div className={styles.actions}>
                          {isFree || !hasPrice ? (
                            <Link href={productPath} className={styles.primary} onClick={trackOpen}>
                              <Download size={13} aria-hidden="true" /> Ouvrir
                            </Link>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onAddToCart(cartItem)}
                                className={styles.iconButton}
                                title="Ajouter au panier"
                                aria-label={`Ajouter ${prod.title} au panier`}
                              >
                                <ShoppingCart size={14} aria-hidden="true" />
                              </button>
                              <button type="button" onClick={() => onInstantBuy(cartItem)} className={styles.primary} aria-label={`Acheter ${prod.title}`}>
                                Acheter
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {visibleCount < visibleProducts.length && (
              <div className="flex justify-center pt-2">
                <button type="button" onClick={() => setVisibleCount((count) => count + 12)} className="ibx-btn ibx-btn-outline">
                  Voir plus de produits ({visibleProducts.length - visibleCount} restant{visibleProducts.length - visibleCount > 1 ? "s" : ""})
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Galerie plein écran (composant unique réutilisé) */}
      <IbxLightbox
        images={(zoom?.images || []).map((src) => ({ src, alt: "Aperçu du produit" }))}
        index={zoom?.index ?? 0}
        open={!!zoom}
        onClose={() => setZoom(null)}
        onIndexChange={(next) => setZoom((current) => (current ? { ...current, index: next } : current))}
        label="Aperçu du produit"
      />
    </section>
  );
};

