import assert from "node:assert/strict";
import { test } from "node:test";
import { professionalSection, professionalRows, professionalCanWithdraw } from "../../lib/data/professionalWorkspace";
import type { LedgerRow, ProData } from "../../lib/data/professional";
test("one workspace resolves legacy tabs to one dashboard, settings or separate wallet", () => {
  assert.equal(professionalSection("stats"), "home");
  assert.equal(professionalSection("new"), "products");
  assert.equal(professionalSection("shop"), "settings");
  assert.equal(professionalSection("withdraw"), "wallet");
  assert.equal(professionalSection("wallet"), "wallet");
  assert.equal(professionalSection("courses"), "courses");
  assert.equal(professionalSection("unexpected"), "home");
});
test("global and targeted views use the same rows without mixing payouts or categories", () => {
  const make = (id: string, kind: LedgerRow["kind"], nature: LedgerRow["nature"]): LedgerRow => ({ id, kind, nature, ref:id, state:"available", title:id, at:"2026-01-01", gross:100, fee:10, net:90 });
  const rows = [make("p", "product", "sale"), make("c", "course", "sale"), make("w", "product", "payout")];
  assert.deepEqual(professionalRows(rows,"",false).map(r=>r.id), ["p","c"]);
  assert.deepEqual(professionalRows(rows,"product",false).map(r=>r.id), ["p"]);
  assert.deepEqual(professionalRows(rows,"course",false).map(r=>r.id), ["c"]);
  assert.deepEqual(professionalRows(rows,"",true).map(r=>r.id), ["p","c","w"]);
});
test("withdrawal UI cannot target an unknown, inactive or unproven store", () => {
  const base = { kyc:true, stores:[{ id:"own", status:"active", available:2000, reconciliationRequired:false }] } as ProData;
  assert.equal(professionalCanWithdraw(base,"own"),true);
  assert.equal(professionalCanWithdraw(base,undefined),false);
  assert.equal(professionalCanWithdraw(base,"other"),false);
  assert.equal(professionalCanWithdraw({...base,kyc:false},"own"),false);
  for (const s of [{status:"pending"},{available:1999},{reconciliationRequired:true},{available:2000.1}]) assert.equal(professionalCanWithdraw({...base, stores:[{...base.stores[0],...s}]},"own"),false);
});

import {hasWallet,walletLabel} from "../../lib/data/professionalWorkspace";
test("Portefeuille limité aux activités professionnelles, consultable après suspension",()=>{
  assert.equal(hasWallet([],[],0),false);
  assert.equal(hasWallet([{status:"pending"}],[],0),false);
  assert.equal(hasWallet([],[{status:"suspended"}],0),true);
  assert.equal(hasWallet([{status:"active"}],[],0),true);
  assert.equal(walletLabel("fr"),"Portefeuille");
  assert.equal(walletLabel("en"),"Wallet");
});
