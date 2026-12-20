"use client";

import Link from "next/link";

export default function CourseLearningError({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-4xl px-5 py-10">
    <div role="alert" className="rounded-2xl bg-[#0b2443] p-6" style={{ color: "#fff" }}>
      <h1 className="text-xl font-extrabold">Formation temporairement indisponible</h1>
      <p className="mt-2 text-sm">Le lecteur n’a pas pu charger la formation. Réessayez dans un instant.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="rounded-xl bg-[#e7bb63] px-4 py-2 font-bold" style={{ color: "#0b2443" }}>Réessayer</button>
        <Link className="rounded-xl border px-4 py-2 font-bold" href="/library">Retour à ma bibliothèque</Link>
      </div>
    </div>
  </main>;
}
