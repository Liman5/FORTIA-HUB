"use client";

import React from "react";
import { Loader2 } from "lucide-react";

/**
 * Chargement des annuaires (freelances, centres…).
 * Affiché AVANT l'état vide : on ne dit jamais « aucun résultat » tant que
 * les données de la plateforme ne sont pas arrivées (évite l'effet de « flip »).
 */
export function DirectoryLoading({ label }: { label: string }) {
  return (
    <div className="ibx-ui min-h-screen px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-3 text-center">
        <Loader2 className="h-7 w-7 animate-spin" style={{ color: "var(--ibx-accent)" }} />
        <p className="ibx-small">{label}</p>
      </div>
    </div>
  );
}
