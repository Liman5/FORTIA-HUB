import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {dueProtectionEvents,mayReceiveProtectionEvent,protectedEventIdentity,noticeCopy,type NoticeEnrollment} from "../../lib/server/protectionNotificationRules";
import {notificationDeepLink} from "../../lib/data/notificationTarget";
const s1={id:"s1",startAt:"2027-01-04T12:00:00.000Z",endAt:"2027-01-04T13:00:00.000Z",installment:1};
const s2={...s1,id:"s2",installment:2,startAt:"2027-01-05T12:00:00.000Z",endAt:"2027-01-05T13:00:00.000Z"};
const base:NoticeEnrollment={id:"enrollment-1",learner_id:"learner-1",teacher_id:"teacher-1",status:"active",sessions:[s1],installments:[{number:1,status:"reserved"},{number:2,status:"unpaid"}]};
const kinds=(e:NoticeEnrollment,t:string)=>dueProtectionEvents(e,new Date(t)).map(x=>[x.kind,x.userId]);
test("actual-date 24h, 1h and start windows exclusive",()=>{
 assert.deepEqual(kinds(base,"2027-01-03T11:55:00Z"),[]);
 assert.deepEqual(kinds(base,"2027-01-03T12:00:00Z"),[["session-24h","learner-1"]]);
 assert.deepEqual(kinds(base,"2027-01-04T11:00:00Z"),[["session-1h","learner-1"]]);
 assert.deepEqual(kinds(base,"2027-01-04T12:05:00Z"),[["session-start","learner-1"]]);
 assert.deepEqual(kinds(base,"2027-01-04T12:15:00Z"),[]);
});
test("inactive, canceled, disputed, awaiting payment or unpaid never receive session reminders",()=>{
 for(const status of ["disputed","cancelled","completed","reassignment_pending","awaiting_payment"])assert.deepEqual(kinds({...base,status},"2027-01-04T11:05:00Z"),[]);
 assert.deepEqual(kinds({...base,installments:[{number:1,status:"unpaid"}]},"2027-01-04T11:00:00Z"),[]);
 assert.deepEqual(kinds({...base,sessions:[{...s1,teacherConfirmedAt:"2027-01-04T13:02:00Z",learnerConfirmedAt:"2027-01-04T13:03:00Z"}]},"2027-01-04T13:30:00Z"),[]);
});
test("elapsed paid unconfirmed session prompts both parties without asserting absence",()=>{
 assert.deepEqual(kinds(base,"2027-01-04T13:10:00Z"),[]);
 assert.deepEqual(kinds(base,"2027-01-04T13:15:00Z"),[["session-unconfirmed","learner-1"],["session-unconfirmed","teacher-1"]]);
 assert.deepEqual(kinds(base,"2027-01-05T13:00:00Z"),[]);
 assert.doesNotMatch(noticeCopy("session-unconfirmed").message,/absent|absence/i);
});
test("unaccepted reschedule preserves actual date; accepted new date has fresh stable key",()=>{
 const proposed={...base,sessions:[{...s1,proposal:{startAt:"2027-01-05T12:00:00Z"}}]};
 assert.deepEqual(kinds(proposed,"2027-01-04T11:00:00Z"),[["session-1h","learner-1"]]);
 const changed={...base,sessions:[{...s1,startAt:"2027-01-04T10:30:00.000Z",endAt:"2027-01-04T11:30:00.000Z"}]};
 assert.notEqual(dueProtectionEvents(base,new Date("2027-01-04T11:00:00Z"))[0].key,dueProtectionEvents(changed,new Date("2027-01-04T10:00:00Z"))[0].key);
});
test("second tranche due only after first sessions complete, even completion-only release",()=>{
 const e={...base,sessions:[s1,s2]};
 assert.ok(!kinds(e,"2027-01-05T11:00:00Z").some(([k])=>k==="tranche-due"));
 const complete={...e,sessions:[{...s1,teacherConfirmedAt:"2027-01-04T13:02:00Z",learnerConfirmedAt:"2027-01-04T13:03:00Z"},s2]};
 assert.deepEqual(kinds(complete,"2027-01-05T11:00:00Z"),[["tranche-due","learner-1"]]);
});
test("approved replacement invitation is the sole exception to existing participant isolation",()=>{
 const e={...base,status:"reassignment_pending",dispute:{proposal:{newTeacherId:"candidate-1",approvedAt:"2027-01-04T15:00:00Z"}}};
 assert.equal(mayReceiveProtectionEvent(e,"candidate-1","reassignment-proposed"),true);
 assert.equal(mayReceiveProtectionEvent(e,"candidate-1","teacher-confirmed"),false);
 assert.equal(mayReceiveProtectionEvent(e,"stranger","reassignment-proposed"),false);
 assert.equal(mayReceiveProtectionEvent({...e,status:"active"},"candidate-1","reassignment-proposed"),false);
});
test("opaque IDs reject traversal and notification links remain internal",()=>{
 assert.equal(protectedEventIdentity({key:"ok",kind:"enrolled",userId:"other",enrollmentId:"../secret"}),false);
 assert.equal(notificationDeepLink("protection:enrollment-1"),"/formation-accompagnee/enrollment-1");
 assert.equal(notificationDeepLink("assistance:case_1"),"/assistance?c=case_1");
 assert.equal(notificationDeepLink("messages:a"),"/messages?c=a");
 for(const link of ["https://evil.invalid","protection:../../admin","assistance:case?x=1","protection:%2f","messages:a#b"])assert.equal(notificationDeepLink(link),null);
});
test("service worker cannot cache private HTML, RSC, API responses; safe notification targets",async()=>{
 const handlers=new Map<string,(event:unknown)=>void>(),calls:RequestInit[]=[];
 const origin="https://www.fortiahub.com";
 const env={self:{location:{origin,host:"www.fortiahub.com"},addEventListener:(name:string,fn:(event:unknown)=>void)=>handlers.set(name,fn)},URL,Response,Headers,Date,console,
 fetch:async(_input:unknown,options:RequestInit)=>{calls.push(options);throw new Error("offline");},
 caches:{open:()=>{throw new Error("private page touched cache")}}};
 const target=runInNewContext(readFileSync("public/sw.js","utf8")+"\n;pushDestination",env);
 assert.equal(target({linkTab:"protection:enrollment-1"}),"/formation-accompagnee/enrollment-1");
 assert.equal(target({linkTab:"assistance:case-1"}),"/assistance?c=case-1");
 assert.equal(target({linkTab:"protection:../admin"}),"/notifications");
 assert.equal(target({url:"https://bad.invalid/"}),"/notifications");
 for(const path of ["/formation-accompagnee/enrollment-1","/assistance?c=case-1","/instructor/protection","/admin/assistance","/api/academy/protection","/api/admin/protection","/api/protection","/api/assistance/cases","/formation-accompagnee/enrollment-1?_rsc=private"]){
   const mode=path.includes("/api/")||path.includes("_rsc")?"cors":"navigate";
   let result:Promise<Response>|undefined;
   handlers.get("fetch")!({request:{url:origin+path,method:"GET",mode},respondWith:(value:Promise<Response>)=>result=value});
   assert.ok(result);
   assert.equal((await result).status,mode==="navigate"?503:0);
 }
 assert.equal(calls.length,9);
 assert.ok(calls.every(c=>c.cache==="no-store"));
});

