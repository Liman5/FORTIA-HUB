"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, CalendarDays, Clock3, Search, X } from "lucide-react";
import type { BlogPost } from "../types";
import styles from "./explore/Explore.module.css";

function searchable(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function Cover({ post }: { post: BlogPost }) {
  const [failed, setFailed] = useState(false);
  const accent = /^#[0-9a-f]{6}$/i.test(post.accentColor || "") ? post.accentColor! : "#e6b959";
  return (
    <div className={styles.cover} aria-hidden="true" style={{ background: post.coverStyle === "color" ? accent + "20" : "linear-gradient(140deg," + accent + "38," + accent + "08)" }}>
      <BookOpen size={42} style={{ color: accent }} />
      {post.image && !failed && (!post.coverStyle || post.coverStyle === "image") && (
        <img loading="lazy" src={post.image} alt="" onError={() => setFailed(true)} />
      )}
    </div>
  );
}

function Meta({ post }: { post: BlogPost }) {
  const author = post.author?.name || (post as BlogPost & { authorName?: string }).authorName || "Équipe Fortia";
  return <p className={styles.meta}>
    <span>{author}</span>
    {post.date && <span><CalendarDays size={15} aria-hidden="true" />{post.date}</span>}
    {post.readTime && <span><Clock3 size={15} aria-hidden="true" />{post.readTime}</span>}
  </p>;
}

function Reader({ post, onClose }: { post: BlogPost; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => { if (el?.open) el.close(); };
  }, []);
  const body = post.content?.trim();
  return <dialog ref={dialog} className={styles.detail} aria-labelledby="fortia-article-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <article className={styles.detailInner}>
      <header className={styles.detailTop}>
        <span className={styles.eyebrow}>Le journal Fortia</span>
        <button className={styles.iconButton} type="button" onClick={onClose} aria-label="Fermer l’article"><X size={21} /></button>
      </header>
      <Cover key={post.id} post={post} />
      <div className={styles.readerBody}>
        {post.category && <span className={styles.tag}>{post.category}</span>}
        <h2 id="fortia-article-title">{post.title}</h2>
        <Meta post={post} />
        {post.excerpt && <p className={styles.lede}>{post.excerpt}</p>}
        {body ? body.split(/\n{2,}/).map((p, i) => <p key={i} className={styles.paragraph}>{p}</p>) : <p>Le contenu complet n’est pas encore disponible.</p>}
        {!!post.tags?.length && <div className={styles.chips}>{post.tags.map((tag) => <span className={styles.tag} key={tag}>#{tag}</span>)}</div>}
      </div>
    </article>
  </dialog>;
}

export function BlogSystem({ posts, loading = false }: { posts: BlogPost[]; loading?: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [reading, setReading] = useState<BlogPost | null>(null);
  const published = posts.filter((post) => (post as BlogPost & { isPublished?: boolean }).isPublished !== false);
  const categories = Array.from(new Set(published.map((post) => post.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, "fr"));
  const q = searchable(query.trim());
  const filtered = published.filter((post) => (!category || post.category === category) &&
    (!q || searchable([post.title, post.excerpt, post.category, ...(post.tags || [])].filter(Boolean).join(" ")).includes(q)));
  const showFeature = !q && !category;
  const visible = showFeature && filtered.length ? filtered.slice(1) : filtered;
  const feature = showFeature ? filtered[0] : undefined;
  function card(post: BlogPost, featured: boolean) {
    return <article key={post.id} className={featured ? styles.feature : styles.card}>
      <Cover key={post.id} post={post} />
      <div className={styles.cardBody}>
        <div className={styles.chips}>{featured && <span className={styles.tagGold}>À la une</span>}{post.category && <span className={styles.tag}>{post.category}</span>}</div>
        <h2>{post.title}</h2>
        <p className={styles.clamp}>{post.excerpt}</p>
        <Meta post={post} />
        <button type="button" className={styles.action} onClick={() => setReading(post)} aria-label={"Lire : " + post.title}>Lire l’article <ArrowRight size={17} /></button>
      </div>
    </article>;
  }
  return <section className={styles.page} aria-labelledby="fortia-blog-title">
    <header className={styles.hero}>
      <div>
        <span className={styles.eyebrow}>Le journal Fortia</span>
        <h1 id="fortia-blog-title">Le blog Fortia Hub</h1>
        <p>Des guides pour apprendre, entreprendre et mieux utiliser les outils numériques.</p>
      </div>
      <BookOpen className={styles.heroIcon} aria-hidden="true" />
    </header>
    <div className={styles.toolbar}>
      <label className={styles.search}><Search size={21} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un article ou un sujet" aria-label="Rechercher un article" /></label>
      {!!categories.length && <div className={styles.chips} aria-label="Catégories">
        {["", ...categories].map((cat) => <button className={styles.filter} type="button" key={cat} aria-pressed={category === cat} onClick={() => setCategory(cat)}>{cat || "Tous les articles"}</button>)}
      </div>}
    </div>
    {loading ? <p className={styles.empty} role="status">Chargement des articles…</p> :
      !filtered.length ? <div className={styles.empty}><BookOpen size={26} aria-hidden="true" /><h2>{q || category ? "Aucun article ne correspond" : "Les articles seront publiés ici"}</h2>
        {(q || category) && <button type="button" className={styles.secondary} onClick={() => { setQuery(""); setCategory(""); }}>Effacer les filtres</button>}</div> :
        <>
          {feature && card(feature, true)}
          {!!visible.length && <div className={styles.grid}>{visible.map((post) => card(post, false))}</div>}
        </>}
    {reading && <Reader post={reading} onClose={() => setReading(null)} />}
  </section>;
}
