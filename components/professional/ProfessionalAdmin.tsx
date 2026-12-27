"use client";
import { useState } from "react";
import { Financial, Storage } from "./Professional";
import type { ProData } from "@/lib/data/professional";
import s from "./Professional.module.css";
function adminHeaders(){const token=typeof window==="undefined"?"":localStorage.getItem("fortia_admin_token")||"";return {"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})}}

export function ProfessionalAdmin() {
  const [list, setList] = useState<{ id: string; name: string }[]>([]),
    [data, setData] = useState<ProData>(),
    [id, setId] = useState(""),
    [q, search] = useState(""),
    [note, report] = useState(""),
    [busy, wait] = useState(false);
  async function load(key: string) {
    wait(true);
    setData(undefined);
    report("");
    setId(key);
    try {
      const r = await fetch(
        "/api/professional?professional=" +
          encodeURIComponent(key || "list") +
          "&q=" +
          encodeURIComponent(q),
        { cache: "no-store", credentials:"include",headers:adminHeaders() },
      );
      if (!r.ok) throw Error();
      const v = await r.json();
      if (key) setData(v);
      else {
        setList(v.professionals);
        if (!v.professionals.length) report("Aucun résultat.");
      }
    } catch {
      report("Données indisponibles. Accès réservé à la direction.");
    } finally {
      wait(false);
    }
  }
  async function update(action: string, key: string, store?: string) {
    const reason = prompt(
      "Motif de l’opération (4 à 500 caractères, conservé au journal)",
    );
    if (!reason) return;
    wait(true);
    try {
      const r = await fetch("/api/professional", {
        method: "POST",
        headers: adminHeaders(),
        credentials:"include",
        body: JSON.stringify({ action, id: key, store, reason }),
      });
      if (!r.ok) throw Error();
      await load(id);
    } catch {
      report(
        "Opération non confirmée. Vérifiez les droits, le motif et le statut de la transaction.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className={s.scope}
      onToggle={(e) => {
        if (e.currentTarget.open && !list.length && !busy) void load("");
      }}
    >
      <summary>Gestion des professionnels · Activités et portefeuille</summary>
      <fieldset className={s.stack} disabled={busy}>
        <form
          className={s.row}
          onSubmit={(e) => {
            e.preventDefault();
            void load("");
          }}
        >
          <input
            value={q}
            placeholder="Nom du professionnel"
            aria-label="Nom du professionnel"
            onChange={(e) => search(e.target.value)}
          />
          <button className={s.pill}>Rechercher</button>
          <select
            aria-label="Professionnel"
            value={id}
            onChange={(e) => load(e.target.value)}
          >
            <option value="">Sélectionnez un professionnel</option>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </form>
        <p role="status">{busy ? "Chargement…" : note}</p>
        {data && (
          <>
            <section className={s.panel}>
              <h2>
                {data.name} ·{" "}
                {data.kyc ? "Identité vérifiée" : "Identité à vérifier"}
              </h2>
              {[
                ...data.stores.map((a) => ({ ...a, kind: "store" })),
                ...data.centers.map((a) => ({ ...a, kind: "center" })),
              ].map((a) => (
                <p key={a.id}>
                  {a.kind === "store" ? "Boutique" : "Centre"} · {a.name} ·{" "}
                  {a.status}{" "}
                  {a.status === "active" && (
                    <button
                      className={s.pill}
                      onClick={() => update(a.kind, a.id)}
                    >
                      Suspendre cette activité
                    </button>
                  )}
                </p>
              ))}
              <details>
                <summary>Publications ({data.publications.length})</summary>
                {data.publications.map((p) => (
                  <p key={p.id}>
                    {p.kind} · {p.title}
                  </p>
                ))}
              </details>
            </section>
            <Storage data={data} />
            <Financial
              data={data}
              tab="wallet"
              admin={(r, a) => update(a, r.id, r.store)}
            />
          </>
        )}
      </fieldset>
    </details>
  );
}
