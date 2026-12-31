// Real route-handlers on a disposable local PostgreSQL-compatible PGlite instance.
// No live database, payment provider, notification or personal record is involved.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
const db=await PGlite.create(),server=new PGLiteSocketServer({db,host:"127.0.0.1",port:0,maxConnections:1});
let prisma,checks=0;
const eq=(a,b,n)=>{assert.deepEqual(a,b,n);checks++};
const yes=(a,n)=>{assert.ok(a,n);checks++};
const q=(sql,args=[])=>db.query(sql,args);
try{
 await db.exec("CREATE ROLE anon;CREATE ROLE authenticated;");
 for(const name of readdirSync("prisma/migrations").sort().filter(x=>/^\d/.test(x)))await db.exec(readFileSync("prisma/migrations/"+name+"/migration.sql","utf8"));
 await server.start();
 Object.assign(process.env,{DATABASE_URL:"postgresql://postgres@"+server.getServerConn()+"/fortia_pilot_fixture?sslmode=disable",DATABASE_POOL_MAX:"1",JWT_SECRET:"fixture-pilot-control-secret-only-0123456789",NODE_ENV:"test",FORTIA_PROTECTION_ENABLED:"true",FORTIA_PROTECTION_SANDBOX_ENABLED:"true",FORTIA_PROTECTION_PREPROD_ENABLED:"true",FORTIA_PROTECTION_TEST_ALL_USERS:"true",PAYMENTS_SANDBOX_ENABLED:"true",PAYMENTS_LIVE_ENABLED:"false",FORTIA_PROTECTION_NOTIFICATIONS_ENABLED:"false"});
 process.env.DATABASE_POOL_URL=process.env.DATABASE_URL;
 for(const key of Object.keys(process.env))if(/^(RESEND_|FIREBASE_|VAPID_|STRIPE_|SASPAY_|PAYSTACK_|FLUTTERWAVE_)/.test(key))delete process.env[key];
 ({prisma}=await import("../lib/prisma.ts"));
 const {NextRequest}=await import("next/server");
 const {signSessionToken}=await import("../lib/services/authSession.ts");
 const {GET:control,PUT:toggle}=await import("../app/api/admin/internal-sandbox/route.ts");
 const {POST:studio}=await import("../app/api/academy/studio/route.ts");
 const {PUT:saveOffers,GET:offers}=await import("../app/api/academy/protection/offers/route.ts");
 const {readPolicy}=await import("../lib/modules/academy/pedagogy.ts");
 const {updateCourseRecord}=await import("../lib/modules/academy/courses.ts");
 const {assertCourseAccess}=await import("../lib/modules/academy/progress.ts");
 const {resolveOrderItems}=await import("../lib/modules/payments/pricing.ts");
 const {internalSandboxRuntimeEnabled,internalSandboxRuntimeAllowed}=await import("../lib/modules/payments/internalSandbox.ts");
 async function actor(name,role){
  const id=randomUUID(),email=name+"@fixture.invalid";
  if(role)await q("INSERT INTO admin_users(id,email,password_hash,name,role,updated_at) VALUES($1,$2,'fixture',$3,$4,now())",[id,email,name,role]);
  else await q("INSERT INTO users(id,email,password_hash,name,kyc_status) VALUES($1,$2,'fixture',$3,'approuve')",[id,email,name]);
  if(!role)await q("INSERT INTO kyc_submissions(id,applicant_type,applicant_id,applicant_name,email,document_type,document_number,status) VALUES($1,'freelance',$2,$3,$4,'fixture','test','Approuve')",[randomUUID(),id,name,email]);
  const token=await signSessionToken(id,email);
  await q(role?"INSERT INTO sessions(admin_user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')":"INSERT INTO sessions(user_id,token,expires_at) VALUES($1,$2,now()+interval '2 hours')",[id,token]);
  return {id,token,admin:!!role};
 }
 const superadmin=await actor("super","superadmin"),finance=await actor("finance","financier"),teacher=await actor("teacher"),learner=await actor("learner");
 const req=(user,path,method="GET",body,custom=true)=>new NextRequest("http://localhost"+path,{method,headers:{"Content-Type":"application/json",...(custom?{"x-fortia-internal":"sandbox-control"}:{}),...(user?user.admin?{Authorization:"Bearer "+user.token}:{Cookie:"fh_session="+user.token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const check=async (handler,r,status)=>{const res=await handler(r),body=await res.json();eq(res.status,status,JSON.stringify(body));return body;};
 // Simulate the actual production runtime with all-users opt-in, switch absent fails closed.
 process.env.NODE_ENV="production";
 eq(await internalSandboxRuntimeEnabled(),false);
 await check(control,req(null,"/api/admin/internal-sandbox"),401);
 await check(toggle,req(finance,"/api/admin/internal-sandbox","PUT",{enabled:true}),403);
 await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:true},false),403);
 const enabled=await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:true}),200);
 eq(enabled.enabled,true);eq(enabled.allUsers,true);yes(await internalSandboxRuntimeAllowed(learner.id));
 const disabled=await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:false}),200);
 eq(disabled.enabled,false);eq(await internalSandboxRuntimeAllowed(learner.id),false);
 process.env.PAYMENTS_LIVE_ENABLED="true";
 await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:true}),409);
 eq(await internalSandboxRuntimeEnabled(),false);
 process.env.PAYMENTS_LIVE_ENABLED="false";
 await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:true}),200);
 // Form and course creation through normal Studio entry point, no invented recorded lesson.
 const center=randomUUID(),category=randomUUID(),draft=randomUUID();
 await q("INSERT INTO training_centers(id,owner_id,center_name,slug,status) VALUES($1,$2,'Centre direct','centre-direct','active')",[center,teacher.id]);
 await q("INSERT INTO course_categories(id,code,label) VALUES($1,'direct-fixture','Direct fixture')",[category]);
 const form={title:"Formation en direct fixture",category:category,categoryLabel:"Direct fixture",description:"Programme réel du test",fullDescription:"Séances interactives",level:"Debutant",objectives:[],price:15000,policy:{baseAvailable:false,certificate:false,offline:false},publish:false,chapters:[],quiz:[]};
 await check(studio,req(teacher,"/api/academy/studio","POST",{action:"reserve",center,draft,files:[]}),200);
 await check(studio,req(teacher,"/api/academy/studio","POST",{action:"finish",center,draft,form:{...form,publish:true}}),409);
 const created=await check(studio,req(teacher,"/api/academy/studio","POST",{action:"finish",center,draft,form}),200);
 const courseId=created.result;
 yes(courseId);
 eq((await readPolicy(courseId)).baseAvailable,false);
 eq(await prisma.courseLesson.count({where:{chapter:{courseId}}}),0);
 eq((await prisma.course.findUnique({where:{id:courseId}})).isPublished,false);
 await assert.rejects(()=>updateCourseRecord(courseId,{isPublished:true},{isAdmin:true}));checks++;
 await assert.rejects(()=>updateCourseRecord(courseId,{pedagogy:{baseAvailable:true}},{isAdmin:true}));checks++;
 const offer={id:randomUUID(),mode:"live",title:"Mardi et jeudi",description:"Deux séances de test",priceFcfa:15000,platform:"google_meet",releasePolicy:"milestones",active:true,sessions:[{title:"Séance 1",objective:"Initiation fixture",weekday:2,localTime:"10:00",durationMinutes:60,timezone:"Africa/Lome",meetingUrl:"https://meet.google.com/abc-defg-hij"},{title:"Séance 2",objective:"Pratique fixture",weekday:4,localTime:"10:00",durationMinutes:60,timezone:"Africa/Lome",meetingUrl:"https://meet.google.com/abc-defg-hij"}]};
 await check(saveOffers,req(learner,"/api/academy/protection/offers","PUT",{courseId,offers:[offer],publishCourse:true}),403);
 await check(saveOffers,req(teacher,"/api/academy/protection/offers","PUT",{courseId,offers:[offer],publishCourse:true}),200);
 eq((await prisma.course.findUnique({where:{id:courseId}})).isPublished,true);
 const visible=await check(offers,req(learner,"/api/academy/protection/offers?courseId="+courseId),200);
 eq(visible.baseAvailable,false);eq(visible.offers.length,1);yes(!JSON.stringify(visible).includes("abc-defg-hij"));
 await assert.rejects(()=>resolveOrderItems([{type:"course",id:courseId,quantity:1}]),/créneau/);checks++;
 await assert.rejects(()=>assertCourseAccess(learner.id,courseId),/en direct/);checks++;
 eq(await prisma.marketplaceOrder.count(),0);eq(await prisma.paymentTransaction.count(),0);eq(await prisma.entitlement.count(),0);
 await check(toggle,req(superadmin,"/api/admin/internal-sandbox","PUT",{enabled:false}),200);
 const after=await check(offers,req(learner,"/api/academy/protection/offers?courseId="+courseId),200);eq(after.sandboxEnabled,false);
 console.log("Pilot global toggle and direct-only route checks:",checks);
}finally{await prisma?.$disconnect();await server.stop();await db.close()}
