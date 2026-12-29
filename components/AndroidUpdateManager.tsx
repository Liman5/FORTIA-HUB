"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDownToLine, RefreshCw, ShieldCheck } from "lucide-react";
import { isNativeAndroid, nativePlugins } from "@/lib/services/nativePush";
import { nativeUpdateEvent, readInstalledBuild, validateMobileRelease, type MobileRelease } from "@/lib/services/mobileUpdate";
import styles from "./AndroidUpdateManager.module.css";

const optionalSeenKey = "fortia:android-update:last-optional";
const availabilityWindow = 60_000;
type VisibleRelease = MobileRelease & { checkedAt: number };

function UpdateDialog({ release, onDismiss, onRecheck, checking }: {
  release: VisibleRelease; onDismiss(): void; onRecheck(): void; checking: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opening, setOpening] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  // A modal in the browser top layer keeps underlying controls, including a
  // previously open search sheet, inert. No route replacement or logout.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || typeof element.showModal !== "function") return;
    try { if (!element.open) element.showModal(); } catch { return; }
    const back = (event: Event) => {
      if (!element.open) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!release.mandatory) dismissRef.current();
    };
    window.addEventListener("fortia:native-back", back, { capture: true });
    return () => {
      window.removeEventListener("fortia:native-back", back, { capture: true });
      if (element.open) element.close();
    };
  }, [release.mandatory]);
  useEffect(() => {
    setOpening(false);
    const reset = () => setOpening(false);
    window.addEventListener("fortia:native-foreground", reset);
    return () => window.removeEventListener("fortia:native-foreground", reset);
  }, [release.versionCode]);

  return createPortal(
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="fortia-update-title"
      aria-describedby="fortia-update-summary"
      onCancel={event => { event.preventDefault(); if (!release.mandatory) onDismiss(); }}>
      <div className={styles.card}>
        <div className={styles.emblem}><ArrowDownToLine aria-hidden="true" size={30} strokeWidth={1.8}/></div>
        <div className={styles.badge}>{release.mandatory ? "Mise à jour requise" : "Nouvelle version"}</div>
        <h2 id="fortia-update-title">Mise à jour disponible</h2>
        <p id="fortia-update-summary">FORTIA HUB <strong>{release.versionName}</strong> est disponible.
          {release.mandatory ? " Installez-la pour continuer à utiliser l’application." : " Profitez des dernières améliorations."}</p>
        {release.releaseNotes && <div className={styles.notes}><h3>Nouveautés</h3><p>{release.releaseNotes}</p></div>}
        <div className={styles.security}><ShieldCheck aria-hidden="true" size={18}/><span>Source officielle Fortia Hub · Vos données sont conservées si vous installez par-dessus l’ancienne version.</span></div>
        <a href={release.downloadUrl} className={styles.install} aria-disabled={checking || opening}
          onClick={event => {
            if (checking || opening || !navigator.onLine || Date.now() - release.checkedAt > availabilityWindow) {
              event.preventDefault();
              if (!checking && !opening) onRecheck();
              return;
            }
            // Capacitor routes this exact external HTTPS origin to ACTION_VIEW in
            // the system browser. Android independently checks package/signature
            // and asks the user to install. No installer permission or silent install.
            setOpening(true);
          }}><ArrowDownToLine aria-hidden="true" size={19}/>{opening ? "Ouverture du téléchargement…" : "Télécharger la mise à jour"}</a>
        <p className={styles.instruction}>Une fois le téléchargement terminé, ouvrez l’APK et confirmez l’installation dans Android.</p>
        <button type="button" className={styles.recheck} onClick={() => { setOpening(false); onRecheck(); }} disabled={checking}><RefreshCw aria-hidden="true" size={16}/>{checking ? "Vérification…" : "Vérifier à nouveau"}</button>
        {!release.mandatory && <button type="button" className={styles.later} onClick={onDismiss}>Plus tard</button>}
      </div>
    </dialog>, document.body
  );
}

