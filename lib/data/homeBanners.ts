import type { BannerAnimation, SiteBanner } from "@/lib/types";

export interface HomeBanner {
  id: string;
  image: string;
  label: string;
  actionLabel?: string;
  href?: string;
  external: boolean;
  animation: BannerAnimation;
  interval: number;
  position: string;
}

export function prepareHomeBanners(banners: SiteBanner[] = []): HomeBanner[] {
  const seenIds = new Set<string>();
  const seenTargets = new Set<string>();
  return banners
    .filter((banner) => banner && banner.isActive !== false && typeof banner.imageUrl === "string" && banner.imageUrl.trim())
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
    .flatMap((banner) => {
      const image = banner.imageUrl.trim();
      const link = typeof banner.buttonLink === "string" ? banner.buttonLink.trim() : "";
      let href: string | undefined;
      let external = false;
      if (link.startsWith("/") && !link.startsWith("//") && !link.includes("\\")) {
        href = link;
      } else if (banner.linkTarget === "external") {
        try {
          const url = new URL(link);
          if (url.protocol === "https:" || url.protocol === "http:") {
            href = link;
            external = true;
          }
        } catch { /* A misconfigured link does not hide a published banner. */ }
      }
      const target = image + "|" + (href || "");
      if (seenIds.has(banner.id) || seenTargets.has(target)) return [];
      seenIds.add(banner.id);
      seenTargets.add(target);
      return [{
        id: banner.id,
        image,
        label: banner.title || "Bannière Fortia Hub",
        actionLabel: banner.buttonLabel,
        href,
        external,
        animation: banner.animation ?? "fade",
        interval: Math.min(60000, Math.max(2000, Number(banner.intervalMs) || 6000)),
        position: banner.imagePosition || "50% 50%",
      }];
    });
}
