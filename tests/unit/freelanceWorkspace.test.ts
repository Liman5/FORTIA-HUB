import test from "node:test";
import assert from "node:assert/strict";
import { canManageFreelance, isPublicFreelance, publicFreelanceScope } from "../../lib/data/freelanceWorkspace";

const approved = { isActive: true, accountType: "freelance", kycStatus: "approuve", badge: "green" };

test("l’espace freelance exige un compte actif avec une identité approuvée", () => {
  assert.equal(canManageFreelance(null, false), false);
  assert.equal(canManageFreelance(approved, false), true);
  assert.equal(canManageFreelance({ ...approved, isActive: false }, true), false);
  for (const state of ["non_soumis", "en_attente", "rejete"]) {
    assert.equal(canManageFreelance({ ...approved, kycStatus: state }, true), false);
  }
});

test("un profil existant ou une validation freelance historique conserve l’accès", () => {
  assert.equal(canManageFreelance({ ...approved, accountType: "buyer", badge: "none" }, true), true);
  assert.equal(canManageFreelance({ ...approved, accountType: "buyer" }, false), true);
  assert.equal(canManageFreelance({ ...approved, accountType: "buyer", badge: "none" }, false), false);
  assert.equal(canManageFreelance({ ...approved, accountType: "enterprise", badge: "gold" }, false), false);
  assert.equal(canManageFreelance({ ...approved, accountType: "admin" }, false), false);
});

test("l’annuaire et sa requête publique excluent les fiches masquées ou sans droit", () => {
  assert.equal(isPublicFreelance({ kycVerified: true }), false);
  assert.equal(isPublicFreelance({ isVisible: false, canSellServices: true }), false);
  assert.equal(isPublicFreelance({ isVisible: true, kycVerified: false, canSellServices: false }), false);
  assert.equal(isPublicFreelance({ isVisible: true, kycVerified: true }), true);
  assert.equal(isPublicFreelance({ isVisible: true, canSellServices: true }), true);
  assert.deepEqual(publicFreelanceScope, { isVisible: true, OR: [{ kycVerified: true }, { canSellServices: true }] });
});
