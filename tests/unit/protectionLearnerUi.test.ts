import assert from "node:assert/strict";
import {test} from "node:test";
import {amountLabel,assistanceHref,canConfirm,formatSessionDate,hasConfirmedSession,meetingFor,nextPayable,progressValue,safeMeetingUrl,weeklySchedule,type Enrollment,type Session} from "../../components/protection/protectionClient";

const session:Session={id:"s1",title:"Session",objective:"Objectif",weekday:1,localTime:"10:30",durationMinutes:90,timezone:"Africa/Lome",installment:1,startAt:"2027-01-04T10:30:00Z",endAt:"2027-01-04T12:00:00Z",meetingUrl:"https://meet.google.com/abc-defg-hij"};
const enrollment:Enrollment={id:"e1",courseId:"c1",courseSlug:"c1",courseTitle:"Course",learnerId:"learner",teacherId:"teacher",role:"learner",title:"Direct",description:"Description",mode:"live",platform:"google_meet",totalFcfa:60001,progress:0,status:"active",installments:[{number:1,amountFcfa:30001,status:"reserved",releasedFcfa:0,refundedFcfa:0,feeFcfa:0},{number:2,amountFcfa:30000,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0}],sessions:[session],sandboxEnabled:true,sandbox:true,scheduleConfirmed:true,mutualProgress:0,autoConfirmedCount:0,releasePolicy:"completion",payableInstallment:null};

test("the public schedule is recurring, explicitly zoned and has no past dates",()=>{
  assert.match(weeklySchedule(session),/lundi.*10 h 30.*1 h 30 min.*Africa\/Lome/);
  assert.equal(weeklySchedule({...session,weekday:8}),"Horaire indisponible");
  assert.equal(weeklySchedule({...session,localTime:"25:00"}),"Horaire indisponible");
  assert.match(formatSessionDate(session.startAt,session.endAt,session.timezone),/Africa\/Lome/);
  assert.equal(formatSessionDate("bad",session.endAt,session.timezone),"Horaire indisponible");
});
test("public or unpaid, disputed, unconfirmed schedules and malicious meeting URLs never yield a join button",()=>{
  assert.equal(meetingFor(enrollment,session),session.meetingUrl);
  for (const blocked of [
    {...enrollment,role:"teacher" as const},
    {...enrollment,status:"awaiting_payment" as const},
    {...enrollment,status:"disputed" as const},
    {...enrollment,status:"reassignment_pending" as const},
    {...enrollment,scheduleConfirmed:false}
  ]) assert.equal(meetingFor(blocked,session),null);
  assert.equal(meetingFor(enrollment,{...session,installment:2}),null);
  assert.equal(meetingFor(enrollment,{...session,meetingUrl:null}),null);
  assert.equal(meetingFor(enrollment,{...session,proposal:{startAt:"",endAt:"",reason:"",proposedAt:""}}),null);
  for(const raw of ["javascript:alert(1)","https://a:b@bad.local","http://example.net","//example.net"])assert.equal(safeMeetingUrl(raw),null);
});
test("mutual/automatic confirmation and payable tranches are controlled by the server",()=>{
  assert.equal(canConfirm(enrollment,session),false);
  const taught={...session,teacherConfirmedAt:"2027-01-04T12:00:00Z",evidence:"Practice complete"};
  assert.equal(canConfirm(enrollment,taught),true);
  assert.equal(hasConfirmedSession(taught),false);
  assert.equal(canConfirm(enrollment,{...taught,learnerConfirmedAt:"2027-01-04T12:00:01Z"}),false);
  assert.equal(hasConfirmedSession({...taught,autoConfirmedAt:"2027-01-10T12:30:00Z"}),true);
  assert.equal(canConfirm({...enrollment,status:"disputed"},taught),false);
  assert.equal(nextPayable(enrollment),undefined);
  assert.equal(nextPayable({...enrollment,payableInstallment:2})?.number,2);
  assert.equal(nextPayable({...enrollment,payableInstallment:2,sandboxEnabled:false}),undefined);
  assert.equal(nextPayable({...enrollment,payableInstallment:2,status:"disputed"}),undefined);
  assert.equal(assistanceHref({...enrollment,status:"disputed"}),"/assistance?enrollmentId=e1&dispute=1");
});
test("integer XOF display and server progress aren't fabricated from invalid values",()=>{
  assert.match(amountLabel(30001),/30.*001.*FCFA/);
  assert.equal(amountLabel(2.4),"Montant indisponible");
  assert.equal(amountLabel(-1),"Montant indisponible");
  assert.equal(progressValue(-10),0);
  assert.equal(progressValue(150),100);
  assert.equal(progressValue(NaN),0);
});
