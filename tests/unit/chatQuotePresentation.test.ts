import { strict as assert } from "node:assert";
import { test } from "node:test";
import { canPayChatQuote, quoteDraftAmounts, quoteMoney, quoteNames, quoteStatus } from "../../components/messaging/quotePresentation";

test("quote preview matches server rounding and currency", () => {
  assert.deepEqual(quoteDraftAmounts(19.99, 15), { originalMinor: 1999, finalMinor: 1699, currency: "USD" });
  assert.equal(quoteDraftAmounts(12.51, 50).finalMinor, 626);
  assert.equal(quoteDraftAmounts(10, 100).finalMinor, 100);
  assert.match(quoteMoney(2500, "XOF"), /2\s?500/u);
  assert.match(quoteMoney(2500, "USD"), /25,00/u);
});

test("only a recipient can initiate payment for a pending quote", () => {
  assert.equal(canPayChatQuote("pending", false), true);
  assert.equal(canPayChatQuote("pending", true), false);
  for (const status of ["draft", "ordered", "paid", "cancelled", "unknown"]) {
    assert.equal(canPayChatQuote(status, false), false);
  }
  assert.equal(quoteStatus("paid").mood, "good");
  assert.equal(quoteStatus("proto").mood, "neutral");
});

test("quote parties follow message direction without invented names", () => {
  assert.deepEqual(quoteNames(true, " Émetteur ", "Client"), { sender: "Émetteur", recipient: "Client" });
  assert.deepEqual(quoteNames(false, "Client", "Émetteur"), { sender: "Émetteur", recipient: "Client" });
  assert.deepEqual(quoteNames(false, " ", undefined), { sender: "Professionnel", recipient: "Vous" });
});
