import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeRegistrationPhone, parseRegistrationPhoneEntry, registrationCountryOptions, registrationPhoneCountry} from "../../lib/data/registrationPhone";

test("registration accepts a valid plan-specific Togo phone and canonicalizes the number",()=>{
  assert.equal(normalizeRegistrationPhone("+228 90 12 34 56"),"+22890123456");
  assert.equal(normalizeRegistrationPhone("00228 90 12 34 56"),"+22890123456");
  assert.equal(parseRegistrationPhoneEntry("90 12 34 56","TG").normalized,"+22890123456");
  assert.equal(parseRegistrationPhoneEntry("06 12 34 56 78","FR").normalized,"+33612345678");
});
test("registration rejects absent, impossible, prose, extension, malformed and nongeographic values",()=>{
  for(const value of [null,undefined,"","90123456","+228999","+22812345678","+0000000000","+22890123456 ext 123","Call +22890123456","+22890x123456","+80012345678","+228901234560000000000000"]){
    assert.equal(normalizeRegistrationPhone(value),null,String(value));
  }
  assert.equal(parseRegistrationPhoneEntry("1234","TG").normalized,null);
});
test("international paste switches country and preserves correct leading national zero",()=>{
  const pasted=parseRegistrationPhoneEntry("+33 6 12 34 56 78","TG");
  assert.equal(pasted.country,"FR");
  assert.equal(pasted.normalized,"+33612345678");
  assert.equal(parseRegistrationPhoneEntry(pasted.national,pasted.country).normalized,pasted.normalized);
});
test("country selector covers countries and shared calling codes, with localized labels",()=>{
  const countries=registrationCountryOptions();
  assert.ok(countries.length>200);
  assert.equal(countries.find(c=>c.country==="TG")?.name,"Togo");
  assert.equal(countries.find(c=>c.country==="TG")?.code,"+228");
  assert.equal(countries.find(c=>c.country==="CA")?.code,"+1");
  assert.equal(countries.find(c=>c.country==="US")?.code,"+1");
});

test("phone-country statistics are not guessed from shared calling codes",()=>{
  assert.equal(registrationPhoneCountry("+22890123456"),"TG");
  assert.equal(registrationPhoneCountry("+12025550123"),"US");
  assert.equal(registrationPhoneCountry("+14165550123"),"CA");
  assert.equal(registrationPhoneCountry("+18005550123"),null,"NANP toll-free is valid in multiple countries");
  assert.equal(registrationPhoneCountry("+80012345678"),null,"international nongeographic");
  assert.equal(registrationPhoneCountry("90123456"),null,"cannot guess the calling code");
});
