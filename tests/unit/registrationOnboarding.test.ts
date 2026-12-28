import {test} from "node:test";
import assert from "node:assert/strict";
import {onboardingIntents,onboardingSources,onboardingKey} from "../../lib/data/registrationOnboarding";
import {isSensitivePlatformConfigKey,pickPublicPlatformConfig} from "../../lib/server/publicPlatformConfig";

test("intent and source choices have no account roles or private identifiers",()=>{
  assert.deepEqual([...onboardingIntents],["client","seller"]);
  assert.equal(new Set(onboardingSources).size,onboardingSources.length);
  assert.ok(onboardingSources.includes("tiktok"));
  assert.ok(onboardingSources.includes("whatsapp"));
});

test("onboarding responses are private and excluded from public configuration",()=>{
  const key=onboardingKey("fixture-id");
  assert.equal(key,"private:onboarding:fixture-id");
  assert.equal(isSensitivePlatformConfigKey(key),true);
  assert.deepEqual(pickPublicPlatformConfig([{key,value:{intent:"seller"}}]),[]);
});
