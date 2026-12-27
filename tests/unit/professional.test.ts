import test from "node:test";
import assert from "node:assert/strict";
import {
  allocation,
  payoutCapacity,
  provenPayoutCapacity,
  saleState,
  holdPrefix,
  validateProductHold,
  courseCommissionState,
} from "../../lib/modules/professional/ledger";
import { payoutGuard } from "../../lib/modules/professional/payout";

test("Ventilation en centimes d’une commission historique sans double compte", () => {
  assert.deepEqual(allocation([0, 0], 0), [0, 0]);
  for (let fee = 0; fee <= 300; fee++) {
    const shares = allocation([100, 100, 100, 0], fee);
    assert.equal(
      shares.reduce((a, b) => a + b, 0),
      fee,
    );
    assert.equal(shares[3], 0);
    assert.ok(shares.every((x) => x >= 0 && x <= 100));
  }
});
test("Échéance exacte, libération anticipée et priorité aux remboursements", () => {
  const hold = { status: "pending" as const, until: 500 };
  const order = { status: "Paye", refunds: [] };
  assert.equal(saleState(hold, order, 499), "pending");
  assert.equal(saleState(hold, order, 500), "available");
  assert.equal(
    saleState({ ...hold, status: "blocked" }, order, 501),
    "blocked",
  );
  const manual = { ...hold, status: "released" as const };
  assert.equal(saleState(manual, order, 0), "available");
  for (const status of ["pending", "succeeded"])
    assert.equal(
      saleState(manual, { ...order, refunds: [{ status }] }),
      "blocked",
    );
  assert.equal(saleState(manual, undefined), "blocked");
  assert.equal(
    saleState(manual, { status: "Rembourse", refunds: [] }),
    "refunded",
  );
  assert.equal(payoutCapacity(30, 20, [{ amount: 20, state: "refunded" }]), 0);
});
test("Retraits réservés sous verrou et revenus indisponibles exclus une seule fois", async () => {
  let locked = false,
    active = true;
  const db = {
    $queryRaw: async (template: TemplateStringsArray, id: string) => {
      assert.match(template.join("?"), /FOR UPDATE/);
      assert.equal(id, "s");
      locked = true;
    },
    store: {
      findUnique: async () => {
        assert.ok(locked);
        return {
          status: active ? "active" : "suspended",
          totalRevenueUsd: "75.89",
        };
      },
    },
    payoutRequest: {
      aggregate: async (query: {where:{status:string}}) => ({ _sum: { amountUsd: query.where.status === "Paye" ? "0.00" : "10.12" } }),
    },
    platformConfig: {
      findMany: async ({
        where,
      }: {
        where: { key: { startsWith: string } };
      }) => {
        assert.equal(where.key.startsWith, holdPrefix("s"));
        return ["blocked", "released", "pending", "released"].map(
          (status, i) => ({
            key: holdPrefix("s") + "item-" + i,
            value: {
              status, storeId: "s", itemId: "item-" + i,
              gross: 1000,
              fee: 100,
              until: Number.MAX_SAFE_INTEGER,
              orderId: String(i),
            },
          }),
        );
      },
    },
    marketplaceOrder: {
      findMany: async () =>
        [0, 1, 2, 3].map((i) => ({
          id: String(i),
          status: i === 3 ? "Rembourse" : "Paye",
            buyerUserId:"buyer", totalMinor:1000, payments:[{status:i===3?"Rembourse":"Valide",provider:"stripe",providerRef:"synthetic-"+i,userId:"buyer",amountMinor:1000,currency:"USD",gatewayResponse:{fortiaPaymentMode:"live"}}],
          currency: "USD",
          items: [{id: "item-" + i, itemType: "product", totalMinor: 1000, metadata: {storeId: "s", professionalFeeMinor: 100}}],
          refunds: [],
        })),
    },
  } as unknown as Parameters<typeof payoutGuard>[0];
  const result = await payoutGuard(db, "s", true);
  assert.equal(result.free, 900); // Only the verified released credit, never historic gross.
  assert.equal(result.available, 0); // An outstanding 10.12 USD reserves this credit.
  assert.equal(result.historicalExcluded,3989);
  assert.equal(result.reconciliationRequired, false);
  active = false;
  assert.equal((await payoutGuard(db, "s", true)).available, 0);
});

