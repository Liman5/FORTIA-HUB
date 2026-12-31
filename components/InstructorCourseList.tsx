"use client";

import { useState } from "react";
import { ArrowRight, BookOpen, CalendarClock, EyeOff, Pencil, Trash2, Video } from "lucide-react";
import { formatDisplayPrice } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
import type { Course } from "@/lib/types";
import styles from "./InstructorWorkspace.module.css";

type Status = "published" | "unpublished" | "suspended" | "unknown";
const labels: Record<Status, string> = {
  published: "Publiée", unpublished: "Non publiée", suspended: "Suspendue par la modération", unknown: "Statut non transmis",
};
function getStatus(course: Course): Status {
  if (course.moderationStatus === "suspended") return "suspended";
  const published = (course as Course & { isPublished?: boolean }).isPublished;
  return published === true ? "published" : published === false ? "unpublished" : "unknown";
}

function Thumbnail({ source }: {source?: string}) {
  const [failed, setFailed] = useState("");
  return <div className={styles.courseImage}>
    {source && source !== failed ? <img src={source} alt="" loading="lazy" decoding="async" onError={() => setFailed(source)} /> : <Video className={styles.icon} />}
  </div>;
}

type Props = {
  courses: Course[];
  rate: number;
  compact?: boolean;
  onEdit: (course: Course) => void;
  onSuspend: (id: string) => void;
  onDelete: (id: string, title: string) => void;
  onAppeal: (course: Course) => void;
  onCreate: () => void;
  onViewAll?: () => void;
};
export function InstructorCourseList({ courses, rate, compact = false, onEdit, onSuspend, onDelete, onAppeal, onCreate, onViewAll }: Props) {
  const { currency } = useDisplayCurrency();
  const money = { rate, showSecondaryUsd: false, displayCurrency: currency };
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | Status>("all");
  const serial = [...courses].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  const visible = compact ? serial.slice(0, 3) : serial.filter(course =>
    (filter === "all" || getStatus(course) === filter) && (!query.trim() ||
      [course.title, course.categoryLabel].some(value => String(value ?? "").toLocaleLowerCase("fr").includes(query.trim().toLocaleLowerCase("fr"))))
  );
  return <section className={styles.structured} aria-label={compact ? "Formations récentes" : "Mes formations"}>
    <div className={styles.headerRow}>
      <div><h2 className={styles.sectionTitle}>{compact ? "Formations récentes" : "Mes formations"}</h2>
        <p className={styles.muted}>{compact ? "Accédez aux dernières formations de votre espace." : "Retrouvez vos cours et leurs statuts de publication."}</p></div>
      {compact && onViewAll && courses.length > 0 && <button type="button" className={styles.secondary} onClick={onViewAll}>Voir toutes mes formations <ArrowRight className={styles.icon} /></button>}
    </div>
    {!compact && courses.length > 0 && <div className={styles.listControls}>
      <label>Rechercher une formation<input type="search" placeholder="Titre ou catégorie" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label>Statut de publication<select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
        <option value="all">Tous les statuts</option>
        <option value="published">Publiées</option>
        <option value="unpublished">Non publiées</option>
        <option value="suspended">Suspendues</option>
        <option value="unknown">Statut non transmis</option>
      </select></label>
    </div>}
    {courses.length === 0 ? <div className={styles.panel + " " + styles.empty}>
      <span className={styles.statIcon}><BookOpen className={styles.icon} /></span><h3 className={styles.sectionTitle}>Aucune formation dans cet espace</h3>
      <p className={styles.muted}>Préparez le programme et ajoutez vos premières leçons.</p>
      <button type="button" className={styles.primary} onClick={onCreate}>Créer une formation <ArrowRight className={styles.icon} /></button>
    </div> : visible.length === 0 ? <p className={styles.panel + " " + styles.muted} role="status">Aucune formation ne correspond à vos filtres.</p> :
      <div className={styles.courseList}>{visible.map(course => {
        const status = getStatus(course);
        const directOnly=course.pedagogy?.baseAvailable===false;
        const isKnownPrice = course.price != null && Number.isFinite(Number(course.price)) && Number(course.price) >= 0;
        return <article key={course.id} className={styles.courseRow}>
          <Thumbnail source={course.image} />
          <div>
            <div className={styles.rowMeta}><span className={styles.eyebrow}>{course.categoryLabel || "Formation"}</span><span className={styles.badge} data-status={status}>{labels[status]}</span></div>
            <h3>{course.title || "Formation sans titre"}</h3>
            <p className={styles.muted}>{[isKnownPrice ? (directOnly?"Dès ":"")+formatDisplayPrice(Number(course.price), money) : "", directOnly?"En visioconférence":Number.isFinite(course.lessonsCount) ? course.lessonsCount + (course.lessonsCount === 1 ? " leçon" : " leçons") : "", Number.isFinite(course.studentsCount) ? course.studentsCount + (course.studentsCount === 1 ? " inscription" : " inscriptions") : ""].filter(Boolean).join(" · ")}</p>
          </div>
          <div className={styles.courseActions}>
            <button type="button" className={styles.secondary} onClick={() => onEdit(course)}><Pencil className={styles.icon} />Modifier</button>
            {!compact && <a className={styles.secondary} href={"/instructor/protection?courseId="+encodeURIComponent(course.id)}><CalendarClock className={styles.icon}/>Formules et calendrier</a>}
            <button type="button" className={styles.danger} onClick={() => onDelete(course.id, course.title)}><Trash2 className={styles.icon} />Retirer de la vente</button>
          </div>
          {status === "suspended" && <div className={styles.courseNotice}>
            <p>{course.fundsFrozen ? "Fonds gelés. " : ""}{course.moderationReason || "Consultez la décision de modération."}</p>
            {course.appealStatus === "pending" ? <span className={styles.badge}>Demande d’examen en cours</span> : <button type="button" className={styles.secondary} onClick={() => onAppeal(course)}>Demander un examen</button>}
          </div>}
        </article>;
      })}</div>}
  </section>;
}
