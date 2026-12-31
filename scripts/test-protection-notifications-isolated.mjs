// Starts a dedicated in-memory database. Never loads .env.local nor real transport.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
const db=await PGlite.create();
const server=new PGLiteSocketServer({db,port:0,host:"127.0.0.1",maxConnections:2});
let prisma;
try{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE users(id text PRIMARY KEY,email text,is_active boolean,account_status text,is_demo boolean);
 CREATE TYPE notification_type AS ENUM ('info','success','warning');
 CREATE TABLE notifications(id text PRIMARY KEY,user_id text REFERENCES users(id),title text,message text,type notification_type,link_tab text,is_read boolean,is_global boolean,created_at timestamp);
 `);
 for(const file of ["20261231144500_fortia_protection","20261231170000_fortia_protection_notification_outbox"])
  await db.exec(readFileSync("prisma/migrations/"+file+"/migration.sql","utf8"));
 assert.deepEqual((await db.query("select has_table_privilege('anon','fortia_protection_notification_outbox','SELECT') as anon,has_table_privilege('authenticated','fortia_protection_notification_outbox','INSERT') as auth")).rows,[{anon:false,auth:false}]);
 await db.exec(`
 INSERT INTO users VALUES ('learner','learner@example.invalid',true,'active',false),('teacher','teacher@example.invalid',true,'active',false),('stranger','stranger@example.invalid',true,'active',false),('demo','demo@example.invalid',true,'active',true),('suspended','suspended@example.invalid',false,'suspended',false);
 INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details)
 VALUES('offer','course','teacher','live',1,true,'{}');
 `);
 const s1={id:"s1",startAt:"2027-01-04T12:00:00.000Z",endAt:"2027-01-04T13:00:00.000Z",installment:1};
 const s2={id:"s2",startAt:"2027-01-05T12:00:00.000Z",endAt:"2027-01-05T13:00:00.000Z",installment:2};
 const unpaid=[1,2].map(number=>({number,status:"unpaid",amountFcfa:30000,releasedFcfa:0,refundedFcfa:0,feeFcfa:0}));
 const paid=unpaid.map(x=>({...x,status:x.number===1?"reserved":"unpaid"}));
 for(const [id,learner] of [["e1","learner"],["e2","demo"],["e3","suspended"]]){
  await db.query(`INSERT INTO fortia_protection_enrollments(id,course_id,learner_id,teacher_id,offer_id,offer_version,snapshot,sessions,installments,status)
  VALUES($1,'course',$2,'teacher','offer',1,'{"priceFcfa":60000}',$3::jsonb,$4::jsonb,'awaiting_payment')`,[id,learner,JSON.stringify([s1,s2]),JSON.stringify(unpaid)]);
  await db.query("INSERT INTO fortia_protection_ledger(id,enrollment_id,installment,kind,amount_fcfa) VALUES($1,$2,1,'reserve',30000)",['reserve-'+id,id]);
  await db.query("UPDATE fortia_protection_enrollments SET status='active',installments=$2::jsonb WHERE id=$1",[id,JSON.stringify(paid)]);
 }
 await server.start();
 process.env.DATABASE_URL="postgresql://postgres@"+server.getServerConn()+"/fortia_test_notifications?sslmode=disable";
 process.env.DATABASE_POOL_URL=process.env.DATABASE_URL;
 process.env.DATABASE_POOL_MAX="1";
 process.env.CRON_SECRET="isolated-test-secret";
 process.env.FORTIA_PROTECTION_ENABLED="false";
 process.env.FORTIA_PROTECTION_NOTIFICATIONS_ENABLED="false";
 for(const name of Object.keys(process.env))if(/^(RESEND_API_KEY|FIREBASE_|VAPID_)/.test(name))delete process.env[name];
 ({prisma}=await import("../lib/prisma.ts"));
 const {dispatchProtectionNotifications,enqueueProtectionEvent}=await import("../lib/server/protectionNotificationOutbox.ts");
 const calls=[];
 const delivery={push:async(id,data,tag)=>{calls.push({channel:"push",id,data,tag});return{webpush:{sent:1,failed:0},fcm:{sent:1,failed:0}};},email:async(data)=>{calls.push({channel:"email",...data});return true;},emailConfigured:()=>true};
 const run=(iso,external=true)=>dispatchProtectionNotifications({now:new Date(iso),external,delivery});
 const count=async()=>Number((await prisma.$queryRaw`SELECT count(*)::int as n FROM notifications`)[0].n);
 let r=await run("2027-01-03T12:00:00Z");
 assert.equal(r.inboxCreated,2);
 assert.equal(await count(),2);assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.id==="learner"||c.to==="learner@example.invalid"));
 assert.equal((await run("2027-01-03T12:05:00Z")).inboxCreated,0);
 assert.equal(await count(),2);assert.equal(calls.length,2);
 assert.equal((await run("2027-01-04T11:05:00Z")).inboxCreated,2);
 assert.equal((await run("2027-01-04T12:05:00Z",false)).inboxCreated,2);
 const before=calls.length;
 assert.equal((await run("2027-01-04T12:10:00Z")).inboxCreated,0);assert.equal(calls.length,before);
 await prisma.$transaction(async tx=>{
   const common={key:"fixture-event",kind:"teacher-confirmed",enrollmentId:"e1",scheduledAt:new Date("2027-01-04T13:30:00Z")};
   await enqueueProtectionEvent(tx,{...common,userId:"learner"});
   await enqueueProtectionEvent(tx,{...common,userId:"learner"});
   await enqueueProtectionEvent(tx,{...common,userId:"stranger"});
 });
 await run("2027-01-04T13:30:00Z",false);
 const events=await prisma.$queryRaw`SELECT user_id,inbox_created_at FROM fortia_protection_notification_outbox WHERE event_key='fixture-event' ORDER BY user_id`;
 assert.equal(events.length,2);assert.ok(events[0].inbox_created_at);assert.equal(events[1].inbox_created_at,null);
 const verifiedAt="2027-01-04T14:00:00.000Z";
 const verified={...s1,teacherConfirmedAt:"2027-01-04T13:10:00Z",evidenceVerifiedAt:verifiedAt};
 await prisma.$executeRaw`UPDATE fortia_protection_enrollments SET sessions=${JSON.stringify([verified,s2])}::jsonb WHERE id='e1'`;
 await prisma.$transaction(async tx=>enqueueProtectionEvent(tx,{key:"validation-open:s1:"+verifiedAt,kind:"validation-open",enrollmentId:"e1",userId:"learner",scheduledAt:new Date(verifiedAt)}));
 assert.equal((await prisma.$queryRaw`SELECT inbox_created_at FROM fortia_protection_notification_outbox WHERE kind='validation-open'`)[0].inbox_created_at,null);
 await run("2027-01-04T14:10:00Z",false);
 const delivered=await prisma.$queryRaw`SELECT inbox_created_at,notification_id FROM fortia_protection_notification_outbox WHERE kind='validation-open'`;
 assert.equal(new Date(delivered[0].inbox_created_at).toISOString(),"2027-01-04T14:10:00.000Z");assert.ok(delivered[0].notification_id);
 await run("2027-01-06T14:05:00Z",false);
 assert.equal((await prisma.$queryRaw`SELECT count(*)::int n FROM fortia_protection_notification_outbox WHERE kind='validation-reminder'`)[0].n,0);
 await run("2027-01-06T14:10:00Z",false);
 assert.equal((await prisma.$queryRaw`SELECT count(*)::int n FROM fortia_protection_notification_outbox WHERE kind='validation-reminder'`)[0].n,1);
 assert.equal((await run("2027-01-06T14:15:00Z",false)).inboxCreated,0);
 const {GET,POST}=await import("../app/api/cron/fortia-protection/route.ts");
 assert.equal((await GET(new Request("https://localhost/api/cron/fortia-protection"))).status,401);
 const disabled=await POST(new Request("https://localhost/api/cron/fortia-protection",{method:"POST",headers:{Authorization:"Bearer isolated-test-secret"}}));
 assert.equal(disabled.status,200);assert.equal((await disabled.json()).disabled,true);
 delete process.env.CRON_SECRET;
 assert.equal((await GET(new Request("https://localhost/api/cron/fortia-protection"))).status,503);
 assert.equal((await prisma.$queryRaw`SELECT count(*)::int n FROM notifications WHERE user_id='stranger' OR is_global OR link_tab NOT LIKE 'protection:%'`)[0].n,0);
 console.log("Fortia Notification isolated PostgreSQL: PASS. Dedupe, recipient rules, 48h grace reminder, cron-auth and provider mocks; no production I/O.");
}finally{if(prisma)await prisma.$disconnect();await server.stop();await db.close();}