test("Les retenues mal formées ou d’une autre boutique ne créent pas de solde", () => {
  const hold = {storeId:"s",itemId:"it",orderId:"o",gross:2000,fee:200,until:123,status:"pending"};
  const key = holdPrefix("s")+"it";
  assert.deepEqual(validateProductHold({key,value:hold},"s"),hold);
  for(const value of [null,{...hold,fee:-100},{...hold,fee:2001},{...hold,storeId:"other"},{...hold,gross:Infinity},{...hold,until:NaN}])
    assert.equal(validateProductHold({key,value},"s"),null);
  assert.equal(validateProductHold({key:holdPrefix("s")+"wrong",value:hold},"s"),null);
  assert.equal(payoutCapacity(5000,0,[{state:"blocked",amount:-1000}]),0);
});
test("Une commission de formation ambiguë ou sans preuve de paiement reste à rapprocher", () => {
  const c = {status:"available",orderId:"o",courseId:"c",order:{status:"Paye",refunds:[]}};
  assert.equal(courseCommissionState(c),"available");
  assert.equal(courseCommissionState(c,true),"reconciliation");
  assert.equal(courseCommissionState({...c,order:null}),"reconciliation");
  assert.equal(courseCommissionState({...c,orderId:null}),"reconciliation");
  assert.equal(courseCommissionState({...c,status:"pending:invalid"}),"reconciliation");
  assert.equal(courseCommissionState({...c,status:"pending:2027-01-01T00:00:00.000Z"}),"pending");
  assert.equal(courseCommissionState({...c,order:{status:"Paye",refunds:[{status:"pending"}]}}),"blocked");
  assert.equal(courseCommissionState({...c,order:{status:"Rembourse",refunds:[]}}),"refunded");
});
test("Une retenue dont le montant ne correspond pas à la ligne de commande bloque le retrait", async () => {
  const db = {
    store: {findUnique: async()=>({status:"active",totalRevenueUsd:"100.00"})},
    payoutRequest: {aggregate:async()=>({_sum:{amountUsd:0}})},
    platformConfig: {findMany:async()=>[{key:holdPrefix("s")+"i",value:{storeId:"s",itemId:"i",orderId:"o",gross:4000,fee:100,until:500,status:"released"}}]},
    marketplaceOrder:{findMany:async()=>[{id:"o",status:"Paye",currency:"USD",items:[{id:"i",itemType:"product",totalMinor:3000,metadata:{storeId:"s",professionalFeeMinor:100}}],refunds:[]}]}
  } as unknown as Parameters<typeof payoutGuard>[0];
  const balance=await payoutGuard(db,"s");
  assert.equal(balance.reconciliationRequired,true);
  assert.equal(balance.free,0);
  assert.equal(balance.available,0);
});

test("Le plafond conserve les soldes historiques sans les compter deux fois", () => {
  const holds=[{amount:3000,state:"available" as const},{amount:1000,state:"pending" as const}];
  assert.equal(provenPayoutCapacity(9000,0,holds),3000);
  assert.equal(provenPayoutCapacity(9000,1500,holds),1500);
  assert.equal(provenPayoutCapacity(9000,3000,holds),0);
  assert.equal(provenPayoutCapacity(1800,0,holds),800);
  assert.equal(provenPayoutCapacity(9000,0,[]),0);
});

import { professionalOwnsStore } from "../../lib/data/professional";
test("Le propriétaire canonique prévaut et le courriel legacy vide est refusé",()=>{const user={id:"u",email:"a@example.invalid"};assert.ok(professionalOwnsStore({vendorId:"u",ownerEmail:"other@example.invalid"},user));assert.equal(professionalOwnsStore({vendorId:"other",ownerEmail:user.email},user),false);assert.ok(professionalOwnsStore({vendorId:null,ownerEmail:" A@example.invalid "},user));assert.equal(professionalOwnsStore({vendorId:null,ownerEmail:" "},{id:"u",email:""}),false);assert.equal(professionalOwnsStore({vendorId:"",ownerEmail:user.email},user),false);});
