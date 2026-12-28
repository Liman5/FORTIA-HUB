import {test} from "node:test";
import assert from "node:assert/strict";
import {configuredPayoutMethod, normalizeMobileMoneyNumber, walletDestination} from "../../lib/data/walletPayout";
test("mobile money number is normalized only in international telephone format",()=>{
 assert.equal(normalizeMobileMoneyNumber("+228 90 00 00 00"),"+22890000000");
 for(const v of ["90000000","+0","foo","1234567890123456789","+228abc",null])assert.equal(normalizeMobileMoneyNumber(v),null);
});
test("wallet destination never reveals full phone or accepts legacy guessed payment details",()=>{
 const info={method:configuredPayoutMethod,providerName:"Flooz",accountNumber:"+22890001234",updatedAt:new Date("2026-12-28T12:00:00Z")};
 assert.deepEqual(walletDestination(info),{provider:"Flooz",lastFour:"1234",revision:"2026-12-28T12:00:00.000Z"});
 assert.equal(walletDestination({...info,method:"mobile_money"}),null);
 assert.equal(walletDestination({...info,providerName:"Unsupported"}),null);
 assert.equal(walletDestination({...info,accountNumber:"bad"}),null);
});
