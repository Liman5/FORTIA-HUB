import test from "node:test";
import assert from "node:assert/strict";
import { blankOffer, blankSession, fcfa, isoToLocalInput, localInputToIso, sessionInstallment, splitInstallments, recurringSessions, toOfferPayload, validateOffer, validMeetingLink } from "../../components/learning/protection/instructorModel";

test("editor uses one recurring template with distinct live and hybrid formulas", () => {
 const offer=blankOffer("live"),hybrid=blankOffer("hybrid");
 assert.equal(offer.mode,"live");assert.equal(hybrid.mode,"hybrid");
 assert.equal(offer.sessions[0].weekday,1);assert.equal(offer.sessions[1].weekday,4);assert.equal(blankSession(offer.sessions[1]).weekday,4);
 assert.ok(!("startAt" in offer.sessions[0]));
});
test("tranche groups and amounts conserve all odd-numbered francs",()=>{
 for(const n of [2,3,60_001,999_999_999]){const [a,b]=splitInstallments(n);assert.equal(a+b,n);assert.ok(a>=b&&a-b<=1);assert.ok(b>0);}
 assert.deepEqual(Array.from({length:5},(_,i)=>sessionInstallment(i,5)),[1,1,1,2,2]);assert.match(fcfa(60_000),/60\D000 FCFA/);
});
test("repeat weekly slots remain valid; serialized edit includes id/version",()=>{
 const offer={...blankOffer("live"),id:"saved",version:3,active:true,releasePolicy:"completion" as const,priceFcfa:60_000,description:"Atelier accompagné",sessions:[0,1,2].map(i=>({...blankSession(),title:"Module "+i,objective:"Apprendre et pratiquer",meetingUrl:"https://zoom.us/j/123456"}))};
 assert.equal(validateOffer(offer),null);
 const payload=toOfferPayload(offer);assert.equal(payload.id,"saved");assert.equal(payload.version,3);assert.equal(payload.releasePolicy,"completion");
 for(const session of payload.sessions){assert.equal(session.weekday,1);assert.equal(session.localTime,"09:00");assert.equal(session.durationMinutes,60);assert.ok(!("startAt" in session));}
});
test("reject invalid price, weekly time, duration, timezone and meeting suffix",()=>{
 const offer={...blankOffer("live"),priceFcfa:60000,description:"Atelier",sessions:[0,1].map(i=>({...blankSession(),title:"Module "+i,objective:"Pratiquer",meetingUrl:"https://zoom.us/j/123456"}))};
 assert.equal(validateOffer(offer),null);for(const amount of [-1,0,1,1.2,1e10,NaN])assert.ok(validateOffer({...offer,priceFcfa:amount}));
 for(const patch of [{weekday:0},{weekday:8},{localTime:"25:00"},{localTime:"9:00"},{durationMinutes:4},{durationMinutes:721},{meetingUrl:"https://zoom.us.example.com/j/123456"}])assert.ok(validateOffer({...offer,sessions:[offer.sessions[0],{...offer.sessions[1],...patch}]}));
 assert.ok(validMeetingLink("https://us04web.zoom.us/j/123456","zoom"));assert.ok(validMeetingLink("https://meet.google.com/aaa-bbbb-ccc","google_meet"));assert.ok(!validMeetingLink("https://meet.google.com@evil.invalid/aaa","google_meet"));assert.ok(!validMeetingLink("javascript:alert(1)","other"));
});
test("civil time round-trip and invalid date safeguards",()=>{
 const input="2027-01-05T09:15",iso=localInputToIso(input);assert.ok(iso.endsWith("Z"));assert.equal(isoToLocalInput(iso),input);assert.equal(localInputToIso("2027-02-31T09:15"),"");assert.equal(localInputToIso("invalid"),"");
});

test("weekly picker expands selected days chronologically, preserves prices on independent plans",()=>{
 const slots=recurringSessions([5,1,4,1],"17:30",90,5,"https://zoom.us/j/123456","Africa/Lome");
 assert.deepEqual(slots.map(s=>s.weekday),[1,4,5,1,4]);assert.deepEqual(slots.map(s=>s.title),["Séance 1","Séance 2","Séance 3","Séance 4","Séance 5"]);
 assert.ok(slots.every(s=>s.localTime==="17:30"&&s.durationMinutes===90&&s.meetingUrl==="https://zoom.us/j/123456"));
 assert.deepEqual(recurringSessions([1,2,3],"17:30",90,2,"https://zoom.us/j/123456","UTC"),[]);
 assert.deepEqual(recurringSessions([],"17:30",90,2,"https://zoom.us/j/123456","UTC"),[]);
 assert.deepEqual(recurringSessions([1],"17:30",90,101,"https://zoom.us/j/123456","UTC"),[]);
});
