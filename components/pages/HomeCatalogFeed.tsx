"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronDown, LoaderCircle, WifiOff } from "lucide-react";
import { ContentCard } from "@/components/discovery/ContentCard";
import type { ExplorerItem } from "@/lib/data/explorer";
import { appendFeedItems, type HomeFeedPage } from "@/lib/data/homeFeed";
import type { MoneyConfig } from "@/lib/data/currency";
import styles from "./FortiaHome.module.css";

function subscribeNetwork(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function HomeCatalogFeed({ curatedKeys, money }: { curatedKeys: readonly string[]; money: MoneyConfig }) {
  const [items, setItems] = useState<ExplorerItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const online = useSyncExternalStore(subscribeNetwork, () => navigator.onLine, () => true);
  const [inView, setInView] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);

  const load = useCallback(async () => {
    if (!online || active.current || (started && cursor === null)) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError(false);
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    try {
      const query = cursor === null ? "" : "?" + new URLSearchParams({ cursor });
      const response = await fetch("/api/catalog/home-feed" + query, {
        credentials: "omit",
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Home catalogue unavailable");
      const data = await response.json() as HomeFeedPage;
      if (!Array.isArray(data.items) || (data.nextCursor !== null && typeof data.nextCursor !== "string") || (cursor !== null && data.nextCursor === cursor)) {
        throw new Error("Invalid home catalogue page");
      }
      if (controller.signal.aborted) return;
      setItems((old) => appendFeedItems(old, data.items));
      setCursor(data.nextCursor);
      setStarted(true);
    } catch {
      if (!controller.signal.aborted || timedOut) setError(true);
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setLoading(false);
      }
    }
  }, [cursor, online, started]);

  useEffect(() => {
    const element = sentinel.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: "220px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || loading || error || !online || (started && cursor === null)) return;
    const frame = window.requestAnimationFrame(() => {
      // Wait for layout after a batch; avoid preloading every page on a slow device.
      const bounds = sentinel.current?.getBoundingClientRect();
      if (bounds && bounds.top <= window.innerHeight + 220 && bounds.bottom >= -220) void load();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inView, loading, error, online, started, cursor, load]);

  const visible = useMemo(() => {
    const curated = new Set(curatedKeys);
    return items.filter((item) => !curated.has(item.key));
  }, [items, curatedKeys]);
  const hasMore = !started || cursor !== null;

  return (
    <section className={styles.catalogFeed} aria-labelledby="home-catalog-title">
      <div className={styles.sectionHeader}>
        <div><h2 id="home-catalog-title">Explorer le catalogue</h2><p>Découvrez encore plus de formations et de produits numériques.</p></div>
      </div>
      {visible.length > 0 && <div className={styles.catalogGrid}>
        {visible.map((item) => <ContentCard key={item.key} item={item} money={money} variant="compact" />)}
      </div>}
      <div className={styles.catalogControls} ref={sentinel}>
        {!online ? <div className={styles.catalogStatus} role="status">
          <WifiOff size={18} aria-hidden="true" />
          <span>Vous êtes hors connexion. <Link href="/library">Ouvrir ma bibliothèque</Link></span>
        </div> : loading ? <p className={styles.catalogStatus} role="status"><LoaderCircle className={styles.catalogSpinner} size={18} aria-hidden="true" /> Chargement du catalogue…</p>
          : error ? <><p className={styles.catalogStatus} role="status">Impossible de charger le catalogue pour le moment.</p><button type="button" className={styles.catalogMore} onClick={() => void load()}>Réessayer</button></>
          : hasMore ? <button type="button" className={styles.catalogMore} onClick={() => void load()}>Afficher plus <ChevronDown size={18} aria-hidden="true" /></button>
          : <p className={styles.catalogStatus} role="status">{visible.length ? "Vous avez parcouru le catalogue." : curatedKeys.length ? "Tous les contenus disponibles sont déjà affichés." : "Aucun contenu publié pour le moment."}</p>}
      </div>
    </section>
  );
}
