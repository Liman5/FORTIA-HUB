"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ChartNoAxesCombined,
  LayoutDashboard,
  Store,
  BookOpen,
  HardDrive,
  Wallet,
  Users,
  ShoppingBag,
  Settings2,
  MessageSquare,
  TicketPercent,
  Plus,
  ArrowUpRight,
  Clock,
  ReceiptText,
  GraduationCap,
  Hourglass,
  ShieldCheck,
  FolderOpen,
} from "lucide-react";
import { useAuth } from "@/lib/store/domains/contexts";
import {
  saleLabels,
  type LedgerRow,
  type ProData,
} from "@/lib/data/professional";
import s from "./Professional.module.css";
import { formatDisplayUsd } from "@/lib/data/currency";
import { useDisplayCurrency } from "@/lib/store/useDisplayCurrency";
const Instructor = dynamic(() =>
  import("@/components/pages/InstructorPage").then((m) => m.InstructorPage),
);
const Vendor = dynamic(() =>
  import("@/components/pages/VendorPage").then((m) => m.VendorPage),
);
const tabs = [
  ["home", "Tableau de bord", LayoutDashboard],
  ["products", "Mes produits numériques", Store],
  ["courses", "Mes formations", BookOpen],
  ["drafts", "Mes brouillons", FolderOpen],
  ["sales", "Ventes et commandes", ReceiptText],
  ["students", "Clients et apprenants", Users],
  ["messages", "Messagerie", MessageSquare],
  ["promotions", "Promotions", TicketPercent],
  ["wallet", "Mon portefeuille", Wallet],
  ["stats", "Statistiques", ChartNoAxesCombined],
  ["storage", "Mon stockage", HardDrive],
  ["settings", "Paramètres professionnels", Settings2],
] as const;
function href(t: string) {
  return t === "messages"
    ? "/messages"
    : t === "wallet"
      ? "/professional/wallet"
      : "/professional?tab=" + t;
}
export function Professional({ tab, storeId }: { tab: string; storeId?:string }) {
  const { isUserLoggedIn, userProfile, sessionChecking } = useAuth();
  const [snapshot, set] = useState<{ owner: string; payload: ProData }>(),
    [error, report] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const owner = isUserLoggedIn ? userProfile?.id : "";
  const data =
    owner && snapshot?.owner === owner ? snapshot.payload : undefined;
  useEffect(() => {
    if (!owner) return;
    const c = new AbortController();
    function load() {
      fetch("/api/professional", { cache: "no-store", signal: c.signal })
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((v) => {
          if (!c.signal.aborted) {
            set({ owner: owner!, payload: v });
            report(false);
          }
        })
        .catch(() => {
          if (!c.signal.aborted) report(true);
        });
    }
    load();
    window.addEventListener("fortia:wallet", load);
    window.addEventListener("focus", load);
    return () => {
      c.abort();
      window.removeEventListener("fortia:wallet", load);
      window.removeEventListener("focus", load);
    };
  }, [owner]);
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && nav.current)
      nav.current.scrollLeft = el.offsetLeft - nav.current.offsetLeft - 8;
  }, [tab, data]);
  if (!owner || !data || error || sessionChecking)
    return (
      <div className={s.scope}>
        <section className={s.panel}>
          <h2>Mon espace professionnel</h2>
          {sessionChecking ? (
            "Chargement…"
          ) : !owner ? (
            <Link href="/login" className={s.pill}>
              Se connecter
            </Link>
          ) : error ? (
            <button className={s.pill} onClick={() => location.reload()}>
              Actualiser les données professionnelles
            </button>
          ) : (
            "Chargement de vos activités…"
          )}
        </section>
      </div>
    );
  const activeStore = data.stores.find((x) => x.status === "active" && (!storeId || x.id === storeId));
  const canTeach = data.centers.some((x) => x.status === "active");
  const current =
    tab === "new" || tab === "shop"
      ? "products"
      : tab === "withdraw"
        ? "wallet"
        : tab;
  return (
    <div className={s.scope}>
      <Link className={s.pill} href="/member">
        <ArrowLeft size={16} /> Mon compte
      </Link>
      <header className={s.hero}>
        <div>
          <small>FORTIA HUB · {data.name}</small>
          <h1>
            {tab === "wallet" ? "FORTIA WALLET" : "Mon espace professionnel"}
          </h1>
        </div>
        <div className={s.actions}>
          <Link href={href(activeStore ? "new" : "products")}>
            <Plus size={16} />
            Ajouter un produit numérique
          </Link>
          <Link href={canTeach ? "/instructor/studio" : href("courses")}>
            <Plus size={16} />
            Créer une formation
          </Link>
        </div>
      </header>
      <div className={s.frame}>
        <nav ref={nav} className={s.nav} aria-label="Gestion professionnelle">
          {tabs.map(([id, name, Icon]) => (
            <Link
              key={id}
              href={href(id)}
              aria-current={current === id ? "page" : undefined}
            >
              <Icon size={16} />
              {name}
            </Link>
          ))}
        </nav>
        <div className={s.stack}>
          {["home", "stats", "sales", "wallet"].includes(tab) && (
            <Financial data={data} tab={tab} />
          )}
          {tab==="wallet"&&data.simulation&&<section className={s.panel}>
            <h2>Bac à sable du compte — Simulation uniquement</h2>
            <p>Solde et mouvements fictifs, activés par l’administration. Aucun montant n’est retirable ni ajouté au portefeuille réel ci-dessus.</p>
            <div className={s.metrics}>{([["Disponible de test",data.simulation.available],["Retenue de test",data.simulation.held],["Bloqué de test",data.simulation.blocked],["Retraits fictifs en attente",data.simulation.payoutPending]] as [string,number][]).map(([label,v])=><div key={label} className={s.metric}><span>{label}</span><strong>{v.toLocaleString("fr-FR")} FCFA fictifs</strong></div>)}</div>
          </section>}
          {tab === "students" && (
            <section className={s.panel}>
              <h2>Clients et apprenants</h2>
              <p>
                {
                  new Set(
                    data.rows
                      .filter(
                        (r) =>
                          r.nature === "sale" &&
                          r.kind === "product" &&
                          r.customer,
                      )
                      .map((r) => r.customer),
                  ).size
                }{" "}
                clients identifiés · {data.counts.students} apprenants inscrits
              </p>
              <Link className={s.pill} href="/messages">
                Voir les échanges privés
              </Link>
            </section>
          )}
          {tab === "settings" && (
            <section className={s.panel}>
              <h2>{data.name}</h2>
              <p>
                {data.kyc
                  ? "Identité vérifiée pour les deux activités"
                  : "Vérification du compte requise"}
              </p>
              <div className={s.row}>
                <Link className={s.pill} href="/settings">
                  Identité et compte
                </Link>
                <Link className={s.pill} href={href("shop")}>
                  Ma boutique
                </Link>
                <Link className={s.pill} href={href("courses")}>
                  Mon centre
                </Link>
              </div>
            </section>
          )}
          {tab === "storage" && <Storage data={data} />}
          {tab === "promotions" && (
            <section className={s.panel}>
              <h2>Promotions</h2>
              <p>
                Modifiez le prix de vente et le prix de référence dans la fiche
                du produit.
              </p>
            </section>
          )}
          {["courses", "drafts", "students", "storage"].includes(tab) && (
            <Instructor />
          )}
          {["products", "promotions", "new", "shop", "withdraw"].includes(
            tab,
          ) && <Vendor section={tab} storeId={activeStore?.id || (tab === "withdraw" ? storeId || "unavailable" : undefined)} available={activeStore?.available || 0} />}
        </div>
      </div>
    </div>
  );
}
export function Storage({ data }: { data: ProData }) {
  const { capacity, used, products, retained, files } = data.storage;
  const fmt = (n: number) =>
    n > 1024 ** 3
      ? (n / 1024 ** 3).toFixed(2) + " Go"
      : (n / 1048576).toFixed(2) + " Mo";
  return (
    <section className={s.panel}>
      <h2>Stockage professionnel</h2>
      <strong>
        {fmt(used)} / {fmt(capacity)} · Formations
      </strong>
      <progress max={capacity || 1} value={used} />
      <p>
        Disponible pour vos formations · {fmt(Math.max(0, capacity - used))}
      </p>
      <p>Produits numériques inventoriés · {fmt(products)}</p>
      <p>Supports de cours retirés avec inscriptions · {fmt(retained)}</p>
      <small>
        {files} fichiers répertoriés. Les volumes hors inventaire restent à
        rapprocher. Les fichiers de produits ne diminuent pas le quota des
        formations.
      </small>
    </section>
  );
}
export function Financial({
  data,
  tab,
  admin,
}: {
  data: ProData;
  tab: string;
  admin?: (r: LedgerRow, action: string) => void;
}) {
  const {currency:displayCurrency}=useDisplayCurrency();
  const [kind, filter] = useState(""),
    [days, period] = useState(0),
    [state, status] = useState(""),
    [nature, op] = useState(""),
    [limit, more] = useState(20);
  const rows = data.rows.filter((r) => !kind || r.kind === kind);
  const tx = rows.filter(
    (r) =>
      (!days || Date.parse(r.at) > Date.now() - days * 86400000) &&
      (!state || r.state === state) &&
      (!nature || nature === r.nature),
  );
  const sales = rows.filter((r) => r.nature === "sale" && r.state !== "reconciliation");
  const unresolved = rows.filter(r => r.state === "reconciliation").length;
  const sum = (rs: LedgerRow[], field: "gross" | "net" | "fee" = "net") =>
    rs.reduce((n, r) => n + r[field], 0);
  const cash = (n: number) => formatDisplayUsd(n/100,{rate:data.rate,showSecondaryUsd:false,displayCurrency});
  const available =
    kind === "course" ? 0 : data.stores.reduce((n, r) => n + r.available, 0);
  const cards = [
    ["Chiffre d’affaires brut", cash(sum(sales, "gross")), ChartNoAxesCombined],
    ["Revenus nets", cash(sum(sales)), Wallet],
    ["Disponible au retrait", kind === "course" ? "Non ouvert" : cash(available), ShieldCheck],
    [
      "En attente",
      cash(sum(sales.filter((r) => r.state === "pending"))),
      Hourglass,
    ],
    ...(tab === "wallet"
      ? [
          ["Commissions", cash(sum(sales, "fee")), ReceiptText],
          [
            "Bloqué",
            cash(sum(sales.filter((r) => r.state === "blocked"))),
            Clock,
          ],
          [
            "Retraits en cours",
            cash(
              sum(
                rows.filter(
                  (r) => r.nature === "payout" && r.state === "pending",
                ),
              ),
            ),
            Clock,
          ],
          [
            "Retraits effectués",
            cash(
              sum(
                rows.filter((r) => r.nature === "payout" && r.state === "paid"),
              ),
            ),
            ArrowUpRight,
          ],
          [
            "Remboursements bruts",
            cash(
              sum(
                rows.filter((r) => r.nature === "refund" && r.state !== "reconciliation"),
                "gross",
              ),
            ),
            ReceiptText,
          ],
          [
            "Cours libérés (non retirables)",
            cash(
              sum(
                sales.filter(
                  (r) => r.kind === "course" && r.state === "available",
                ),
              ),
            ),
            GraduationCap,
          ],
        ]
      : [
          ["Ventes", sales.length, ShoppingBag],
          [
            "Clients identifiés",
            new Set(sales.filter((r) => r.customer).map((r) => r.customer))
              .size,
            Users,
          ],
          ...(kind === "course"
            ? []
            : [["Produits numériques", data.counts.product, Store]]),
          ...(kind === "product"
            ? []
            : [
                ["Formations", data.counts.course, BookOpen],
                ["Apprenants", data.counts.students, GraduationCap],
              ]),
        ]),
  ] as [string, string | number, typeof Store][];
  const months = Array.from({ length: 6 }, (_, i) => {
    const now = new Date(),
      d = new Date(now.getFullYear(), now.getMonth() + i - 5, 1);
    const inMonth = sales.filter(
      (r) =>
        new Date(r.at).getMonth() === d.getMonth() &&
        new Date(r.at).getFullYear() === d.getFullYear(),
    );
    return {
      label: d.toLocaleDateString("fr-FR", { month: "short" }),
      parts: ["product", "course"].map((k) =>
        sum(inMonth.filter((r) => r.kind === k)),
      ),
    };
  });
  const max = Math.max(1, ...months.flatMap((m) => m.parts));
  return (
    <div className={s.stack}>
      <div className={s.filter}>
        {[
          ["", "Tout"],
          ["product", "Produits numériques"],
          ["course", "Formations"],
        ].map(([v, title]) => (
          <button key={v} aria-pressed={kind === v} onClick={() => filter(v)}>
            {title}
          </button>
        ))}
      </div>
      <div className={s.metrics}>
        {cards.map(([title, v, Icon]) => (
          <div key={title} className={s.metric}>
            <i>
              <Icon size={19} />
            </i>
            <span>{title}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      {tab === "wallet" && (
        <section className={s.panel}>
          <p>
            Les deux activités partagent ce portefeuille consultatif. Les retraits sont ouverts pour les boutiques actives uniquement, après déduction des retenues et demandes en cours. Les commissions de formation libérées ne sont pas encore retirables, dans l’attente d’un rapprochement comptable et d’un circuit de retrait validé. Les écritures hors USD sans preuve de conversion, remboursements partiels et frais externes non communiqués ne sont pas ventilés.
          </p>
          {kind !== "course" && data.stores.map(store => (
            <div key={store.id} className={s.row}>
              <p>{store.name} · {store.reconciliationRequired ? "Retrait suspendu : retenues à rapprocher" : cash(store.available)}</p>
              {store.historicalExcluded > 0 && <small>{cash(store.historicalExcluded)} hors plafond de retrait prouvé : le solde existant est conservé, un rapprochement comptable est requis.</small>}
              {!admin && data.kyc && store.status === "active" && !store.reconciliationRequired && store.available >= 2000 && (
                <Link className={s.pill} href={href("withdraw") + "&store=" + encodeURIComponent(store.id)}>
                  Demander un retrait <ArrowUpRight size={16} />
                </Link>
              )}
            </div>
          ))}
        </section>
      )}
      {tab !== "sales" && (
        <section className={s.panel}>
          <h2>Revenus nets · 6 mois</h2>
          <div className={s.row}>
            <span className={s.legend}>Produits numériques</span>
            <span className={s.legend}>Formations</span>
          </div>
          <div className={s.chart}>
            {months.map((m) => (
              <div key={m.label}>
                <section>
                  {m.parts.map((n, i) => (
                    <i
                      key={i}
                      title={cash(n)}
                      style={{ height: (100 * n) / max + "%" }}
                    />
                  ))}
                </section>
                <small>{m.label}</small>
              </div>
            ))}
          </div>
          <details>
            <summary>Montants mensuels</summary>
            {months.map((m) => (
              <p key={m.label}>
                {m.label} · {m.parts.map(cash).join(" / ")}
              </p>
            ))}
          </details>
        </section>
      )}
      <section className={s.panel}>
        <h2>
          {tab === "home"
            ? "Dernières opérations"
            : "Historique des opérations"}
        </h2>
        <div className={s.row}>
          <label>
            Période
            <select value={days} onChange={(e) => period(+e.target.value)}>
              {[0, 7, 30, 90, 365].map((d) => (
                <option value={d} key={d}>
                  {d ? d + " jours" : "Tout"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Statut
            <select value={state} onChange={(e) => status(e.target.value)}>
              <option value="">Tous</option>
              {Object.entries(saleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Opération
            <select value={nature} onChange={(e) => op(e.target.value)}>
              <option value="">Toutes</option>
              <option value="sale">Vente</option>
              <option value="payout">Retrait</option>
              <option value="refund">Remboursement</option>
            </select>
          </label>
        </div>
        {unresolved > 0 && <p role="status">{unresolved} écriture(s) à rapprocher sont affichées dans l’historique et exclues des totaux pour éviter les doubles comptes.</p>}
        {!tx.length && <p>Aucune opération pour ces critères.</p>}
        {tx.slice(0, tab === "home" ? 5 : limit).map((r) => (
          <details key={r.id}>
            <summary>
              <span>
                {r.title}
                <small>
                  {new Date(r.at).toLocaleDateString("fr-FR")} ·{" "}
                  {r.kind === "course" ? "Formation" : "Produit"}
                </small>
              </span>
              <span>
                {cash(r.net)}
                <small>{saleLabels[r.state]}</small>
              </span>
            </summary>
            <p>
              {r.ref} · {r.id}
            </p>
            <p>
              {new Date(r.at).toLocaleString("fr-FR")} · Net{" "}
              {(r.net / 100).toFixed(2)} USD
            </p>
            {r.nature !== "payout" && (
              <p>
                Brut {cash(r.gross)} · Commission {cash(r.fee)}
              </p>
            )}
            {r.state === "pending" && r.until && (
              <p>
                Disponibilité prévue le{" "}
                {new Date(r.until).toLocaleString("fr-FR")}
              </p>
            )}
            {admin &&
              r.kind === "product" &&
              r.until &&
              r.nature === "sale" &&
              !data.stores.find(store => store.id === r.store)?.reconciliationRequired && (
                <div className={s.row}>
                  <button
                    className={s.pill}
                    onClick={() => admin(r, "blocked")}
                  >
                    Bloquer
                  </button>
                  <button
                    className={s.pill}
                    onClick={() => admin(r, "released")}
                  >
                    Libérer
                  </button>
                </div>
              )}
          </details>
        ))}
        {tab === "home" ? (
          <Link className={s.pill} href={href("wallet")}>
            Voir FORTIA WALLET
          </Link>
        ) : (
          tx.length > limit && (
            <button className={s.pill} onClick={() => more(limit + 20)}>
              Afficher la suite
            </button>
          )
        )}
      </section>
    </div>
  );
}
