"use client";

import Link from "next/link";
import { ArrowUpRight, BookOpen, FileDown, Play, Star } from "lucide-react";
import type { ExplorerItem } from "@/lib/data/explorer";
import { formatPricePair, type MoneyConfig } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import { FavoriteButton } from "@/components/ui/FavoriteButton";
import { ContentCover } from "./ContentCover";
import styles from "./content-card.module.css";

type CardProps = {
  item: ExplorerItem;
  money: MoneyConfig;
  variant?: "standard" | "compact" | "horizontal";
};

export function ContentCard(props: CardProps) {
  return props.item.kind === "course" ? <DiscoveryCourseCard {...props} /> : <DiscoveryProductCard {...props} />;
}

function DiscoveryCourseCard(props: CardProps) {
  return <CardLayout {...props} mark="Formation" icon={BookOpen} />;
}

function DiscoveryProductCard(props: CardProps) {
  return <CardLayout {...props} mark="Produit numérique" icon={FileDown} />;
}

function CardLayout({ item, money, variant = "standard", mark, icon: Icon }: CardProps & {
  mark: string; icon: typeof BookOpen;
}) {
  const { currency } = useDisplayCurrency();
  const displayMoney = { ...money, displayCurrency: currency };
  const course = item.kind === "course";
  const price = formatPricePair(item.price, displayMoney);
  const promotion = !item.isFree && item.originalPrice && item.originalPrice > item.price
    ? formatPricePair(item.originalPrice, displayMoney)
    : null;
  const hasRating = item.reviewsCount > 0 && item.rating > 0 && item.rating <= 5;
  const rating = hasRating ? new Intl.NumberFormat("fr", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(item.rating) : null;

  return (
    <article className={styles.card} data-kind={item.kind} data-variant={variant} data-fortia-content-card="">
      <div className={styles.cover}>
        <Link href={item.href} prefetch={false} className={styles.coverLink} tabIndex={-1} aria-hidden="true">
          <ContentCover
            src={item.image}
            label={item.categoryLabel}
            slug={course ? item.categorySlug : item.artworkCode}
            kind={item.kind}
            format={item.fileFormat}
            className={styles.coverImage}
          />
          {course ? <span className={styles.play}><Play aria-hidden="true" size={15} fill="currentColor" /></span> : null}
        </Link>
        <span className={styles.type}><Icon size={12} aria-hidden="true" /> {mark}</span>
        <FavoriteButton resourceType={item.kind} resourceId={item.id} variant="overlay" className={styles.favorite} />
      </div>

      <div className={styles.body}>
        <Link href={item.categoryHref} prefetch={false} className={styles.category} title={item.categoryLabel}>{item.categoryLabel}</Link>
        <h3 className={styles.title}><Link href={item.href} prefetch={false}>{item.title}</Link></h3>
        {item.author && <p className={styles.author} title={item.author}>{item.author}</p>}
        {variant !== "compact" && item.description ? <p className={styles.description}>{item.description}</p> : null}
        <div className={styles.meta}>
          {rating && (
            <span className={styles.rating} aria-label={rating + " sur 5, " + item.reviewsCount + " avis"}>
              <Star size={12} aria-hidden="true" fill="currentColor" />
              <b>{rating}</b><span>({item.reviewsCount})</span>
            </span>
          )}
          {item.meta && <span className={styles.metadata} title={item.meta}>{item.meta}</span>}
        </div>
        <div className={styles.footer}>
          <div className={styles.prices}>
            {promotion && <del>{promotion.primary}</del>}
            <strong className={styles.price} data-free={item.isFree || undefined}>
              {item.isFree ? "Gratuit" : item.priceAvailable === false ? "Prix non indiqué" : price.primary}
            </strong>
            {!item.isFree && item.priceAvailable !== false && price.secondary && <span className={styles.secondary}>{price.secondary}</span>}
          </div>
          <Link href={item.href} prefetch={false} className={styles.cta} aria-label={"Voir " + item.title}>
            <span>Voir</span><ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}
