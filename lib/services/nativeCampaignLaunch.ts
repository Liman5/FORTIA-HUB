import { pages } from "@/lib/data/campaigns";

// Existing Android APKs already paint the native logo before the WebView.
// Keep its colour, centre and scale until the launch campaign (if any) is ready.
export const nativeLaunchExpiredEvent = "fortia:native-launch-expired";
export const launchResolutionMs = 2400;
const bootstrapLimitMs = 4000;
export const nativeLaunchStyle = `
html[data-fortia-launch="pending"] body {
  overflow: hidden !important;
  background: #061e41 !important;
}
html[data-fortia-launch="pending"] body > :not(script):not(style):not(link) {
  display: none !important;
}
html[data-fortia-launch="pending"] dialog::backdrop {
  visibility: hidden !important;
}
html[data-fortia-launch="pending"] body::after {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: #061e41 url("/fortia-native-launch.webp") no-repeat center / 112px 112px;
  pointer-events: auto;
  visibility: visible;
}
`;

// This tiny first-party script runs in <head> before any server-rendered
// dashboard can paint. The timeout also releases the cover if JS hydration
// never runs. It is native-only, not a replacement for the offline reader.
export const nativeLaunchBootstrap = `(() => {
  if (!navigator.userAgent.includes("FortiaAndroid/")) return;
  const root = document.documentElement;
  root.dataset.android = "true";
  const path = location.pathname;
  if (!${JSON.stringify([...Object.keys(pages), "/home"])}.includes(path) &&
      !/^\\/(?:course|product)\\/[^/?#]+$/.test(path)) return;
  try { if (sessionStorage.getItem("fortia.ads.opened")) return; } catch {}
  const deadline = String(Date.now() + ${bootstrapLimitMs});
  root.dataset.fortiaLaunch = "pending";
  root.dataset.fortiaLaunchDeadline = deadline;
  setTimeout(() => {
    if (root.dataset.fortiaLaunch === "pending" &&
        root.dataset.fortiaLaunchDeadline === deadline) {
      root.dataset.fortiaLaunch = "expired";
      window.dispatchEvent(new Event(${JSON.stringify(nativeLaunchExpiredEvent)}));
    }
  }, ${bootstrapLimitMs});
})();`;

export function nativeLaunchDeadline(): number {
  const root = document.documentElement;
  if (root.dataset.fortiaLaunch !== "pending") return 0;
  const deadline = Number(root.dataset.fortiaLaunchDeadline);
  return Number.isFinite(deadline) && deadline > Date.now() ? deadline : 0;
}

export function beginNativeForegroundLaunch(): number {
  const root = document.documentElement;
  const deadline = Date.now() + launchResolutionMs;
  root.dataset.fortiaLaunch = "pending";
  const token = String(deadline);
  root.dataset.fortiaLaunchDeadline = token;
  // The cover itself has an independent watchdog, even if React fails to
  // commit. No stale watchdog may release a new opening.
  window.setTimeout(() => {
    if (root.dataset.fortiaLaunch === "pending" &&
        root.dataset.fortiaLaunchDeadline === token) {
      root.dataset.fortiaLaunch = "expired";
      window.dispatchEvent(new Event(nativeLaunchExpiredEvent));
    }
  }, launchResolutionMs);
  return deadline;
}

export function releaseNativeLaunch() {
  const root = document.documentElement;
  if (root.dataset.fortiaLaunch === "pending") root.dataset.fortiaLaunch = "finished";
  delete root.dataset.fortiaLaunchDeadline;
}
