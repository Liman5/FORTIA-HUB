"use client";

import React, { createContext, useContext, useMemo, useState, useEffect, useLayoutEffect } from "react";

interface ThemeContextValue {
  isDarkMode: boolean;
  toggleTheme: () => void;
  setStatusBarColor: (color: string | null) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  isDarkMode: true,
  toggleTheme: () => {},
  setStatusBarColor: () => {},
});

/** Couleurs de la barre d'état du téléphone (PWA / navigateur mobile). */
const THEME_COLORS = { dark: "#021231", light: "#E8EDF3" };

/**
 * Applique la couleur de la barre d'état. Crée la balise si elle n'existe
 * plus, et ne la modifie que si nécessaire (évite les écritures inutiles).
 */
function applyThemeColor(expected: string) {
  if (typeof document === "undefined") return;

  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  if (meta.getAttribute("content") !== expected) {
    meta.setAttribute("content", expected);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Toujours démarrer sur le thème par défaut (sombre, comme le HTML serveur)
  // puis restaurer la préférence APRÈS le montage : évite une divergence
  // serveur/client (erreur d'hydratation) sur les icônes Soleil/Lune.
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);
  const [themeRestored, setThemeRestored] = useState(false);
  const [statusBarColor, setStatusBarColor] = useState<string | null>(null);
  const themeColor = statusBarColor ?? (isDarkMode ? THEME_COLORS.dark : THEME_COLORS.light);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("fortia_theme_dark");
      if (saved !== null) setIsDarkMode(saved === "true");
    } catch (e) {
      // localStorage indisponible : on garde le thème par défaut
    }
    setThemeRestored(true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add("dark");
      root.classList.remove("light");
      root.style.colorScheme = "dark";
    } else {
      root.classList.add("light");
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    }

    // N'écrase la préférence stockée qu'une fois celle-ci restaurée
    if (!themeRestored) return;
    // A stable Android-only marker makes the rendered mode available to the
    // native observer even when localStorage or Capacitor is unavailable.
    if (navigator.userAgent.includes("FortiaAndroid/")) {
      root.dataset.fortiaTheme = isDarkMode ? "dark" : "light";
    }
    try {
      localStorage.setItem("fortia_theme_dark", String(isDarkMode));
    } catch (e) {}
  }, [isDarkMode, themeRestored]);

  // On the installed Android app only, appearance is independent of page-level
  // browser/PWA theme-color overrides. Older APKs have no plugin; they keep working.
  useEffect(() => {
    if (!themeRestored || !navigator.userAgent.includes("FortiaAndroid/")) return;
    const syncNativeTheme = () => {
      const plugin = (window as Window & { Capacitor?: { Plugins?: {
        FortiaStatusTheme?: { setTheme(options: { dark: boolean }): Promise<void> }
      } } }).Capacitor?.Plugins?.FortiaStatusTheme;
      if (plugin) void plugin.setTheme({ dark: isDarkMode }).catch(() => {});
    };
    syncNativeTheme();
    window.addEventListener("fortia:native-foreground", syncNativeTheme);
    return () => window.removeEventListener("fortia:native-foreground", syncNativeTheme);
  }, [isDarkMode, themeRestored]);

  /**
   * Next.js réinjecte ses métadonnées (<meta>) à chaque navigation : sans
   * surveillance, la barre d'état revenait au navy du thème par défaut dès
   * qu'on changeait de page. On réapplique donc la couleur choisie.
   */
  useLayoutEffect(() => {
    applyThemeColor(themeColor);

    const observer = new MutationObserver(() => applyThemeColor(themeColor));
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content", "name"],
    });

    return () => observer.disconnect();
  }, [themeColor]);

  const value = useMemo(() => ({ isDarkMode, toggleTheme: () => setIsDarkMode((prev) => !prev), setStatusBarColor }), [isDarkMode]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}