"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { fortiaMotif, type FortiaArtKind, type FortiaMotif } from "@/lib/data/fortiaArtwork";

// Only explicitly opted-in artwork slots change in the native Android shell.
type MobileArtworkVariant = "category" | "formation" | "digital-shop" | "services" | "gift";
function subscribeNativeArtwork() { return () => {}; } // The native UA cannot change within this document.
function readNativeArtwork() { return typeof navigator !== "undefined" && navigator.userAgent.includes("FortiaAndroid/"); }
function readServerArtwork() { return false; }
// Approved rendered WebP assets only; categories pending artwork fall through to the original SVG.
const availableMobileArtwork = new Set(["book", "business", "calculator", "calendar", "camera", "chip", "code", "coin", "digital-shop", "formation", "gift", "languages", "laptop", "layers", "megaphone", "palette", "project", "services", "sheet", "shop", "video"]);
const mobileCategoryArtwork: Record<FortiaMotif, string> = {
  chip: "chip", laptop: "laptop", briefcase: "business", megaphone: "megaphone",
  calculator: "calculator", palette: "palette", sheet: "sheet", video: "video",
  book: "book", calendar: "calendar", code: "code", languages: "languages",
  shop: "shop", camera: "camera", project: "project", gift: "gift",
  pdf: "book", slides: "layers", archive: "digital-shop", headphones: "video",
  template: "layers", layers: "layers", document: "book", coin: "coin",
};

const colors: Record<FortiaMotif, [string, string, string, string]> = {
  chip: ["#e0ebff", "#8faff6", "#4168b8", "#183871"],
  laptop: ["#deedf8", "#85bdd8", "#4c88ac", "#245571"],
  briefcase: ["#fff0d7", "#eab46f", "#ae713a", "#764521"],
  megaphone: ["#fbe6ec", "#e6a1b7", "#ba5c87", "#793553"],
  calculator: ["#e0f4ea", "#82c2a4", "#4b9b79", "#245d49"],
  palette: ["#eee7fb", "#ae99db", "#836ab0", "#574174"],
  sheet: ["#e0f0e8", "#85ba9f", "#43856e", "#215446"],
  video: ["#e7e9fd", "#a4a9e8", "#6269b4", "#343a83"],
  book: ["#e4ebfd", "#8facd8", "#567bb7", "#253e77"],
  calendar: ["#ffece0", "#eeab8d", "#b26b56", "#713c36"],
  code: ["#dbf1f5", "#7bbfc9", "#418493", "#234f5e"],
  languages: ["#ffece0", "#eab299", "#c67f65", "#844932"],
  shop: ["#fff0d3", "#e9b75e", "#b9833a", "#7a5320"],
  camera: ["#e9e8ff", "#a0a4dc", "#686eb1", "#3b4079"],
  project: ["#e2f1ee", "#85c4b4", "#589986", "#2d6157"],
  gift: ["#e8f3df", "#a1c883", "#62955d", "#405f37"],
  pdf: ["#f8e5e1", "#e8a6a0", "#bb6464", "#813d49"],
  slides: ["#faecd9", "#edb889", "#c68451", "#814a2b"],
  archive: ["#f4ebdc", "#cbb186", "#a38a64", "#655641"],
  headphones: ["#eae5f8", "#a995d4", "#7b68b1", "#4f4079"],
  template: ["#f2e6fd", "#c09adc", "#8965ae", "#543675"],
  layers: ["#e7edf7", "#a0b3cd", "#627c9f", "#344c6a"],
  document: ["#e5edf8", "#a0bce0", "#5c84b8", "#355784"],
  coin: ["#fff0d4", "#efc47e", "#bc883c", "#815821"],
};

