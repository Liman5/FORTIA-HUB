"use client";
import { useEffect, useRef, useState } from "react";
import {
  channels,
  themes,
  layouts,
  pages,
  purposes,
  frequencies,
  audiences,
  defaults,
  status,
  settings,
  type Settings,
  type Campaign,
} from "@/lib/data/campaigns";
import { useAppStore } from "@/lib/store/AppStore";
import { courseDetailHref } from "@/lib/data/courseLearnLink";
import { productHref } from "@/lib/data/explorer";
import { buildCategoryOptions } from "@/lib/data/courseCategories";
import { buildProductCategories } from "@/lib/data/productCategories";
import { Creative, Decoration } from "../campaign/Visual";
import css from "./CampaignStudio.module.css";

type Data = {
  config: Settings;
  revision: string;
  stats: Record<string, { view: number; click: number; close: number }>;
};
async function api(method = "GET", body?: string | File, suffix = "") {
  const token = localStorage.getItem("fortia_admin_token");
  const response = await fetch("/api/admin/campaigns" + suffix, {
    method,
    body,
    cache: "no-store",
    headers: {
      "x-fortia": "campaigns",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": body instanceof File ? body.type : "application/json",
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(data?.error || "Service indisponible. Réessayez.");
  return data;
}
const surfaces = {
  [channels[0]]: { label: "Écran de lancement", icon: "▣", accent: "launch", description: "Un visuel plein écran dans l’application, avant l’accueil.", create: "Ajouter un écran", save: "Enregistrer le lancement" },
  [channels[1]]: { label: "Pop-up", icon: "◫", accent: "popup", description: "Une promotion ponctuelle au-dessus des pages choisies.", create: "Ajouter un pop-up", save: "Enregistrer les pop-up" },
  [channels[2]]: { label: "Bandeau d’en-tête", icon: "▤", accent: "header", description: "Une décoration dans l’en-tête, sans interrompre la navigation.", create: "Ajouter un décor", save: "Enregistrer le bandeau" },
} as const;
const intensityLabels = ["Discret", "Équilibré", "Marqué"] as const;

function channelValues(s: Settings, channel: Campaign["channel"]) {
  const items = s.items.filter((item) => item.channel === channel);
  if (channel === channels[0]) return { items, launch: s.launch, idle: s.idle };
  if (channel === channels[1]) return { items, limit: s.limit };
  return { items };
}

export function CampaignStudio() {
  const [data, set] = useState<Data>();
  const [message, notice] = useState("Chargement…");
  useEffect(() => {
    api()
      .then(set)
      .catch((e) => notice(e.message));
  }, []);
  return data ? <Editor initial={data} /> : <p role="status">{message}</p>;
}
function Editor({ initial }: { initial: Data }) {
  const {
    courses,
    marketplaceProducts: products,
    courseCategories,
    siteBanners,
  } = useAppStore();
  const [s, set] = useState(initial.config);
  const [saved, setSaved] = useState(initial.config);
  const [revision, rev] = useState(initial.revision);
  const [channel, tab] = useState<Campaign["channel"]>(channels[0]);
  const [id, select] = useState("");
  const [message, notice] = useState("");
  const [busy, wait] = useState(false);
  const [query, search] = useState("");
  const [media, library] = useState<string[]>([]);
  const [device, resize] = useState("9/16");
  const frame = useRef<HTMLDivElement>(null);
  const [width, measure] = useState(300);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const surface = surfaces[channel];
  const isDirty = (v: Campaign["channel"]) =>
    JSON.stringify(channelValues(s, v)) !== JSON.stringify(channelValues(saved, v));
  const items = channelValues(s, channel).items;
  const c = items.find((i) => i.id === id) || items[0];
  const published = c && saved.items.find((item) => item.id === c.id);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([e]) => measure(e.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [c?.id]);
  const launch = channel === channels[0],
    pop = channel === channels[1],
    decor = channel === channels[2];
  const patch = (change: Partial<Settings>) => {
    set({ ...s, ...change });
    notice("Modifications non enregistrées");
  };
  function edit(change: Partial<Campaign>) {
    patch({ items: s.items.map((i) => (i === c ? { ...i, ...change } : i)) });
  }
  function add(copy?: Campaign) {
    const item: Campaign = copy
      ? { ...copy, name: (copy.name + " • copie").slice(0, 100) }
      : {
          ...defaults().items[0],
          channel,
          name: "Nouvelle campagne",
          layout: pop ? "Bannière" : "Découverte",
          title: "",
          description: "",
          image: decor ? "" : defaults().items[0].image,
          theme: decor ? "Noël" : "Normal",
          countdown: launch,
          pages: launch ? [] : ["/"],
          animated: true,
          priority: 1,
        };
    item.id = crypto.randomUUID();
    item.enabled = false;
    patch({ items: [item, ...s.items] });
    select(item.id);
  }
  async function perform(task: () => Promise<void>) {
    wait(true);
    notice("");
    try {
      await task();
    } catch (e) {
      notice(e instanceof Error ? e.message : "Erreur");
    } finally {
      wait(false);
    }
  }
  function save() {
    void perform(async () => {
      // Save only what this tab edits. Unsaved work in other tabs stays local.
      const candidate = {
        ...saved,
        ...channelValues(s, channel),
        items: [...saved.items.filter((item) => item.channel !== channel), ...items],
      };
      const customWithoutImage = items.find((item) => decor && item.enabled && item.theme === "Personnalisé" && !item.image);
      if (customWithoutImage) throw Error("Importez une image pour « " + customWithoutImage.name + " » avant d’activer ce bandeau.");
      const valid = settings.safeParse(candidate);
      if (!valid.success) {
        const issue = valid.error.issues[0];
        throw Error(
          "Champ à vérifier • " +
            (candidate.items[Number(issue.path[1])]?.name || "") +
            " " +
            issue.path.slice(2).join(".") +
            " " +
            issue.message,
        );
      }
      const response = await api(
        "PUT",
        JSON.stringify({ config: valid.data, revision }),
      );
      rev(response.revision);
      setSaved(valid.data);
      set({ ...s, ...channelValues(valid.data, channel), items: [
        ...s.items.filter((item) => item.channel !== channel),
        ...valid.data.items.filter((item) => item.channel === channel),
      ] });
      notice("Réglages enregistrés");
    });
  }
  const catalog = [
    ...courses
      .filter((i) => (i as { isPublished?: boolean }).isPublished !== false)
      .map((i) => ({ href: courseDetailHref(i), title: i.title })),
    ...products
      .filter((i) => i.isPublished && i.isApproved)
      .map((i) => ({ href: productHref(i), title: i.title })),
  ];
  const categories = [
    ...buildCategoryOptions(courses, courseCategories).map((i) => ({
      href: "/academy?categorie=" + encodeURIComponent(i.id),
      title: "Formation · " + i.label,
    })),
    ...buildProductCategories(products).map((i) => ({
      href: "/marketplace?categorie=" + encodeURIComponent(i.slug),
      title: "Produit · " + i.label,
    })),
  ];
  const urls = [
    ...new Set(
      [
        ...media,
        ...defaults().items.map((i) => i.image),
        ...s.items.flatMap((i) => [i.image, i.video]),
        ...siteBanners.map((i) => i.imageUrl),
      ].filter(Boolean),
    ),
  ];
  const toggle = (values: string[], v: string) =>
    values.includes(v) ? values.filter((a) => a !== v) : [...values, v];
  function field(
    key: keyof Campaign,
    label: string,
    options?: readonly string[],
    type = "text",
    min = 0,
    max = 100,
  ) {
    const value = c[key];
    const change = (v: string | boolean | number) => edit({ [key]: v });
    if (typeof value === "boolean")
      return (
        <label>
          <input
            type="checkbox"
            checked={value}
            onChange={() => change(!value)}
          />{" "}
          {label}
        </label>
      );
    const date = type === "datetime-local";
    const shown =
      date && value
        ? new Date(
            Date.parse(String(value)) -
              new Date(String(value)).getTimezoneOffset() * 60000,
          )
            .toISOString()
            .slice(0, 16)
        : String(value);
    return (
      <label>
        {label} {type === "range" && shown}
        {options ? (
          <select value={shown} onChange={(e) => change(e.target.value)}>
            {options.map((v) => (
              <option key={v} value={v}>
                {{ left: "Gauche", right: "Droite", center: "Centre" }[v] || v}
              </option>
            ))}
          </select>
        ) : key === "description" ? (
          <textarea value={shown} onChange={(e) => change(e.target.value)} />
        ) : (
          <input
            type={type}
            min={typeof value === "number" ? min : undefined}
            max={typeof value === "number" ? max : undefined}
            value={shown}
            onChange={(e) => {
              const v = e.target.value;
              change(
                typeof value === "number"
                  ? Number(v)
                  : date && v
                    ? new Date(v).toISOString()
                    : v,
              );
            }}
          />
        )}
      </label>
    );
  }
  const viewport = (
    { "9/16": 360, "9/20": 360, "3/4": 768, "16/9": 1280 } as Record<
      string,
      number
    >
  )[device];
  const align = ["left", "center", "right"];
  function upload(key: "image" | "video") {
    const video = key === "video";
    return (
      <label>
        {video ? "Vidéo MP4 facultative" : "Image PNG, JPEG ou WebP"} · 4 Mo
        <input
          type="file"
          accept={video ? "video/mp4" : "image/png,image/jpeg,image/webp"}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void perform(async () => {
              if (file.size > 4000000) throw Error("4 Mo maximum");
              const { url } = await api("POST", file);
              library([url, ...media]);
              edit({ [key]: url });
            });
          }}
        />
        <select
          value={c[key]}
          onChange={(e) => edit({ [key]: e.target.value })}
        >
          <option value="">Aucun média</option>
          {urls
            .filter((url) => /\.mp4$/i.test(url) === video)
            .map((url) => (
              <option key={url} value={url}>
                {url.split("/").pop()}
              </option>
            ))}
        </select>
      </label>
    );
  }
  return (
    <fieldset className={css.studio} disabled={busy} data-surface={surface.accent}>
      <div className={css.switcher} role="group" aria-label="Type de campagne">
        {channels.map((v) => (
          <button
            type="button"
            key={v}
            data-surface={surfaces[v].accent}
            aria-pressed={v === channel}
            onClick={() => {
              if (v === channel) return;
              tab(v);
              select("");
              search("");
              notice("");
            }}
          >
            <span aria-hidden="true">{surfaces[v].icon}</span>
            <strong>{surfaces[v].label}{isDirty(v) ? " •" : ""}</strong>
            <small>{surfaces[v].description}</small>
          </button>
        ))}
      </div>
      <div className={css.context}>
        <div>
          <p>Campagnes et événements</p>
          <h2>{surface.label}</h2>
          <p>{surface.description}</p>
        </div>
        <button type="button" onClick={() => add()}>＋ {surface.create}</button>
      </div>
      {!decor && <div className={css.settingsRow}>
        {launch && <><label>
          <input
            type="checkbox"
            checked={s.launch}
            onChange={() => patch({ launch: !s.launch })}
          />{" "}
          Diffuser les écrans de lancement
        </label>
        <label>
          Nouvelle session après inactivité (min)
          <input
            type="number"
            min={1}
            max={1440}
            value={s.idle}
            onChange={(e) => patch({ idle: +e.target.value })}
          />
        </label>
        </>}
        {pop && <label>
          Nombre maximum de pop-up par session
          <input
            type="number"
            min={1}
            max={10}
            value={s.limit}
            onChange={(e) => patch({ limit: +e.target.value })}
          />
        </label>}
      </div>}
      {!items.length && (
        <p className={css.empty}>Aucun {pop ? "pop-up" : "bandeau"} configuré. Utilisez « {surface.create} » pour commencer.</p>
      )}
      <div className={css.gallery}>
        {items.map((i) => {
          const a = initial.stats[i.id];
          return (
            <button
              key={i.id}
              aria-pressed={i === c}
              onClick={() => select(i.id)}
            >
              {decor ? (
                <span className={css.headerTile} aria-label={i.theme}>
                  <Decoration c={{ ...i, animated: false }} placement="header" />
                </span>
              ) : (
                i.image && <img alt="" src={i.image} loading="lazy" />
              )}
              <b>{i.name}</b>
              <small>
                {status(i, now)} · priorité {i.priority}
              </small>
              {!decor && (
                <small>
                  {a?.view || 0} vues · {a?.click || 0} clics · {a?.close || 0}{" "}
                  fermetures · CTR{" "}
                  {a?.view ? ((100 * a.click) / a.view).toFixed(1) : 0} %
                </small>
              )}
            </button>
          );
        })}
      </div>
      <div className={css.bar}>
        {c && <button onClick={() => add(c)}>Dupliquer</button>}
        {c && !c.id.startsWith("starter-") && (
          <button
            onClick={() => {
              if (confirm("Retirer cette campagne ?"))
                patch({ items: s.items.filter((i) => i !== c) });
            }}
          >
            Supprimer
          </button>
        )}
        {launch && (
          <button
            onClick={() => {
              if (confirm("Réinitialiser les cinq modèles intégrés ?"))
                patch({
                  launch: true,
                  items: [
                    ...defaults().items,
                    ...s.items.filter((i) => !i.id.startsWith("starter-")),
                  ],
                });
            }}
          >
            Restaurer les modèles
          </button>
        )}
        {decor && (
          <button
            onClick={() =>
              patch({
                items: s.items.map((i) =>
                  i.channel === channel ? { ...i, enabled: false } : i,
                ),
              })
            }
          >
            Désactiver tous les bandeaux
          </button>
        )}
      </div>
      <div className={css.save}>
        {decor && c && (
          <div className={css.visibility}>
            <label>
              <input type="checkbox" checked={c.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />
              Diffuser ce bandeau sur les pages choisies
            </label>
            <span className={css.liveStatus} data-live={Boolean(published?.enabled)}>{published?.enabled
              ? "Enregistré · " + status(published, now)
              : "Non diffusé · inactif ou brouillon"}</span>
          </div>
        )}
        <button type="button" onClick={save} aria-pressed="true" disabled={!isDirty(channel)}>
          {surface.save}
        </button>
        <span role="status">{busy ? "Patientez…" : message || (isDirty(channel) ? "Brouillon non enregistré" : "Aucune modification à enregistrer")}</span>
      </div>
      {c && (
        <div className={css.workspace}>
          <aside key={channel} aria-label={`Aperçu : ${surface.label}`}>
            <h3 className={css.previewTitle}>Aperçu · {surface.label}</h3>
            {!decor && <div className={css.bar}>
              {Object.entries({
                "9/16": "Mobile",
                "9/20": "Long",
                "3/4": "Tablette",
                "16/9": "Ordinateur",
              }).map(([v, label]) => (
                <button type="button" key={v} aria-pressed={device === v} onClick={() => resize(v)}>
                  {label}
                </button>
              ))}
            </div>}
            {decor ? (
              <div className={css.headerPreview}>
                <div className={css.headerNav}>
                  <Decoration c={c} placement="header" />
                  <div className={css.brandRow}>
                    <img width="30" height="30" src="/pwa-96x96.png" alt="" />
                    <b>FORTIA HUB</b><span aria-hidden="true">☰</span>
                  </div>
                  <div className={css.mockSearch}>Rechercher une formation…</div>
                </div>
                <p>Simulation des réglages en cours. Ce décor n’apparaît sur le site qu’après activation et enregistrement, aux dates et sur les pages choisies.</p>
              </div>
            ) : (
              <>
                <div ref={frame} className={css.preview} style={{ aspectRatio: device, maxWidth: device === "16/9" ? 680 : device === "3/4" ? 420 : 300 }}>
                  <div className={css.stage} data-popup={pop} style={{ width: viewport, aspectRatio: device, transform: "scale(" + width / viewport + ")" }}>
                    {pop && <div className={css.mockPage} aria-hidden="true"><b>FORTIA HUB</b><i /><i /><i /></div>}
                    <Creative key={c.id} seconds={c.duration - (Math.floor(now / 1000) % c.duration)} now={now} c={c} move={(x, y) => edit({ x, y })} />
                  </div>
                </div>
                <p className={css.previewHint}>Faites glisser la photo pour ajuster le cadrage.</p>
              </>
            )}
          </aside>
          <div className={css.form} key={channel} aria-label={`Réglages : ${surface.label}`}>
            <h3>{launch ? "Ouverture de l’application" : pop ? "Quand afficher le pop-up" : "Où et quand afficher le bandeau"}</h3>
            {field("name", "Nom interne")}
            {!decor && field("enabled", launch ? "Activer cet écran à l’enregistrement" : "Diffuser ce pop-up à l’enregistrement")}
            {field("start", "Début local", undefined, "datetime-local")}
            {field("end", "Fin locale", undefined, "datetime-local")}
            {field(
              "priority",
              "Priorité (la plus élevée gagne)",
              undefined,
              "number",
              0,
              999,
            )}
            {field("audience", "Public", audiences)}
            {!decor && field("frequency", "Fréquence", frequencies)}
            {!decor && c.frequency === "Intervalle" &&
              field(
                "interval",
                "Intervalle (min)",
                undefined,
                "number",
                1,
                525600,
              )}
            {pop && field("delay", "Délai (s)", undefined, "number", 0, 600)}
            {launch &&
              field("duration", "Durée (s)", undefined, "number", 1, 60)}
            {launch && field("countdown", "Afficher le temps restant sur Passer")}
            {pop && c.end && field("countdown", "Afficher le temps restant avant la fin de l’offre")}
            {field(
              "animated",
              decor ? "Animer le bandeau" : "Transition en fondu",
            )}
            {launch && field("lightSkip", "Bouton Passer clair")}
            {!launch && (
              <>
                <h3>{decor ? "En-têtes à décorer" : "Pages où le pop-up peut s’afficher"}</h3>
                <p className={css.explain}>Sélectionnez au moins une page pour diffuser cette campagne.</p>
                {decor && (
                  <div className={css.full}>
                    <p className={css.explain}>
                      Pages enregistrées : {published?.pages.length
                        ? published.pages.map((path) => pages[path] || path).join(" · ")
                        : "Aucune"}
                    </p>
                    <p className={css.explain}>La guirlande s’affiche sur ces pages, pas sur leurs sous-pages non sélectionnées ni sur les écrans sans en-tête, comme la messagerie.</p>
                  </div>
                )}
                {Object.entries(pages).map(([v, label]) => (
                  <label key={v}>
                    <input
                      type="checkbox"
                      checked={c.pages.includes(v)}
                      onChange={() => edit({ pages: toggle(c.pages, v) })}
                    />{" "}
                    {label}
                  </label>
                ))}
                {decor && (
                  <div className={css.full}>
                    <button type="button" onClick={save} disabled={!isDirty(channel)}>
                      Enregistrer les pages du bandeau
                    </button>
                    <p role="status" className={css.explain}>
                      {busy ? "Enregistrement…" : message || (isDirty(channel) ? "Modifications non enregistrées" : "")}
                    </p>
                  </div>
                )}
              </>
            )}
            <h3>{launch ? "Affiche plein écran" : pop ? "Contenu de la promotion" : "Style du bandeau"}</h3>
            {pop && field("purpose", "Type", purposes)}
            {!decor &&
              field(
                "layout",
                "Modèle",
                launch
                  ? layouts.slice(0, 6)
                  : layouts.slice(4).filter((v) => v !== "Affiche complète"),
              )}
            {(decor || c.layout === "Fêtes") && field("theme", "Thème", themes)}
            {decor && c.theme !== "Normal" && (
              <div className={css.full}>
                <p id="campaign-intensity-label">Intensité de la décoration</p>
                <div className={css.intensity} role="group" aria-labelledby="campaign-intensity-label">
                  {intensityLabels.map((label, i) => (
                    <button type="button" key={label} aria-pressed={c.intensity === i + 1} onClick={() => edit({ intensity: i + 1 })}>{label}</button>
                  ))}
                </div>
              </div>
            )}
            {decor && c.theme === "Normal" && <p className={css.explain}>Le thème Normal n’affiche aucun décor. Choisissez un autre thème pour rendre le bandeau visible.</p>}
            {(!decor || c.theme === "Personnalisé") && (
              <>
                <button
                  onClick={() =>
                    perform(async () =>
                      library((await api("GET", undefined, "?media")).media),
                    )
                  }
                >
                  Charger la médiathèque R2
                </button>
                {upload("image")}
                {launch && upload("video")}
              </>
            )}
            {!decor && (
              <>
                {field("zoom", "Zoom %", undefined, "range", 100, 300)}
                {field("x", "Foyer horizontal", undefined, "range")}
                {field("y", "Foyer vertical", undefined, "range")}
                {field("background", "Fond", undefined, "color")}
                {field("foreground", "Texte", undefined, "color")}
                {field("accent", "Bouton et accents", undefined, "color")}
                {c.layout !== "Affiche complète" && (
                  <>
                    {field("title", "Titre public")}
                    {field("description", "Description")}
                    {field("align", "Alignement", align)}
                    {launch && field("logo", "Logo officiel")}
                  </>
                )}
                {launch &&
                  field(
                    "offset",
                    "Décalage vertical %",
                    undefined,
                    "range",
                    0,
                    60,
                  )}
                <h3>Action principale</h3>
                {field("button", "Afficher le bouton")}
                {c.button && <>{field("label", "Libellé")}
                {field("position", "Position", align)}
                {field("radius", "Arrondi", undefined, "range", 0, 50)}
                {field("size", "Taille", undefined, "range", 12, 22)}
                <label>
                  Destination
                  <select
                    value={c.href}
                    onChange={(e) => edit({ href: e.target.value })}
                  >
                    <option disabled value={c.href}>
                      Choisir une page
                    </option>
                    {Object.entries(pages).map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                    {categories.map((i) => (
                      <option key={i.href} value={i.href}>
                        {i.title}
                      </option>
                    ))}
                  </select>
                </label>
                {field("href", "Lien interne ou HTTPS")}</>}
              </>
            )}
            <h3>{launch ? "Choisir une fiche comme destination" : pop ? "Associer des formations et produits" : "Décorer des fiches précises"}</h3>
            <input
              placeholder="Rechercher dans le catalogue"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className={css.results}>
              {catalog
                .filter(
                  (i) =>
                    i.title.toLowerCase().includes(query.toLowerCase()) ||
                    c.pages.includes(i.href) ||
                    c.links.some((l) => l.href === i.href),
                )
                .map((i) => (
                  <div key={i.href}>
                    <b>
                      {i.href.startsWith("/course") ? "Formation" : "Produit"} ·{" "}
                      {i.title}
                    </b>
                    {!decor && (
                      <button
                        aria-pressed={c.href === i.href}
                        onClick={() => edit({ href: i.href })}
                      >
                        Destination
                      </button>
                    )}
                    {!launch && (
                      <button
                        aria-pressed={c.pages.includes(i.href)}
                        onClick={() => edit({ pages: toggle(c.pages, i.href) })}
                      >
                        Cibler la fiche
                      </button>
                    )}
                    {pop && (
                      <button
                        aria-pressed={c.links.some((l) => l.href === i.href)}
                        onClick={() =>
                          edit({
                            links: c.links.some((l) => l.href === i.href)
                              ? c.links.filter((l) => l.href !== i.href)
                              : [...c.links, i],
                          })
                        }
                      >
                        Associer
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </fieldset>
  );
}
