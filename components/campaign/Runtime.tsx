"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store/AppStore";
import { useTheme } from "@/lib/store/ThemeProvider";
import { isNativeAndroid } from "@/lib/services/nativePush";
import {
  beginNativeForegroundLaunch,
  launchResolutionMs,
  nativeLaunchDeadline,
  nativeLaunchExpiredEvent,
  releaseNativeLaunch,
} from "@/lib/services/nativeCampaignLaunch";
import {
  channels,
  due,
  eligible,
  headerDecoration,
  settings,
  target,
  type Settings,
  type Campaign,
} from "@/lib/data/campaigns";
import { Creative, Decoration } from "./Visual";
import css from "./Display.module.css";

const Header = createContext<Campaign | undefined>(undefined);
export function HeaderSeason() {
  const event = useContext(Header);
  return event ? <Decoration c={event} placement="header" /> : null;
}
const memory = new Map<string, string>();
function storage(session: boolean, key: string, value?: string) {
  const name = "fortia.ads." + key;
  try {
    const store = session ? sessionStorage : localStorage;
    if (value !== undefined) store.setItem(name, value);
    return store.getItem(name) || "";
  } catch {
    if (value !== undefined) memory.set(name, value);
    return memory.get(name) || "";
  }
}
type Display = { c: Campaign; token: string; path: string; started: number };
function track({ c, token }: Display, type: string) {
  fetch("/api/campaigns", {
    method: "POST",
    keepalive: true,
    headers: { "x-fortia": "campaigns", "Content-Type": "application/json" },
    body: JSON.stringify({ id: c.id, type, token }),
  }).catch(() => undefined);
}
function seen(c: Campaign, now: number, mark = false) {
  const session = c.frequency === "Session";
  const key = (session ? "session" : "persistent") + "." + c.id;
  if (mark) storage(session, key, String(now));
  const time = Number(storage(session, key));
  if (session && time < Number(storage(true, "epoch"))) return false;
  return !due(c, time, now);
}
function resume(idle: number) {
  const last = Number(storage(true, "hidden"));
  if (!storage(true, "epoch") || (last && Date.now() - last >= idle * 60000)) {
    storage(true, "epoch", String(Date.now()));
    storage(true, "opened", "");
    storage(true, "count", "0");
    storage(true, "gap", "0");
  }
  storage(true, "hidden", "");
}
export function CampaignRuntime({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { setStatusBarColor } = useTheme();
  const {
    userProfile: user,
    isUserLoggedIn: logged,
    stores,
    courses,
    sessionChecking,
    isKycModalOpen,
    isVendorApplicationModalOpen,
    isAdminAuthModalOpen,
  } = useAppStore();
  const [config, setConfig] = useState<Settings>();
  const [splash, setSplash] = useState(false);
  const [show, setShow] = useState<Display>();
  const [, setTick] = useState(0);
  const [visible, setVisible] = useState(true);
  const initial = useRef(path);
  const native = useRef(false);
  const launchPending = useRef(true);
  const launchDeadline = useRef(0);
  const campaignReadyAt = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const blocked =
    isKycModalOpen || isVendorApplicationModalOpen || isAdminAuthModalOpen;
  const roles = logged ? ["Connecté"] : ["Visiteur"];
  if (logged && user.id) {
    if (
      user.purchasedProductIds?.length ||
      user.paymentHistory?.some((p) => p.status === "Validé") ||
      user.accountType === "buyer"
    )
      roles.push("Acheteur");
    if (stores.some((s) => s.vendorId === user.id)) roles.push("Vendeur");
    if (courses.some((c) => c.instructorId === user.id))
      roles.push("Formateur");
  }
  useLayoutEffect(() => {
    let dead = false;
    let request = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    native.current = isNativeAndroid();
    function completeLaunch() {
      clearTimeout(timeout);
      launchPending.current = false;
      storage(true, "opened", "1");
      setSplash(false);
      setTick(Date.now());
    }
    function beginLaunch(warm: boolean) {
      clearTimeout(timeout);
      // Invalidate any unfinished request from an earlier opening.
      ++request;
      initial.current = warm ? location.pathname : initial.current;
      const safe = target(initial.current === "/home" ? "/" : initial.current);
      if (warm) storage(true, "opened", "");
      // Never show a late launch over a page whose bounded pre-hydration
      // cover already expired, or on a normal same-session document reload.
      launchDeadline.current = native.current
        ? safe && (warm || !storage(true, "opened"))
          ? warm ? beginNativeForegroundLaunch() : nativeLaunchDeadline()
          : 0
        : Date.now() + launchResolutionMs;
      // On a warm Android opening, MainActivity keeps its native logo over
      // the web view for 650 ms. Do not consume the campaign duration beneath it.
      campaignReadyAt.current = native.current && warm ? Date.now() + 650 : 0;
      launchPending.current = safe && launchDeadline.current > Date.now();
      if (!launchPending.current) {
        if (native.current) releaseNativeLaunch();
        completeLaunch();
        return;
      }
      if (!storage(true, "opened")) setSplash(true);
      timeout = setTimeout(completeLaunch, Math.min(
        launchResolutionMs, launchDeadline.current - Date.now(),
      ));
    }
    resume(Number(storage(true, "idle") || 30));
    beginLaunch(false);
    async function load() {
      if (document.hidden) return;
      const current = ++request;
      try {
        const res = await fetch("/api/campaigns", {
          signal: AbortSignal.timeout(2200),
        });
        if (!res.ok) throw Error();
        const data = settings.parse(await res.json());
        if (dead || current !== request || document.hidden) return;
        setConfig(data);
      } catch {
        if (!dead && current === request && launchPending.current) completeLaunch();
      }
    }
    void load();
    const refresh = setInterval(load, 30000);

    function hide() {
      storage(true, "hidden", String(Date.now()));
      setVisible(false);
    }
    function visibility() {
      if (document.hidden) {
        hide();
        return;
      }
      const last = Number(storage(true, "hidden"));
      if (
        !native.current && last &&
        Date.now() - last >= Number(storage(true, "idle") || 30) * 60000
      ) {
        resume(Number(storage(true, "idle") || 30));
        beginLaunch(true);
        setShow(undefined);
        setConfig(undefined);
      } else {
        storage(true, "hidden", "");
      }
      void load();
      setVisible(true);
      setTick(Date.now());
    }
    function nativeForeground() {
      if (!native.current) return;
      resume(Number(storage(true, "idle") || 30));
      beginLaunch(true);
      setShow(undefined);
      setConfig(undefined);
      setVisible(true);
      setTick(Date.now());
      void load();
    }
    window.addEventListener("fortia:native-foreground", nativeForeground);
    window.addEventListener(nativeLaunchExpiredEvent, completeLaunch);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", visibility);
    return () => {
      dead = true;
      clearTimeout(timeout);
      clearInterval(refresh);

      window.removeEventListener("fortia:native-foreground", nativeForeground);
      window.removeEventListener(nativeLaunchExpiredEvent, completeLaunch);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", visibility);
    };
  }, []);
  // Tick only for an active countdown, expiry or a custom interval.
  const timed =
    !!show ||
    config?.items.some(
      (c) => c.end || c.frequency === "Intervalle" || c.frequency === "Jour",
    );
  useEffect(() => {
    if (!visible || !timed) return;
    const clock = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(clock);
  }, [visible, timed, show]);
  const now = Date.now();
  const list = config && !blocked ? eligible(config, path, roles, now) : [];
  // Header publication remains independent of promotional overlays and their frequency.
  const header = config ? headerDecoration(eligible(config, path, roles, now)) : undefined;
  const active =
    show && show.path === path && list.some((c) => c.id === show.c.id)
      ? show
      : undefined;
  const launch = active?.c.channel === channels[0];
  const candidate = list.find((item) => item.channel === channels[0]);
  function finish(clicked = false) {
    if (!show) return;
    if (show.c.channel === channels[0])
      storage(true, "gap", String(Date.now() + 3000));
    track(show, clicked ? "click" : "close");
    setShow(undefined);
    setTick(Date.now());
  }
  useEffect(() => {
    if (
      !config ||
      !visible ||
      show ||
      (sessionChecking && launchPending.current)
    )
      return;
    storage(true, "idle", String(config.idle));
    const open = (c: Campaign) => {
      const started = Date.now();
      const item = { c, started, path, token: crypto.randomUUID() };
      seen(c, started, true);
      storage(true, "gap", String(started + c.duration * 1000 + 3000));
      setShow(item);
      track(item, "view");
    };
    function done() {
      launchPending.current = false;
      storage(true, "opened", "1");
      setSplash(false);
    }
    if (
      !launchPending.current ||
      Date.now() >= launchDeadline.current ||
      (native.current && !nativeLaunchDeadline()) ||
      storage(true, "opened") ||
      path !== initial.current ||
      !candidate ||
      // Session launch campaigns recur at each real Android opening; explicit
      // daily/interval limits still apply, and popup counting stays unchanged.
      (!(native.current && candidate.frequency === "Session") && seen(candidate, Date.now()))
    ) {
      done();
      return;
    }
    // Decode only the winning image. A failed download must never hold the app.
    const image = new Image();
    image.fetchPriority = "high";
    image.src = candidate.image;
    let cancelled = false;
    const timer = setTimeout(() => {
      cancelled = true;
      done();
    }, 1600);
    Promise.all([
      image.decode(),
      new Promise((resolve) => setTimeout(resolve, Math.max(300, campaignReadyAt.current - Date.now()))),
    ])
      .then(() => {
        if (cancelled || !launchPending.current || document.hidden ||
            Date.now() >= launchDeadline.current ||
            (native.current && !nativeLaunchDeadline())) return;
        clearTimeout(timer);
        done();
        if (!candidate.end || Date.parse(candidate.end) > Date.now())
          open(candidate);
      })
      .catch(() => {
        if (!cancelled) done();
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [config, visible, sessionChecking, show, path, candidate]);
  const popup = list.find((c) => c.channel === channels[1] && !seen(c, now));
  const latestPopup = useRef(popup);
  useLayoutEffect(() => {
    latestPopup.current = popup;
  }, [popup]);
  const available =
    !!config &&
    !sessionChecking &&
    visible &&
    !show &&
    !splash &&
    !launchPending.current &&
    Number(storage(true, "count")) < config.limit;
  useEffect(() => {
    if (!available || !popup) return;
    let timer = setTimeout(
      function attempt() {
        const popup = latestPopup.current;
        if (!popup || document.hidden || seen(popup, Date.now())) return;
        if (
          document.querySelector(
            "dialog[open], [aria-modal=true], input:focus, textarea:focus, [contenteditable=true]:focus",
          )
        ) {
          timer = setTimeout(attempt, 1000);
          return;
        }
        const started = Date.now();
        if (popup.end && Date.parse(popup.end) <= started) return;
        const item = { c: popup, started, path, token: crypto.randomUUID() };
        seen(popup, started, true);
        storage(true, "count", String(Number(storage(true, "count")) + 1));
        setShow(item);
        track(item, "view");
      },
      Math.max(popup.delay * 1000, Number(storage(true, "gap")) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [available, popup?.id, popup?.delay, popup?.end, path]);
  useEffect(() => {
    if (show && !active) {
      setShow(undefined);
      return;
    }
    if (!active) return;
    if (!launch) {
      if (!dialog.current?.open) dialog.current?.showModal();
      return;
    }
    const timeout = setTimeout(
      () => finish(),
      Math.max(0, active.started + active.c.duration * 1000 - Date.now()),
    );
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("keydown", key);
    };
  }, [show, !!active, launch]);
  // Native uses the same pre-paint cover through the decision. Release it
  // only after React has committed either the real campaign or the content.
  // There is no second web logo on top of the native startup image.
  useLayoutEffect(() => {
    if (native.current && !launchPending.current) releaseNativeLaunch();
  }, [splash, show]);
  const full = launch || (splash && !native.current);
  const startupColor = full ? (splash ? "#041b39" : active?.c.background ?? "#041b39") : null;
  useLayoutEffect(() => {
    setStatusBarColor(startupColor);
    return () => setStatusBarColor(null);
  }, [setStatusBarColor, startupColor]);
  const visual = active && (
    <Creative
      c={active.c}
      now={now}
      seconds={Math.min(
        active.c.duration,
        Math.max(
          0,
          Math.ceil((active.started + active.c.duration * 1000 - now) / 1000),
        ),
      )}
      close={() => finish()}
      click={() => finish(true)}
    />
  );
  return (
    <Header.Provider value={header}>
      <div inert={full} style={{ display: full ? "none" : "contents" }}>
        {children}
      </div>
      {full ? (
        <div data-campaign-visible className={css.full} style={{ backgroundColor: startupColor ?? undefined }}>
          {splash ? (
            <img
              className={css.splash}
              src="/pwa-192x192.png"
              alt="FORTIA HUB"
            />
          ) : (
            visual
          )}
        </div>
      ) : active ? (
        <dialog
          data-campaign-visible
          ref={dialog}
          aria-label={active.c.title || "Annonce"}
          className={css.modal}
          onCancel={(e) => {
            e.preventDefault();
            finish();
          }}
        >
          {visual}
        </dialog>
      ) : null}
    </Header.Provider>
  );
}
