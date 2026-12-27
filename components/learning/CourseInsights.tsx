"use client";
import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store/AppStore";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import { formatDisplayUsd } from "@/lib/data/currency";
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
    <section className="bg-[#082142] text-white rounded-2xl p-4 mb-4 space-y-3 text-sm">
      <label className="font-bold">
        Suivi des apprenants
        <select
          className="block w-full mt-2 bg-[#102f56] p-3 rounded-xl"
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
        "Données indisponibles. Vérifiez votre accès formateur."
      ) : data ? (
        <>
          <p className="text-amber-300">
            {data.count} inscriptions · {formatDisplayUsd(data.revenue, money)} de
            commissions · {data.reviews} avis{" "}
            {data.reviews > 0 && "(" + data.rating + "/5)"}
          </p>
          <table className="w-full text-left">
            <thead>
              <tr>
                <th>Prénom</th>
                <th>Progression</th>
                <th>Dernier quiz</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s, i) => (
                <tr key={i} className="border-t border-white/15">
                  <td className="py-2">{s.name}</td>
                  <td>{s.progress} %</td>
                  <td>{s.last ? s.last.score + "/" + s.last.total : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.count > 20 && (
            <div className="flex justify-between">
              <button disabled={!page} onClick={() => change(page - 1)}>
                Précédent
              </button>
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
        "Chargement…"
      ) : null}
    </section>
  );
}
