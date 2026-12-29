/* The actual observer injected by the Android native activity; no account data. */
(() => {
  if (window.top !== window.self || window.fortiaNativeAppearanceObserver) return;
  if (!window.FortiaAppearanceBridge || typeof window.FortiaAppearanceBridge.postMessage !== "function") return;
  window.fortiaNativeAppearanceObserver = true;
  let last;
  function send() {
    const root = document.documentElement;
    if (!root) return;
    let mode = root.dataset.fortiaTheme;
    if (mode !== "dark" && mode !== "light") {
      try {
        const saved = localStorage.getItem("fortia_theme_dark");
        mode = saved === "true" ? "dark" : saved === "false" ? "light" : undefined;
      } catch { mode = undefined; }
    }
    if (mode !== "dark" && mode !== "light") return;
    if (last === mode) return;
    try {
      window.FortiaAppearanceBridge.postMessage(mode);
      last = mode;
    } catch { /* native fallback reads the same preference on foreground */ }
  }
  const start = () => {
    const root = document.documentElement;
    if (!root) return;
    new MutationObserver(send).observe(root, {
      attributes: true, attributeFilter: ["class", "data-fortia-theme", "style"]
    });
    send();
  };
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
  window.addEventListener("fortia:native-foreground", () => { last = undefined; send(); });
  window.addEventListener("pageshow", () => { last = undefined; send(); });
})();
