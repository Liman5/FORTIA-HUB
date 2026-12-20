"use client";

import { useCallback, useState } from "react";
import { FortiaArtwork } from "./FortiaArtwork";
import styles from "./content-cover.module.css";

export function ContentCover({
  src, label, slug, kind, format, className, priority = false,
}: {
  src?: string | null; label: string; slug?: string | null;
  kind: "course" | "product"; format?: string | null; className?: string; priority?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  const [loadedUrl, setLoadedUrl] = useState("");
  const url = src?.trim() ?? "";
  const usable = /^(?:https?:\/\/|\/(?!\/)|\.\/|data:image\/(?:png|jpe?g|webp|gif|avif);base64,)/i.test(url);
  const attachImage = useCallback((node: HTMLImageElement | null) => {
    // Hydration may attach after a cache hit (or error).
    if (!node?.complete) return;
    if (node.naturalWidth > 0) setLoadedUrl(url);
    else setFailedUrl(url);
  }, [url]);

  return (
    <span className={styles.frame}>
      <FortiaArtwork label={label} slug={slug} kind={kind} format={format} className={[styles.fallback, className].filter(Boolean).join(" ")} />
      {usable && url !== failedUrl && (
        // Published seller covers keep their original host; fallback is decorative.
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={attachImage} src={url} alt="" className={[className, styles.image].filter(Boolean).join(" ")} data-ready={loadedUrl === url}
          loading={priority ? "eager" : "lazy"} decoding="async" onLoad={() => setLoadedUrl(url)} onError={() => setFailedUrl(url)} />
      )}
    </span>
  );
}
