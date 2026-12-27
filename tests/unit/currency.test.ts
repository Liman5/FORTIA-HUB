import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_CFA_RATE,
  DISPLAY_CURRENCIES,
  convertDisplayUsd,
  normalizeDisplayCurrency,
  formatFcfa,
  formatDisplayUsd,
  formatDisplayXof,
  formatDisplayPrice,
  formatGatewayAmount,
  formatPricePair,
  resolveMoneyConfig,
  usdToFcfa,
} from "../../lib/data/currency";

/** Normalise les espaces insécables produits par toLocaleString("fr-FR"). */
const norm = (value: string) => value.replace(/[\s\u00a0\u202f]/g, " ");

test("le FCFA est la monnaie principale affichée", () => {
  assert.equal(norm(formatFcfa(25)), "15 000 FCFA");
  assert.equal(norm(formatFcfa(49.9, 600)), "29 940 FCFA");
  assert.equal(formatFcfa(0), "Gratuit");
});

test("le taux configuré pilote l'affichage, jamais les montants en base", () => {
  assert.equal(usdToFcfa(10), 6000);
  assert.equal(usdToFcfa(10, 655), 6550);
});

test("configuration par défaut : FCFA seul, USD désactivé", () => {
  assert.equal(DEFAULT_CFA_RATE, 600);
  const config = resolveMoneyConfig(undefined);
  assert.deepEqual(config, { rate: 600, showSecondaryUsd: false });
});

test("un taux invalide retombe sur la valeur par défaut", () => {
  assert.equal(resolveMoneyConfig({ fcfaRate: 0 }).rate, 600);
  assert.equal(resolveMoneyConfig({ fcfaRate: -5 }).rate, 600);
  assert.equal(resolveMoneyConfig({ fcfaRate: "abc" as unknown as number }).rate, 600);
});

test("l'équivalent USD n'apparaît que s'il est activé", () => {
  const disabled = formatPricePair(25, { rate: 600, showSecondaryUsd: false });
  assert.equal(norm(disabled.primary), "15 000 FCFA");
  assert.equal(disabled.secondary, undefined);

  const enabled = formatPricePair(25, { rate: 600, showSecondaryUsd: true });
  assert.equal(norm(enabled.primary), "15 000 FCFA");
  assert.equal(norm(enabled.secondary || ""), "≈ 25,00 USD");
});

test("aucun équivalent USD sur un produit gratuit", () => {
  const pair = formatPricePair(0, { rate: 600, showSecondaryUsd: true });
  assert.equal(pair.primary, "Gratuit");
  assert.equal(pair.secondary, undefined);
});

test("le montant fournisseur distingue le XOF entier et les centimes USD", () => {
  assert.equal(norm(formatGatewayAmount(1250, "XOF")), "1 250 FCFA");
  assert.match(norm(formatGatewayAmount(1250, "USD")), /^12,50 /);
});

test("une préférence USD ne modifie pas le prix source ni ne produit de deuxième conversion", () => {
  const usd = { rate: 625, showSecondaryUsd: true, displayCurrency: "USD" as const };
  const xof = { ...usd, displayCurrency: "XOF" as const };
  const original = 2_400.25;
  assert.equal(norm(formatDisplayUsd(original, xof)), "1 500 156 FCFA");
  assert.equal(norm(formatDisplayUsd(original, usd)), "2 400,25 USD");
  assert.equal(formatDisplayUsd(0, xof), "0 FCFA");
  assert.equal(norm(formatDisplayUsd(-2, xof)), "-1 250 FCFA");
  assert.equal(norm(formatDisplayXof(1_500_000, xof)), "1 500 000 FCFA");
  assert.equal(norm(formatDisplayXof(1_500_000, usd)), "2 400,00 USD");
  assert.equal(formatDisplayPrice(0, usd), "Gratuit");
  assert.deepEqual(formatPricePair(original, usd), { primary: formatDisplayUsd(original, usd) });
  assert.equal(norm(formatGatewayAmount(1_500_000, "XOF")), "1 500 000 FCFA");
  assert.equal(original, 2_400.25);
});
test("les sept devises de profil sont valides, dont NGN",()=>{
  assert.deepEqual(DISPLAY_CURRENCIES.map(c=>c.code),["XOF","USD","EUR","NGN","GBP","CAD","CNY"]);
  for(const c of DISPLAY_CURRENCIES)assert.equal(normalizeDisplayCurrency(c.code),c.code);
  for(const invalid of [null,undefined,"","DOGE","NGN<script>",{}])assert.equal(normalizeDisplayCurrency(invalid),"XOF");
});
test("les taux datés sont seulement des approximations affichées",()=>{
  const base={rate:625,showSecondaryUsd:true};
  for(const c of ["EUR","GBP","CAD","CNY","NGN"] as const){
    const config={...base,displayCurrency:c};
    assert.ok(Number.isFinite(convertDisplayUsd(25,config)));
    assert.match(formatDisplayUsd(25,config),new RegExp("^≈ .* "+c+"$"));
    assert.equal(formatDisplayXof(15625,config),formatDisplayUsd(25,config));
    assert.equal(formatDisplayPrice(0,config),"Gratuit");
  }
  assert.equal(norm(formatDisplayUsd(1,{...base,displayCurrency:"NGN"})),"≈ 1 397,46 NGN");
  assert.equal(norm(formatDisplayUsd(100,{...base,displayCurrency:"EUR"})),"≈ 93,50 EUR");
  assert.equal(norm(formatGatewayAmount(139746,"NGN")), "1 397,46 NGN");
});