export function AndroidUpdateManager() {
  const [release, setRelease] = useState<VisibleRelease | null>(null);
  const [checking, setChecking] = useState(false);
  const visible = useRef<VisibleRelease | null>(null);
  const checkRef = useRef<() => void>(() => {});
  const seen = useRef(new Set<number>());

  function present(value: VisibleRelease | null) {
    visible.current = value;
    setRelease(value);
  }

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let disposed = false;
    let controller: AbortController | null = null;
    let pending = false;
    let again = false;
    let retry: number | undefined;
    let timer: number | undefined;
    let installed: number | null = null;
    const readVersion = async () => {
      const app = nativePlugins()?.App;
      if (!app?.getInfo) return null;
      return readInstalledBuild(await Promise.race([
        app.getInfo(),
        new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), 2500); })
      ]));
    };
    const rememberOptional = (versionCode: number) => {
      let previous = 0;
      try { previous = Number(localStorage.getItem(optionalSeenKey) || 0); } catch {}
      if (seen.current.has(versionCode) || previous >= versionCode) return false;
      seen.current.add(versionCode);
      try { localStorage.setItem(optionalSeenKey, String(versionCode)); } catch {}
      return true;
    };
    const check = async () => {
      if (disposed) return;
      if (pending) { again = true; return; }
      if (!navigator.onLine) { present(null); return; }
      pending = true;
      setChecking(true);
      let timeout: number | undefined;
      try {
        // Native metadata is authoritative for the installed version, even on
        // older APKs with no build marker in the UA. No guessed fallback.
        installed = installed ?? await readVersion();
        if (timer !== undefined) window.clearTimeout(timer);
        if (disposed || !navigator.onLine || installed === null) { if (!disposed) present(null); return; }
        controller = new AbortController();
        timeout = window.setTimeout(() => controller?.abort(), 8000);
        const response = await fetch("/api/mobile/update?versionCode=" + installed, {
          method: "GET", cache: "no-store", credentials: "omit", signal: controller.signal,
          headers: { Accept: "application/json" }
        });
        const next = response.ok ? validateMobileRelease(await response.json(), installed) : null;
        if (disposed) return;
        // Clear a previous gate if connectivity, release or asset is unavailable,
        // deleted, current, malformed, or retired. Never lock offline access.
        if (!navigator.onLine || !next) { present(null); return; }
        if (next.mandatory || visible.current?.versionCode === next.versionCode || rememberOptional(next.versionCode)) {
          present({ ...next, checkedAt: Date.now() });
        } else present(null);
      } catch { if (!disposed) present(null); }
      finally {
        if (timeout !== undefined) window.clearTimeout(timeout);
        if (timer !== undefined) window.clearTimeout(timer);
        controller = null;
        pending = false;
        if (!disposed) setChecking(false);
        if (again && !disposed && navigator.onLine) { again = false; void check(); }
      }
    };
    const trigger = () => { void check(); };
    const offline = () => { controller?.abort(); present(null); };
    checkRef.current = trigger;
    window.addEventListener(nativeUpdateEvent, trigger);
    window.addEventListener("fortia:native-foreground", trigger);
    window.addEventListener("online", trigger);
    window.addEventListener("offline", offline);
    trigger();
    // The Capacitor bridge may initialize just after the React commit; a single
    // startup retry is enough. Subsequent checks are foreground/network/push only.
    retry = window.setTimeout(() => { if (installed === null) trigger(); }, 3000);
    return () => {
      disposed = true;
      controller?.abort();
      if (retry !== undefined) window.clearTimeout(retry);
      if (timer !== undefined) window.clearTimeout(timer);
      checkRef.current = () => {};
      window.removeEventListener(nativeUpdateEvent, trigger);
      window.removeEventListener("fortia:native-foreground", trigger);
      window.removeEventListener("online", trigger);
      window.removeEventListener("offline", offline);
    };
  }, []);

  if (!release || typeof document === "undefined" || !isNativeAndroid()) return null;
  return <UpdateDialog release={release} checking={checking}
    onRecheck={() => checkRef.current()}
    onDismiss={() => { if (!release.mandatory) present(null); }}/>;
}
