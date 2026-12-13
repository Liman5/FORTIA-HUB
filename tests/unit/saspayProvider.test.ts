import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { PaymentError } from "../../lib/modules/payments/types";
import { saspayProvider } from "../../lib/modules/payments/providers/saspay";

const SECRET = "test-webhook-secret";
process.env.SASPAY_SECRET_KEY = "sk_test_unit";
process.env.SASPAY_WEBHOOK_SECRET = SECRET;
process.env.SASPAY_WEBHOOK_TOLERANCE_SECONDS = "300";

function headers(timestamp: string, signature: string, event = "transaction.success") {
  return new Headers({
    "x-webhook-timestamp": timestamp,
    "x-webhook-signature": signature,
    "x-webhook-event": event,
  });
}

function sign(timestamp: string, body: string) {
  return createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
}

function nowSeconds() {
  return String(Math.floor(Date.now() / 1000));
}

test("saspay : webhook signé accepté et événement mappé", async () => {
  const body = JSON.stringify({
    event: "transaction.success",
    data: {
      id: "txn-123",
      reference: "TXN-2026-000001",
      amount: "25.00",
      currency: "USD",
      status: "SUCCESS",
      metadata: { paymentId: "pay-1" },
    },
  });
  const timestamp = nowSeconds();
  const event = await saspayProvider.verifyWebhook(body, headers(timestamp, sign(timestamp, body)));
  assert.equal(event.type, "payment_succeeded");
  assert.equal(event.eventId, "transaction.success:txn-123");
  assert.equal(event.amountMinor, 2500);
  assert.equal(event.currency, "USD");
  assert.equal(event.paymentId, "pay-1");
});

test("saspay : signature invalide refusée (403)", async () => {
  const body = JSON.stringify({ event: "transaction.success", data: { id: "txn-1" } });
  const timestamp = nowSeconds();
  await assert.rejects(
    () => saspayProvider.verifyWebhook(body, headers(timestamp, "deadbeef")),
    (error: unknown) =>
      error instanceof PaymentError &&
      error.status === 403 &&
      error.code === "INVALID_SIGNATURE"
  );
});

test("saspay : horodatage expiré refusé (403)", async () => {
  const body = JSON.stringify({ event: "transaction.success", data: { id: "txn-2" } });
  const timestamp = String(Math.floor(Date.now() / 1000) - 3600);
  await assert.rejects(
    () => saspayProvider.verifyWebhook(body, headers(timestamp, sign(timestamp, body))),
    (error: unknown) =>
      error instanceof PaymentError &&
      error.status === 403 &&
      error.code === "STALE_TIMESTAMP"
  );
});

test("saspay : en-têtes de signature manquants refusés (400)", async () => {
  const body = JSON.stringify({ event: "webhook.test", data: {} });
  await assert.rejects(
    () => saspayProvider.verifyWebhook(body, new Headers()),
    (error: unknown) =>
      error instanceof PaymentError &&
      error.status === 400 &&
      error.code === "MISSING_SIGNATURE_HEADERS"
  );
});