export function FortiaArtwork({
  label, slug, kind = "category", format, className, mobileArtwork,
}: {
  label: string; slug?: string | null; kind?: FortiaArtKind; format?: string | null; className?: string; mobileArtwork?: MobileArtworkVariant;
}) {
  const motif = fortiaMotif({ label, slug, kind, format });
  const id = useId();
  const native = useSyncExternalStore(subscribeNativeArtwork, readNativeArtwork, readServerArtwork);
  if (native && mobileArtwork) {
    const asset = mobileArtwork === "category" ? mobileCategoryArtwork[motif] : mobileArtwork;
    if (availableMobileArtwork.has(asset)) return <img className={className} src={"/fortia-mobile-art/" + asset + ".webp"} alt="" aria-hidden="true" width={120} height={120} decoding="async" style={{ objectFit: "contain" }} />;
  }
  const [tint, light, mid, ink] = colors[motif];
  const fill = "url(#" + id + "-material)";
  const paper = "#fdfbff";
  const surface = (children: ReactNode, title?: string) => (
    <g transform="rotate(-10 61 49)">
      <rect x="37" y="22" width="52" height="62" rx="9" fill={ink} opacity=".84" />
      <rect x="32" y="20" width="52" height="61" rx="9" fill={fill} />
      <rect x="38" y="26" width="40" height="49" rx="5" fill={paper} />
      {title && <path d="M42 31h22v5H42z" fill={mid} opacity=".54" />}
      {children}
    </g>
  );
  const screen = (children: ReactNode) => (
    <g transform="rotate(-8 60 47)">
      <rect x="24" y="23" width="73" height="50" rx="8" fill={ink} opacity=".9" />
      <rect x="24" y="20" width="70" height="48" rx="8" fill={fill} />
      <rect x="31" y="27" width="56" height="33" rx="4" fill={paper} />
      {children}
      <path d="M16 71h87l-8 8H24z" fill={mid} />
      <path d="M16 70h87l-8 4H24z" fill={light} />
    </g>
  );
  let drawing: ReactNode;
  switch (motif) {
    case "chip":
      drawing = <g transform="rotate(-11 60 48)">
        <path d="M48 18v11m13-11v11m13-11v11M48 67v11m13-11v11m13-11v11M30 36H19m11 12H19m11 12H19m68-24h11M87 48h11M87 60h11" stroke={mid} strokeWidth="4" strokeLinecap="round" />
        <rect x="31" y="28" width="58" height="45" rx="11" fill={ink} />
        <rect x="30" y="24" width="57" height="45" rx="10" fill={fill} />
        <rect x="40" y="33" width="37" height="27" rx="6" fill={ink} />
        <path d="m58 37-9 13h9l-2 8 12-15h-9z" fill={paper} />
      </g>; break;
    case "laptop":
    case "code":
      drawing = screen(motif === "code" ? <path d="m50 34-9 9 9 9m17-18 9 9-9 9m-5-19-6 21" stroke={ink} strokeWidth="3" strokeLinecap="round" fill="none" /> :
        <><path d="M37 34h17v19H37z" fill={light} /><path d="M60 35h21m-21 7h15m-15 8h18" stroke={ink} strokeWidth="2.8" strokeLinecap="round" /></>); break;
    case "briefcase":
      drawing = <g transform="rotate(-11 61 50)">
        <path d="M46 33v-7a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v7" stroke={ink} fill="none" strokeWidth="5" />
        <rect x="25" y="34" width="74" height="44" rx="10" fill={ink} />
        <rect x="22" y="31" width="74" height="43" rx="10" fill={fill} />
        <path d="M24 48q36 17 70 0" stroke={ink} strokeWidth="2.7" fill="none" opacity=".69" />
        <rect x="54" y="50" width="13" height="10" rx="2" fill={paper} />
        <path d="m66 45 7-6 6 2 8-7m-6 0 6 0v6" fill="none" stroke={paper} strokeWidth="2" />
      </g>; break;
    case "megaphone":
      drawing = <g transform="rotate(-13 59 48)">
        <path d="m43 55 8 19 12-4-6-18" fill={ink} />
        <path d="M28 39h22l32-15v39L50 52H28c-7 0-8-13 0-13" fill={fill} stroke={mid} strokeWidth="2" />
        <ellipse cx="83" cy="44" rx="9" ry="21" fill={ink} />
        <ellipse cx="85" cy="44" rx="5" ry="15" fill={paper} />
        <path d="m98 32 9-7m-7 18h12m-13 11 9 7" stroke={mid} strokeWidth="3" strokeLinecap="round" />
      </g>; break;
    case "calculator":
    case "sheet":
      drawing = surface(<>
        <rect x="44" y="34" width="27" height="10" rx="2" fill={light} />
        {motif === "calculator" ? <path d="M44 50h6v5h-6zm10 0h6v5h-6zm10 0h6v5h-6zM44 61h6v5h-6zm10 0h6v5h-6zm10 0h6v5h-6z" fill={mid} /> :
          <><path d="M44 48h27v20H44zM44 54h27m-27 7h27m-18-13v20m9-20v20" fill="none" stroke={mid} strokeWidth="1.8" /><path d="m46 62 9-8 6 4 8-8" stroke={ink} strokeWidth="2.2" fill="none" /></>}
      </>); break;
    case "palette":
      drawing = <g transform="rotate(-11 60 48)">
        <path d="M30 35q13-18 37-11c28 7 37 33 14 40-9 2-16-5-22 3-20 21-48-11-29-32z" fill={ink} opacity=".55" transform="translate(4 4)" />
        <path d="M30 35q13-18 37-11c28 7 37 33 14 40-9 2-16-5-22 3-20 21-48-11-29-32z" fill={fill} />
        <circle cx="39" cy="43" r="5" fill="#f8db9a" /><circle cx="50" cy="34" r="5" fill="#e898a0" /><circle cx="64" cy="34" r="5" fill="#e8efff" /><circle cx="76" cy="40" r="5" fill="#91d1ba" />
        <ellipse cx="42" cy="57" rx="7" ry="5" fill={tint} /><path d="m65 61 29-34 5 4-24 38-12 8z" fill={ink} /><path d="m94 27 6-7 5 4-6 7z" fill={paper} />
      </g>; break;
    case "video":
      drawing = <g transform="rotate(-8 61 48)">
        <rect x="25" y="33" width="71" height="47" rx="8" fill={ink} /><rect x="23" y="31" width="70" height="44" rx="8" fill={fill} />
        <path d="M22 28h70v12H22z" fill={ink} transform="rotate(-12 22 40)" /><path d="m29 29 7 9m11-12 7 9m11-13 7 9m11-12 7 8" stroke={paper} strokeWidth="3.4" />
        <path d="m53 47 17 10-17 10z" fill={paper} />
      </g>; break;
    case "book":
      drawing = <g transform="rotate(-14 59 51)">
        <path d="M36 25h45a7 7 0 0 1 7 7v41a8 8 0 0 1-8 8H38a8 8 0 0 1-8-8V32z" fill={ink} />
        <path d="M40 65h44v11H40a6 6 0 0 1 0-11z" fill={paper} /><path d="M43 70h37m-36 3h36" stroke={light} />
        <path d="M34 25q2-6 8-6h43v49H42a10 10 0 0 0-8 5z" fill={fill} /><path d="M39 22v43" stroke={ink} opacity=".5" strokeWidth="2" />
        <path d="m48 39 14-7 14 7-14 7zm6 5v6q8 6 16 0v-6" fill={paper} />
      </g>; break;
    case "calendar":
    case "project":
      drawing = surface(motif === "calendar" ? <>
        <path d="M39 34h38v9H39z" fill={mid} /><path d="M46 30v8m24-8v8" stroke={ink} strokeWidth="3" strokeLinecap="round" />
        <path d="M44 48h6v5h-6zm10 0h6v5h-6zm10 0h6v5h-6zM44 59h6v5h-6zm10 0h6v5h-6zm10 0h6v5h-6z" fill={light} />
        <rect x="54" y="59" width="6" height="5" rx="1" fill={ink} />
      </> : <>
        <rect x="47" y="24" width="23" height="9" rx="3" fill={mid} />
        <path d="m44 43 3 3 5-6m-8 13 3 3 5-6m-8 13 3 3 5-6m4-17h15m-15 10h15m-15 10h11" stroke={ink} strokeLinecap="round" strokeWidth="2.4" fill="none" />
      </>); break;
    case "languages":
      drawing = <g transform="rotate(-8 60 50)">
        <path d="M26 25h49a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H48L34 70v-9h-8a8 8 0 0 1-8-8V33a8 8 0 0 1 8-8" fill={fill} />
        <path d="M65 47h30a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-5v9l-10-9H65a8 8 0 0 1-8-8V55a8 8 0 0 1 8-8" fill={ink} />
        <path d="m34 51 8-17 8 17m-13-6h10m21 14h22m-11-6v6m-8 5 15 8m-2-11-13 11" stroke={paper} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </g>; break;
    case "shop":
    case "gift":
      drawing = motif === "shop" ? <g transform="rotate(-8 60 49)">
        <rect x="29" y="36" width="65" height="43" rx="5" fill={fill} /><path d="M30 30h64l9 17H20z" fill={ink} />
        <path d="M30 30h11l-5 16H20zm22 0h11v16H47zm22 0h11l7 16H76z" fill={paper}/><path d="M39 52h20v15H39z" fill={paper}/><path d="M67 52h15v25H67z" fill={ink} />
      </g> : <g transform="rotate(-10 61 51)">
        <path d="M60 39q-23 0-19-11 6-10 19 9 13-20 21-8 3 9-21 10" fill="none" stroke={ink} strokeWidth="4" />
        <rect x="28" y="45" width="67" height="35" rx="5" fill={ink} /><rect x="25" y="42" width="67" height="34" rx="5" fill={fill} />
        <rect x="21" y="37" width="76" height="13" rx="4" fill={mid} /><path d="M54 37h11v39H54z" fill={paper} />
      </g>; break;
    case "camera":
      drawing = <g transform="rotate(-10 60 50)">
        <rect x="25" y="35" width="73" height="44" rx="10" fill={ink} /><rect x="21" y="31" width="74" height="43" rx="9" fill={fill} />
        <path d="m37 32 6-11h25l7 11z" fill={mid} /><circle cx="60" cy="53" r="17" fill={ink} /><circle cx="60" cy="53" r="12" fill={light} />
        <circle cx="60" cy="53" r="8" fill={ink} /><circle cx="57" cy="50" r="3" fill={paper} /><path d="M28 39h10v6H28z" fill={paper} />
      </g>; break;
    case "headphones":
      drawing = <g transform="rotate(-10 62 48)">
        <path d="M29 51v-8a30 30 0 0 1 60 0v8" fill="none" stroke={ink} strokeWidth="9" />
        <path d="M29 47v-5a30 30 0 0 1 60 0v5" fill="none" stroke={light} strokeWidth="5" />
        <rect x="23" y="47" width="18" height="26" rx="8" fill={fill} /><rect x="79" y="47" width="18" height="26" rx="8" fill={fill} />
        <path d="M46 61h5l4-9 6 17 6-15 5 7h4" stroke={ink} strokeWidth="2.5" fill="none" strokeLinecap="round" />
      </g>; break;
    case "coin":
      drawing = <g transform="rotate(-13 60 50)">
        <ellipse cx="63" cy="52" rx="29" ry="31" fill={ink} /><ellipse cx="57" cy="49" rx="28" ry="30" fill={fill} />
        <ellipse cx="57" cy="49" rx="22" ry="24" fill="none" stroke={paper} strokeWidth="2.5" opacity=".78" /><path d="M48 39h12a5 5 0 0 1 0 10H48h14a5 5 0 0 1 0 10H48m4-26v30m6-30v5m0 21v4" stroke={ink} strokeWidth="3.2" fill="none" strokeLinecap="round" />
      </g>; break;
    case "template":
    case "layers":
      drawing = <g transform="rotate(-12 61 48)">
        <rect x="42" y="25" width="53" height="43" rx="7" fill={ink} opacity=".65" transform="rotate(19 68 48)" /><rect x="29" y="36" width="62" height="41" rx="7" fill={fill} />
        <rect x="35" y="42" width="50" height="28" rx="4" fill={paper} /><path d="M39 46h19v20H39zm23 0h18v7H62zm0 11h18v9H62z" fill={mid} opacity=".78" />
      </g>; break;
    case "archive":
      drawing = surface(<><path d="M53 29h10v24H53z" fill={light} /><path d="M55 31h5m-3 5h5m-7 5h5m-3 5h5" stroke={ink} strokeWidth="2" /><rect x="54" y="53" width="9" height="11" rx="2" fill={mid} /></>); break;
    case "slides":
      drawing = surface(<><rect x="42" y="35" width="31" height="23" rx="3" fill={mid} /><path d="m46 53 7-10 6 5 5-6 5 11z" fill={paper} /><path d="M46 64h21" stroke={ink} strokeWidth="2.4" strokeLinecap="round" /></>); break;
    case "pdf":
      drawing = surface(<><path d="M44 36h24m-24 7h22" stroke={mid} strokeWidth="2" strokeLinecap="round" /><rect x="41" y="49" width="34" height="15" rx="3" fill={mid} /><text x="58" y="59.4" textAnchor="middle" fontFamily="sans-serif" fontSize="8" fontWeight="700" fill={paper}>PDF</text></>); break;
    default:
      drawing = surface(<><path d="M44 35h25v6H44z" fill={light} /><path d="M44 48h26m-26 6h25m-25 6h20m-20 6h15" stroke={mid} strokeWidth="2.4" strokeLinecap="round" /></>);
  }
  return (
    <svg className={className} viewBox="0 0 120 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "-material"} x1="0" y1="0" x2=".83" y2="1">
          <stop stopColor={light} /><stop offset="1" stopColor={mid} />
        </linearGradient>
      </defs>
      <ellipse cx="62" cy="83" rx="32" ry="5.5" fill={ink} opacity=".105" />
      <circle cx="61" cy="48" r="39" fill={tint} opacity=".46" />
      {drawing}
    </svg>
  );
}
