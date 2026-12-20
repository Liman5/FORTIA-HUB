import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, ShieldCheck, ShoppingBag, Store } from "lucide-react";
import { ContentCard } from "@/components/discovery/ContentCard";
import { StoreBrand, StoreShare } from "@/components/storefront/StoreIdentity";
import type { ExplorerItem } from "@/lib/data/explorer";
import type { MoneyConfig } from "@/lib/data/currency";
import { storefrontListingHref } from "@/lib/data/storefront";
import styles from "./VendorStore.module.css";

type Props = {
  path: string;
  identity: { name: string; description: string; logo: string; banner: string; isOpen: boolean; isVerified: boolean; categories: string[] };
  catalogue: { products: ExplorerItem[]; categories: string[]; total: number; resultCount: number; query: string; category: string; page: number; pageCount: number };
  money: MoneyConfig;
};

export function VendorStorePage({ path, identity: shop, catalogue, money }: Props) {
  const { query, category, page, pageCount, total, resultCount, products, categories } = catalogue;
  const hasSearch = Boolean(query || category);
  const productCount = (n: number) => n + (n === 1 ? " produit" : " produits");
  const pageLink = (target: number) => storefrontListingHref(path, query, category, target) + "#catalogue";

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <nav className={styles.breadcrumb} aria-label="Fil d’Ariane">
          <Link href="/marketplace"><ArrowLeft size={17} aria-hidden="true" /> Retour à la marketplace</Link>
          <StoreShare name={shop.name} path={path} className={styles.share} />
        </nav>

        <section className={styles.hero} aria-labelledby="store-title">
          <div className={styles.banner}>
            <StoreBrand src={shop.banner} className={styles.bannerImage} />
            <div className={styles.bannerTexture} aria-hidden="true" />
            <span className={styles.bannerLabel}>FORTIA / BOUTIQUES</span>
          </div>
          <div className={styles.identity}>
            <div className={styles.logo} aria-hidden="true">
              <Store size={32} strokeWidth={1.6} />
              <StoreBrand src={shop.logo} className={styles.logoImage} />
            </div>
            <div className={styles.identityContent}>
              <p className={styles.eyebrow}>Boutique numérique</p>
              <h1 id="store-title">{shop.name}</h1>
              {shop.description.trim() && <p className={styles.description}>{shop.description}</p>}
              {!!shop.categories.length && <ul className={styles.categories} aria-label="Domaines de la boutique">
                {Array.from(new Set(shop.categories)).map((label) => <li key={label}>{label}</li>)}
              </ul>}
            </div>
            <div className={styles.badges}>
              {shop.isVerified && <span className={styles.verified}><ShieldCheck size={15} aria-hidden="true" /> Boutique vérifiée</span>}
              <span className={shop.isOpen ? styles.open : styles.paused}><i aria-hidden="true" />{shop.isOpen ? "Ouverte" : "Ventes en pause"}</span>
            </div>
            {!shop.isOpen && <p className={styles.pauseNote}>Le catalogue reste disponible. Cette boutique ne prend pas de nouvelles commandes pour le moment.</p>}
          </div>
        </section>

        <section className={styles.catalogue} id="catalogue" aria-labelledby="catalogue-title">
          <div className={styles.catalogueHeading}>
            <div>
              <p className={styles.eyebrow}>La sélection de la boutique</p>
              <h2 id="catalogue-title">Catalogue</h2>
            </div>
            <span>{hasSearch ? productCount(resultCount) + " sur " + total : productCount(total)}</span>
          </div>
          {total > 0 && (
            <form className={styles.filters} action={path + "#catalogue"} role="search" aria-label="Rechercher dans la boutique">
              <label className={styles.search}><Search size={18} aria-hidden="true" />
                <span className={styles.srOnly}>Rechercher dans le catalogue</span>
                <input type="search" name="q" maxLength={100} defaultValue={query} placeholder="Rechercher un produit" />
              </label>
              {!!categories.length && <label className={styles.select}>
                <span className={styles.srOnly}>Catégorie du produit</span>
                <select name="categorie" defaultValue={category}>
                  <option value="">Toutes les catégories</option>
                  {!!category && !categories.includes(category) && <option value={category}>{category}</option>}
                  {categories.map((value) => <option value={value} key={value}>{value}</option>)}
                </select>
              </label>}
              <button type="submit">Rechercher</button>
              {hasSearch && <Link href={path + "#catalogue"}>Réinitialiser</Link>}
            </form>
          )}
          {products.length ? (
            <div className={styles.grid}>
              {products.map((item) => <ContentCard key={item.key} item={item} money={money} variant="compact" />)}
            </div>
          ) : (
            <div className={styles.empty}>
              <ShoppingBag size={25} aria-hidden="true" />
              <h3>{total === 0 ? "Pas encore de produits" : "Aucun produit ne correspond"}</h3>
              <p>{total === 0 ? "Les produits publiés par cette boutique apparaîtront ici." : "Essayez une autre recherche ou choisissez une autre catégorie."}</p>
              <Link href={total === 0 ? "/marketplace" : path + "#catalogue"}>{total === 0 ? "Explorer la marketplace" : "Voir tout le catalogue"}</Link>
            </div>
          )}
          {pageCount > 1 && <nav aria-label="Pages du catalogue" className={styles.pagination}>
            {page > 1 ? <Link href={pageLink(page - 1)}><ChevronLeft size={18} aria-hidden="true" /> Précédente</Link> : <span />}
            <span aria-current="page">{page} / {pageCount}</span>
            {page < pageCount ? <Link href={pageLink(page + 1)}>Suivante <ChevronRight size={18} aria-hidden="true" /></Link> : <span />}
          </nav>}
        </section>
      </div>
    </div>
  );
}
