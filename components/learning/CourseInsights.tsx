"use client";
import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store/AppStore";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import { formatDisplayUsd } from "@/lib/data/currency";
import styles from "./CourseInsights.module.css";
type Summary = {
  reviews: number;
  rating: number;
  count: number;
  revenue: number;
  students: {
    name: string;
    progress: number;
    last?: { score: number; total: number };
  }[];
};
export function CourseInsights({
  courses,
}: {
  courses: { id: string; title: string }[];
}) {
  const {siteContent} = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const [id, pick] = useState(""),
    [page, go] = useState(0),
    [data, set] = useState<Summary | null>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    fetch(
      "/api/academy/instructor?course=" +
        encodeURIComponent(id) +
        "&page=" +
        page,
      { signal: ctrl.signal, cache: "no-store" },
    )
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((v) => {
        if (!ctrl.signal.aborted) set(v);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [id, page]);
  function change(p: number) {
    fail(false);
    set(null);
    go(p);
  }
  return (
    <section className={styles.panel}>
      <label className={styles.selectLabel}>
        Suivi des apprenants
        <select
          value={id}
          onChange={(e) => {
            pick(e.target.value);
            change(0);
          }}
        >
          <option value="">Choisir une formation</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <p role="alert" className={styles.empty}>Données indisponibles. Vérifiez votre accès formateur.</p>
      ) : data ? (
        <>

          <dl className={styles.summary}>
            <div><dt>Inscriptions</dt><dd>{data.count}</dd></div>
            <div><dt>Commissions enregistrées</dt><dd>{formatDisplayUsd(data.revenue,money)}</dd></div>
            <div><dt>Avis</dt><dd>{data.reviews}{data.reviews>0&&" · "+data.rating+"/5"}</dd></div>
          </dl>
          {data.students.length===0?<p className={styles.empty}>Aucun apprenant sur cette page.</p>:
          <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th scope="col">Prénom</th><th scope="col">Progression</th><th scope="col">Dernier quiz</th></tr></thead>
            <tbody>{data.students.map((s,i)=><tr key={i}>
              <td>{s.name}</td>
              <td><div className={styles.progress}><span>{s.progress} %</span><progress aria-label={"Progression de "+s.name} max={100} value={Math.min(100,Math.max(0,s.progress))}/></div></td>
              <td>{s.last?s.last.score+"/"+s.last.total:"—"}</td>
            </tr>)}</tbody>
          </table></div>}
          {data.count > 20 && (
            <div className={styles.pagination}>
              <button disabled={!page} onClick={() => change(page - 1)}>
                Précédent
              </button>
              <span>Page {page+1}</span>
              <button
                disabled={(page + 1) * 20 >= data.count}
                onClick={() => change(page + 1)}
              >
                Suivant
              </button>
            </div>
          )}
        </>
      ) : id ? (
        <p role="status" className={styles.empty}>Chargement…</p>
      ) : null}
    </section>
  );
}
