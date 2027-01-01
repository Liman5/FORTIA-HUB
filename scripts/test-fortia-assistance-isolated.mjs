// Isolated route integration: actual Next handlers, Prisma and PGlite, local mock private object storage only.
// Run with: node --import tsx --conditions=react-server scripts/test-fortia-assistance-isolated.mjs
// Optional test dependencies: @electric-sql/pglite and @electric-sql/pglite-socket.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createServer} from "node:http";
import net from "node:net";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {PGLiteSocketServer} from "@electric-sql/pglite-socket";
import {assertIsolatedTestEnvironment} from "./guard-test-environment.mjs";

const db=await PGlite.create();
const objects=new Map();
const storageRequests=[];
const mockS3=createServer(async(req,res)=>{
  try{
    const key=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    storageRequests.push({method:req.method,key});
    // This fixture MUST never accept another bucket.
    if(!key.startsWith("/fortia-private-test/support-evidence/")){res.writeHead(403);res.end();return;}
    if(req.method==="PUT"){
      const chunks=[];let length=0;
      for await(const chunk of req){length+=chunk.length;if(length>2*1024*1024+100){res.writeHead(413);res.end();return;}chunks.push(chunk);}
      objects.set(key,Buffer.concat(chunks));res.writeHead(200,{ETag:'"mock"'});res.end();return;
    }
    if(req.method==="DELETE"){objects.delete(key);res.writeHead(204);res.end();return;}
    if(req.method==="GET"){
      const bytes=objects.get(key);
      if(!bytes){res.writeHead(404);res.end();return;}
      res.writeHead(206,{"Content-Range":"bytes 0-"+(bytes.length-1)+"/"+bytes.length,"Content-Length":String(bytes.length),"Content-Type":"application/octet-stream"});res.end(bytes);return;
    }
    res.writeHead(405);res.end();
  }catch(error){res.writeHead(500);res.end(String(error));}
});
async function availablePort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>server.listen(0,"127.0.0.1",resolve).once("error",reject));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}
const port=await availablePort();
const socket=new PGLiteSocketServer({db,host:"127.0.0.1",port,maxConnections:1});
// Explicitly discard all external configuration before importing server modules.
Object.assign(process.env,{
  NODE_ENV:"test",JWT_SECRET:"isolated-fortia-assistance-fixture-secret-2026",
  FORTIA_TEST_DB_CONFIRM:"isolated-test",FORTIA_PROTECTION_PUSH_ENABLED:"false",DATABASE_POOL_MAX:"1",
  ADMIN_EMAILS:"",CLOUDFLARE_ACCOUNT_ID:"isolated",CLOUDFLARE_BUCKET_ACCESS_KEY:"local-test",
  CLOUDFLARE_BUCKET_SECRET_KEY:"local-test",CLOUDFLARE_PRIVATE_BUCKET_ACCESS_KEY:"local-test",
  CLOUDFLARE_PRIVATE_BUCKET_SECRET_KEY:"local-test",CLOUDFLARE_BUCKET_NAME:"fortia-public-test",
  CLOUDFLARE_PRIVATE_BUCKET_NAME:"fortia-private-test",CLOUDFLARE_BUCKET_PUBLIC_URL:"http://127.0.0.1/never",
});
delete process.env.DATABASE_POOL_URL;
delete process.env.GEMINI_API_KEY;
let prisma;
let checks=0;
const pass=(condition,message)=>{assert.ok(condition,message);checks++;};
const eq=(actual,expected,message)=>{assert.deepEqual(actual,expected,message);checks++;};
try{
  await new Promise((resolve,reject)=>mockS3.listen(0,"127.0.0.1",resolve).once("error",reject));
  process.env.CLOUDFLARE_BUCKET_ENDPOINT="http://127.0.0.1:"+mockS3.address().port;
  await socket.start();
  process.env.DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:"+port+"/fortia_test_assistance?sslmode=disable";
  assertIsolatedTestEnvironment({http:false});
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TYPE user_role AS ENUM ('buyer','admin','superadmin','super_admin','freelance','enterprise');
    CREATE TYPE badge_type AS ENUM ('green','gold','none');
    CREATE TYPE kyc_status AS ENUM ('non_soumis','en_attente','approuve','rejete');
    CREATE TYPE notification_type AS ENUM ('info','success','warning');
    CREATE TABLE users (
      id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',
      avatar TEXT NOT NULL DEFAULT '',badge badge_type NOT NULL DEFAULT 'none',account_type user_role NOT NULL DEFAULT 'buyer',
      kyc_status kyc_status NOT NULL DEFAULT 'non_soumis',is_active BOOLEAN NOT NULL DEFAULT true,account_status TEXT NOT NULL DEFAULT 'active',
      is_demo BOOLEAN NOT NULL DEFAULT false,enrolled_course_ids TEXT[] NOT NULL DEFAULT '{}',purchased_product_ids TEXT[] NOT NULL DEFAULT '{}',
      course_progress JSONB NOT NULL DEFAULT '{}',earned_certificates JSONB NOT NULL DEFAULT '[]',payment_history JSONB NOT NULL DEFAULT '[]'
    );
    CREATE TYPE applicant_type AS ENUM ('freelance','enterprise');
    CREATE TYPE approval_status AS ENUM ('En_attente','Approuve','Rejete');
    CREATE TABLE kyc_submissions(id TEXT PRIMARY KEY,applicant_id TEXT REFERENCES users(id),applicant_type applicant_type NOT NULL,status approval_status NOT NULL,company_name TEXT NOT NULL DEFAULT '',submitted_at TIMESTAMP NOT NULL DEFAULT now());
    CREATE TABLE admin_users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password_hash TEXT NOT NULL DEFAULT 'not-a-real-password',
      role TEXT NOT NULL,is_active BOOLEAN NOT NULL DEFAULT true,last_login_at TIMESTAMP,created_at TIMESTAMP NOT NULL DEFAULT now(),updated_at TIMESTAMP NOT NULL DEFAULT now());
    CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT,admin_user_id TEXT,token TEXT UNIQUE NOT NULL,user_agent TEXT,ip_address TEXT,
      expires_at TIMESTAMP NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT now());
    CREATE TABLE notifications(id TEXT PRIMARY KEY,user_id TEXT,title TEXT NOT NULL,message TEXT NOT NULL DEFAULT '',type notification_type NOT NULL DEFAULT 'info',
      link_tab TEXT NOT NULL DEFAULT '',is_read BOOLEAN NOT NULL DEFAULT false,is_global BOOLEAN NOT NULL DEFAULT false,created_at TIMESTAMP NOT NULL DEFAULT now());
    CREATE TABLE rate_limit_counters(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset_at TIMESTAMP NOT NULL,created_at TIMESTAMP NOT NULL);
    CREATE TABLE marketplace_orders(id TEXT PRIMARY KEY,buyer_user_id TEXT,status TEXT,paid_at TIMESTAMP,total_minor INTEGER);
    CREATE TABLE marketplace_order_items(id TEXT PRIMARY KEY,order_id TEXT,item_type TEXT,resource_id TEXT,total_minor INTEGER);
    CREATE TABLE payment_transactions(id TEXT PRIMARY KEY,order_id TEXT,user_id TEXT,provider TEXT,status TEXT,amount_minor INTEGER,gateway_response JSONB NOT NULL DEFAULT '{}');
    CREATE TABLE entitlements(id TEXT PRIMARY KEY,user_id TEXT,resource_type TEXT,resource_id TEXT,source TEXT,metadata JSONB,order_id TEXT,payment_id TEXT,status TEXT,starts_at TIMESTAMP,expires_at TIMESTAMP);
    CREATE TABLE storage_objects(id TEXT PRIMARY KEY,key TEXT UNIQUE NOT NULL,folder TEXT NOT NULL,entity_id TEXT NOT NULL,size INTEGER NOT NULL,content_type TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TIMESTAMP NOT NULL DEFAULT now(),deleted_at TIMESTAMP);
  `);
  await db.exec(await fs.readFile("prisma/migrations/20261231144500_fortia_protection/migration.sql","utf8"));
  const supportMigration=await fs.readFile("prisma/migrations/20261231150000_fortia_assistance/migration.sql","utf8");
  await db.exec(supportMigration);
  await db.exec(supportMigration); // no destructive replay
  await db.exec(await fs.readFile("prisma/migrations/20261231181000_fortia_sandbox_wallet/migration.sql","utf8"));
  const purchaseMigration=await fs.readFile("prisma/migrations/20261231182000_fortia_assistance_course_purchase/migration.sql","utf8");
  await db.exec(purchaseMigration);await db.exec(purchaseMigration);
  const staffIdentityMigration=await fs.readFile("prisma/migrations/20270101150000_fortia_assistance_staff_identity/migration.sql","utf8");
  await db.exec(staffIdentityMigration);await db.exec(staffIdentityMigration);

  eq((await db.query("SELECT count(*)::int AS n FROM fortia_assistance_cases")).rows[0].n,0,"empty fresh migration");
  for(const role of ["anon","authenticated"]){
    await db.exec("SET ROLE "+role);
    await assert.rejects(()=>db.query("SELECT * FROM fortia_assistance_entries"),/permission denied/i);checks++;
    await assert.rejects(()=>db.query("SELECT * FROM fortia_assistance_staff_profiles"),/permission denied/i);checks++;
    await db.exec("RESET ROLE");
  }
  const {NextRequest}=await import("next/server");
  ({prisma}=await import("../lib/prisma.ts"));
  const auth=await import("../lib/services/authSession.ts");
  const list=await import("../app/api/assistance/cases/route.ts");
  const profile=await import("../app/api/assistance/staff-profile/route.ts");
  const detail=await import("../app/api/assistance/cases/[id]/route.ts");
  const send=await import("../app/api/assistance/cases/[id]/messages/route.ts");
  const invite=await import("../app/api/assistance/cases/[id]/invite-instructor/route.ts");
  const close=await import("../app/api/assistance/cases/[id]/close/route.ts");
  const download=await import("../app/api/assistance/cases/[id]/entries/[entryId]/attachment/route.ts");

  const learner={id:randomUUID(),name:"Client fixture",email:"learner@example.invalid"};
  const outsider={id:randomUUID(),name:"Autre client",email:"outsider@example.invalid"};
  const teacher={id:randomUUID(),name:"Formateur fixture",email:"teacher@example.invalid"};
  const replacement={id:randomUUID(),name:"Autre formateur",email:"replacement@example.invalid"};
  const staff={id:randomUUID(),email:"staff@example.invalid",name:"Conseiller",role:"general"};
  const finance={id:randomUUID(),email:"finance@example.invalid",name:"Finance",role:"financier"};
  const supervisor={id:randomUUID(),email:"supervisor@example.invalid",name:"Superviseur",role:"superviseur"};
  const kyc={id:randomUUID(),email:"kyc@example.invalid",name:"KYC",role:"kyc"};
  const conflictStaff={id:randomUUID(),email:teacher.email,name:"Formateur admin",role:"general"};
  for(const user of [learner,outsider,teacher,replacement]){
    await db.query("INSERT INTO users(id,email,name) VALUES($1,$2,$3)",[user.id,user.email,user.name]);
    user.token=await auth.signSessionToken(user.id,user.email);
    await db.query("INSERT INTO sessions(id,user_id,token,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",[randomUUID(),user.id,user.token]);
  }
  for(const user of [staff,finance,supervisor,kyc,conflictStaff]){
    user.bearer=randomUUID()+randomUUID();
    await db.query("INSERT INTO admin_users(id,email,name,role) VALUES($1,$2,$3,$4)",[user.id,user.email,user.name,user.role]);
    await db.query("INSERT INTO sessions(id,admin_user_id,token,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",[randomUUID(),user.id,user.bearer]);
  }
  // Actual additive Protection schema, sandbox reserve with no payout.
  const enrollmentId=randomUUID(),courseId=randomUUID(),offerId=randomUUID(),otherEnrollmentId=randomUUID();
  const amount=[{number:1,amountFcfa:30000,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0},{number:2,amountFcfa:30000,status:"unpaid",releasedFcfa:0,refundedFcfa:0,feeFcfa:0}];
  await db.query("INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details) VALUES($1,$2,$3,'live',1,true,'{}')",[offerId,courseId,teacher.id]);
  for(const [id,owner] of [[enrollmentId,learner],[otherEnrollmentId,outsider]]){
    await db.query("INSERT INTO fortia_protection_enrollments(id,course_id,learner_id,teacher_id,offer_id,offer_version,snapshot,sessions,installments,status) VALUES($1,$2,$3,$4,$5,1,$6::jsonb,$7::jsonb,$8::jsonb,'awaiting_payment')",
      [id,courseId,owner.id,teacher.id,offerId,JSON.stringify({priceFcfa:60000}),JSON.stringify([{id:randomUUID()},{id:randomUUID()}]),JSON.stringify(amount)]);
  }
  await db.query("INSERT INTO fortia_protection_ledger(id,enrollment_id,installment,kind,amount_fcfa) VALUES($1,$2,1,'reserve',30000)",[randomUUID(),enrollmentId]);
  await db.query("UPDATE fortia_protection_enrollments SET status='active',installments=jsonb_set(installments,'{0,status}', '\"reserved\"') WHERE id=$1",[enrollmentId]);
  const ledgerFingerprint=JSON.stringify((await db.query("SELECT * FROM fortia_protection_ledger ORDER BY id")).rows);

  const base="http://localhost:3000";
  async function call(handler,path,user,body,params={},expect=200,extraHeaders={}){
    const headers={...extraHeaders};
    if(user?.token)headers.Cookie="fh_session="+user.token;
    if(user?.bearer)headers.Authorization="Bearer "+user.bearer;
    if(body!==undefined && !(body instanceof FormData))headers["Content-Type"]="application/json";
    const req=new NextRequest(base+path,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
    const res=await handler(req,{params:Promise.resolve(params)});
    const result=await (res.headers.get("content-type")?.includes("application/json")?res.json():res.arrayBuffer());
    eq(res.status,expect,path+" "+JSON.stringify(result));
    pass(res.headers.get("cache-control")?.includes("no-store"),"private no-store for "+path);
    return {res,result,data:result?.data};
  }
  const root="/api/assistance/cases";
  const item=(id)=>root+"/"+id;
  const dep=(id)=>({id});
  const note=(body,extra={})=>({requestId:randomUUID(),body,...extra});
  await call(list.GET,root,null,undefined,{},401);
  const initial={requestId:randomUUID(),category:"other",subject:"Private support",body:"Première question"};
  const ordinary=(await call(list.POST,root,learner,initial,{},201)).data.case.id;
  eq((await call(list.POST,root,learner,initial)).data.case.id,ordinary,"case idempotence");
  eq((await call(detail.GET,item(ordinary),learner,undefined,dep(ordinary))).data.entries.length,1,"initial message once");
  await call(detail.GET,item(ordinary),outsider,undefined,dep(ordinary),404);
  // Every ordinary category delivers a real initial message to the human queue.
  const createdTopics=[];
  for(const [category,subject] of [["account","Mon compte"],["purchase","Achat ou paiement"],["training","Ma formation"],["other","Autre question"]]){
    const payload={requestId:randomUUID(),category,subject,body:"Question "+subject};
    const result=(await call(list.POST,root,replacement,payload,{},201)).data;
    createdTopics.push(result.case.id);
    eq(result.case.lastSenderRole,"learner","new case still pending human staff");
    const thread=(await call(detail.GET,item(result.case.id),replacement,undefined,dep(result.case.id))).data;
    eq(thread.entries.length,1,"no artificial reply");
    eq(thread.entries[0].body,payload.body,"submitted first message stored");
    eq(thread.entries[0].authorKind,"human","ordinary actor identity");
  }
  const queue=(await call(list.GET,root+"?staff=1&status=pending",staff,undefined)).data.cases;
  for(const id of createdTopics)pass(queue.some(c=>c.id===id),"new topic visible in human queue");
  const aliasPath="/api/assistance/staff-profile?staff=1";
  eq((await call(profile.GET,aliasPath,staff,undefined)).data.displayName,"Équipe Fortia","default generic public label");
  await call(profile.GET,"/api/assistance/staff-profile",learner,undefined,{},403);
  await call(profile.POST,aliasPath,supervisor,{displayName:"Faux nom"},{},403);
  await call(profile.POST,aliasPath,finance,{displayName:"Faux nom"},{},403);
  await call(profile.POST,aliasPath,staff,{displayName:"Fortia Assistant IA"},{},400);
  await call(profile.POST,aliasPath,staff,{displayName:"name@example.invalid"},{},400);
  await call(profile.POST,aliasPath,staff,{displayName:"Amina",adminId:finance.id},{},400);
  await call(profile.POST,aliasPath,staff,{displayName:"Amina"}, {},403,{Origin:"https://evil.invalid"});
  eq((await call(profile.POST,aliasPath,staff,{displayName:"Amina"})).data.displayName,"Amina","staff chooses own alias");
  const named=createdTopics[0];
  await call(send.POST,item(named)+"/messages",replacement,note("Imitation",{authorKind:"ai",publicAuthorName:"Fortia Assistant IA"}),dep(named),400);
  const firstAnswer=(await call(send.POST,item(named)+"/messages?staff=1",staff,note("Réponse humaine"),dep(named),201)).data.entry;
  eq(firstAnswer.publicAuthorName,"Amina","public name on actual reply");
  eq(firstAnswer.authorKind,"human","explicit human identity");
  const answered=(await call(list.GET,root+"?staff=1&status=pending",staff,undefined)).data.cases;
  pass(!answered.some(c=>c.id===named),"answered dossier exits pending queue");
  await call(profile.POST,aliasPath,staff,{displayName:"Binta"});
  const threadAfterRename=(await call(detail.GET,item(named),replacement,undefined,dep(named))).data;
  eq(threadAfterRename.entries[1].publicAuthorName,"Amina","old message identity immutable");
  pass(!JSON.stringify(threadAfterRename).includes(staff.email),"private agent email never exposed");
  const reply2=(await call(send.POST,item(named)+"/messages?staff=1",staff,note("Deuxième réponse"),dep(named),201)).data.entry;
  eq(reply2.publicAuthorName,"Binta","new reply takes new alias");
  await call(send.POST,item(named)+"/messages",replacement,note("Autre question"),dep(named),201);
  pass((await call(list.GET,root+"?staff=1&status=pending",staff,undefined)).data.cases.some(c=>c.id===named),"new message returns to human queue");

  await call(send.POST,item(ordinary)+"/messages",outsider,note("intrusion"),dep(ordinary),404);
  await call(list.POST,root,learner,{...initial,requestId:randomUUID()}, {},403,{Origin:"https://evil.invalid"});
  await call(list.POST,root,learner,{...initial,requestId:randomUUID(),category:"dispute",enrollmentId:otherEnrollmentId},{},404);
  const disputedRequest={requestId:randomUUID(),category:"dispute",subject:"PRIVATE SUBJECT DO NOT SHARE",body:"PRIVATE FIRST MESSAGE",enrollmentId};
  await call(list.POST,root,learner,disputedRequest,{},409);
  // Core has opened the dispute; Assistance is allowed to link, not create the freeze.
  await db.query("UPDATE fortia_protection_enrollments SET status='disputed',dispute='{\"reason\":\"fixture incident\"}' WHERE id=$1",[enrollmentId]);
  const disputed=(await call(list.POST,root,learner,disputedRequest,{},201)).data.case.id;
  const secondDispute={...disputedRequest,requestId:randomUUID(),body:"PRIVATE SECOND DEMAND"};
  eq((await call(list.POST,root,learner,secondDispute)).data.case.id,disputed,"one open support case per confirmed dispute");
  eq((await call(list.POST,root,learner,secondDispute)).data.case.id,disputed,"replay same contextual case");
  eq((await call(detail.GET,item(disputed),learner,undefined,dep(disputed))).data.entries.filter(e=>e.body===secondDispute.body).length,1,"linked new text delivered exactly once");
  const disputes=await call(list.GET,root,learner,undefined);
  pass(disputes.data.cases.some(c=>c.id===disputed&&c.disputeState==="open"),"real core state reported");
  eq((await call(list.GET,root,teacher,undefined)).data.cases.length,0,"uninvited teacher sees no cases");
  await call(detail.GET,item(disputed),teacher,undefined,dep(disputed),404);
  await call(invite.POST,item(disputed)+"/invite-instructor",learner,{},dep(disputed),403);
  await call(list.GET,root+"?staff=1",finance,undefined,{},403);
  await call(list.GET,root+"?staff=1",kyc,undefined,{},403);
  await call(list.GET,root+"?staff=1",{token:learner.token,bearer:staff.bearer},undefined,{},401);
  eq((await call(list.GET,root+"?staff=1",supervisor,undefined)).data.writable,false,"supervisor read only");
  await call(send.POST,item(disputed)+"/messages?staff=1",supervisor,note("write attempt"),dep(disputed),403);
  await call(detail.GET,item(disputed)+"?staff=1",conflictStaff,undefined,dep(disputed),404);
  const privateReply=note("PRIVATE STAFF RESPONSE");
  await call(send.POST,item(disputed)+"/messages?staff=1",staff,privateReply,dep(disputed),201);
  await call(send.POST,item(disputed)+"/messages?staff=1",staff,privateReply,dep(disputed),200);
  eq((await db.query("SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND link_tab=$2",[learner.id,"assistance:"+disputed])).rows[0].n,1,"message replay no duplicate notification");
  await call(send.POST,item(disputed)+"/messages",learner,note("not shareable yet",{shared:true}),dep(disputed),409);
  await call(invite.POST,item(disputed)+"/invite-instructor?staff=1",staff,{},dep(disputed));
  await call(invite.POST,item(disputed)+"/invite-instructor?staff=1",staff,{},dep(disputed));
  const visible=(await call(detail.GET,item(disputed),teacher,undefined,dep(disputed))).data;
  eq(visible.case.subject,"Litige de formation","instructor cannot read private subject");
  eq((await call(list.GET,root+"?q=PRIVATE%20SUBJECT",teacher,undefined)).data.cases.length,0,"private subject isn't discoverable by search");
  eq((await call(list.GET,root+"?q=Litige%20de%20formation",teacher,undefined)).data.cases[0].id,disputed,"teacher searches visible subject");
  eq((await call(list.GET,root+"?q=PRIVATE%20SUBJECT",learner,undefined)).data.cases[0].id,disputed,"owner searches their own subject");
  eq((await call(list.GET,root+"?staff=1&enrollmentId="+enrollmentId,staff,undefined)).data.cases.length,1,"staff filters by related enrollment");
  eq((await call(list.GET,root+"?enrollmentId="+enrollmentId,outsider,undefined)).data.cases.length,0,"enrollment filter cannot bypass access");
  await call(list.GET,root+"?enrollmentId=bad",learner,undefined,{},400);
  eq(visible.entries.length,1,"teacher sees only invitation");
  pass(!JSON.stringify(visible).includes("PRIVATE"),"no pre-invitation leakage");
  await call(send.POST,item(disputed)+"/messages",learner,note("PRIVATE POST INVITATION"),dep(disputed),201);
  await call(send.POST,item(disputed)+"/messages",learner,note("SHARED EVIDENCE TEXT",{kind:"evidence",shared:true}),dep(disputed),201);
  await call(send.POST,item(disputed)+"/messages",teacher,note("Teacher evidence",{kind:"evidence"}),dep(disputed),201);
  const teacherView=(await call(detail.GET,item(disputed),teacher,undefined,dep(disputed))).data;
  pass(teacherView.entries.some(e=>e.body==="SHARED EVIDENCE TEXT"),"explicit share visible");
  pass(teacherView.entries.some(e=>e.body==="Teacher evidence"&&e.shared),"teacher evidence always shared");
  pass(!JSON.stringify(teacherView).includes("PRIVATE"),"ongoing private thread isolated");

  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==","base64");
  function proof(bytes,shared,name="proof.png",type="image/png"){
    const form=new FormData();form.set("requestId",randomUUID());form.set("body","document fixture");form.set("shared",String(shared));form.set("file",new File([bytes],name,{type}));return form;
  }
  const beforeStorage=storageRequests.length;
  await call(send.POST,item(disputed)+"/messages",learner,proof(Buffer.from("<svg onload='alert(1)'></svg>"),false),dep(disputed),400);
  eq(storageRequests.length,beforeStorage,"fake image never sent to storage");
  const privateFile=(await call(send.POST,item(disputed)+"/messages",learner,proof(png,false),dep(disputed),201)).data.entry;
  pass(!JSON.stringify(privateFile).includes("support-evidence/"),"no storage key in response");
  const filePath=(entry)=>item(disputed)+"/entries/"+entry.id+"/attachment";
  const fileParams=(entry)=>({id:disputed,entryId:entry.id});
  await call(download.GET,filePath(privateFile),teacher,undefined,fileParams(privateFile),404);
  await call(download.GET,filePath(privateFile),outsider,undefined,fileParams(privateFile),404);
  const received=await call(download.GET,filePath(privateFile),learner,undefined,fileParams(privateFile));
  eq(Buffer.from(received.result),png,"private proof bytes");
  pass(received.res.headers.get("content-disposition")?.startsWith("attachment;"),"never inline");
  eq(received.res.headers.get("x-content-type-options"),"nosniff","never MIME-sniffed");
  await call(download.GET,filePath(privateFile)+"?staff=1",staff,undefined,fileParams(privateFile));
  const sharedFile=(await call(send.POST,item(disputed)+"/messages",learner,proof(png,true),dep(disputed),201)).data.entry;
  await call(download.GET,filePath(sharedFile),teacher,undefined,fileParams(sharedFile));
  const key=[...objects.keys()][0];objects.set(key,Buffer.from(png.map((byte,i)=>i===10?byte^1:byte)));
  await call(download.GET,filePath(privateFile),learner,undefined,fileParams(privateFile),409);
  pass(storageRequests.every(r=>r.key.startsWith("/fortia-private-test/support-evidence/")),"all evidence stored privately on the local mock only");

  await call(close.POST,item(disputed)+"/close?staff=1",staff,{reason:"Tried to close unresolved dispute"},dep(disputed),409);
  // Core reassignment changes the responsible instructor. The previous participant loses access.
  await db.query("UPDATE fortia_protection_enrollments SET teacher_id=$1 WHERE id=$2",[replacement.id,enrollmentId]);
  await call(detail.GET,item(disputed),teacher,undefined,dep(disputed),404);
  eq((await call(list.GET,root,teacher,undefined)).data.cases.length,0,"old teacher absent");
  await call(detail.GET,item(disputed),replacement,undefined,dep(disputed),404);
  await call(invite.POST,item(disputed)+"/invite-instructor?staff=1",staff,{},dep(disputed));
  const replacementView=(await call(detail.GET,item(disputed),replacement,undefined,dep(disputed))).data;
  eq(replacementView.entries.length,1,"new instructor cannot read earlier instructor history");
  await call(download.GET,filePath(sharedFile),replacement,undefined,fileParams(sharedFile),404);

  await db.query("UPDATE fortia_protection_enrollments SET status='active',dispute='{\"reason\":\"fixture resolved\",\"resolvedAt\":\"2026-12-31T15:00:00Z\"}' WHERE id=$1",[enrollmentId]);
  await call(close.POST,item(disputed)+"/close?staff=1",staff,{reason:"Traitement terminé"},dep(disputed));
  await call(send.POST,item(disputed)+"/messages",learner,note("after close"),dep(disputed),403);
  await call(close.POST,item(ordinary)+"/close",learner,{reason:"Merci"},dep(ordinary));
  eq(JSON.stringify((await db.query("SELECT * FROM fortia_protection_ledger ORDER BY id")).rows),ledgerFingerprint,"Assistance never mutates sandbox ledger");
  // A paid self-paced course complaint must be bound to the exact buyer/order item/active right.
  const purchaseCourse=randomUUID(),purchaseOrder=randomUUID(),purchasePayment=randomUUID(),rightId=randomUUID();
  const purchaseQuery=root+"?courseId="+purchaseCourse+"&purchaseIssue=1";
  const issue={requestId:randomUUID(),category:"training",subject:"Signalement de formation achetée",body:"Une leçon manque",courseId:purchaseCourse};
  await db.query("INSERT INTO marketplace_orders VALUES($1,$2,'Paye',now(),5000)",[purchaseOrder,learner.id]);
  await db.query("INSERT INTO marketplace_order_items VALUES($1,$2,'course',$3,5000)",[randomUUID(),purchaseOrder,purchaseCourse]);
  await db.query("INSERT INTO payment_transactions(id,order_id,user_id,provider,status,amount_minor) VALUES($1,$2,$3,'fixture','Valide',5000)",[purchasePayment,purchaseOrder,learner.id]);
  await db.query("INSERT INTO entitlements VALUES($1,$2,'course',$3,'order','{}',$4,$5,'active',now()-interval '1 day',NULL)",[rightId,learner.id,purchaseCourse,purchaseOrder,purchasePayment]);
  eq((await call(list.GET,purchaseQuery,learner,undefined)).data.purchaseEligible,true,"verified paid buyer");
  eq((await call(list.GET,purchaseQuery,outsider,undefined)).data.purchaseEligible,false,"outsider cannot verify purchase");
  await call(list.POST,root,outsider,issue,{},404);
  await call(list.POST,root,outsider,{...issue,orderId:purchaseOrder}, {},400);
  await db.query("UPDATE marketplace_order_items SET total_minor=0 WHERE order_id=$1",[purchaseOrder]);
  eq((await call(list.GET,purchaseQuery,learner,undefined)).data.purchaseEligible,false,"free item not eligible");
  await db.query("UPDATE marketplace_order_items SET total_minor=5000 WHERE order_id=$1",[purchaseOrder]);
  await db.query("UPDATE payment_transactions SET user_id=$1 WHERE id=$2",[outsider.id,purchasePayment]);
  eq((await call(list.GET,purchaseQuery,learner,undefined)).data.purchaseEligible,false,"wrong payer not eligible");
  await db.query("UPDATE payment_transactions SET user_id=$1 WHERE id=$2",[learner.id,purchasePayment]);
  await db.query("UPDATE entitlements SET status='revoked' WHERE id=$1",[rightId]);
  eq((await call(list.GET,purchaseQuery,learner,undefined)).data.purchaseEligible,false,"revoked right not eligible");
  await db.query("UPDATE entitlements SET status='active' WHERE id=$1",[rightId]);
  // Reset fixture rate counter, not a production bypass.
  await db.query("DELETE FROM rate_limit_counters");
  const purchaseCase=(await call(list.POST,root,learner,issue,{},201)).data.case;
  eq(purchaseCase.purchaseCourseId,purchaseCourse,"course verified");
  eq(purchaseCase.purchaseOrderId,purchaseOrder,"server-selected order");
  eq((await call(list.POST,root,learner,{...issue,requestId:randomUUID()})).data.case.id,purchaseCase.id,"one open complaint per purchase");
  eq((await call(list.GET,purchaseQuery,learner,undefined)).data.cases.length,1,"exact purchase filter");
  await call(detail.GET,item(purchaseCase.id),outsider,undefined,dep(purchaseCase.id),404);
  await call(detail.GET,item(purchaseCase.id),teacher,undefined,dep(purchaseCase.id),404);
  const staffPurchase=(await call(detail.GET,item(purchaseCase.id)+"?staff=1",staff,undefined,dep(purchaseCase.id))).data.case;
  eq(staffPurchase.purchaseOrderId,purchaseOrder,"staff context");
  eq(staffPurchase.canInvite,false,"no participant sharing for ordinary purchase");
  await call(send.POST,item(purchaseCase.id)+"/messages?staff=1",staff,note("Nous examinons votre cours"),dep(purchaseCase.id),201);
  await call(close.POST,item(purchaseCase.id)+"/close?staff=1",staff,{reason:"Contenu corrigé"},dep(purchaseCase.id));
  eq((await db.query("SELECT status FROM marketplace_orders WHERE id=$1",[purchaseOrder])).rows[0].status,"Paye","order never changed");
  eq((await db.query("SELECT status FROM payment_transactions WHERE id=$1",[purchasePayment])).rows[0].status,"Valide","payment never changed");
  eq(JSON.stringify((await db.query("SELECT * FROM fortia_protection_ledger ORDER BY id")).rows),ledgerFingerprint,"ordinary complaint does not touch funds");
  const notifications=(await db.query("SELECT message,link_tab FROM notifications")).rows;
  pass(notifications.every(n=>n.message==="Ouvrez votre dossier privé dans Fortia Hub."),"notifications contain no private message content");
  // Revocation is checked server-side, not cached.
  await db.query("DELETE FROM sessions WHERE user_id=$1",[learner.id]);
  await call(detail.GET,item(disputed),learner,undefined,dep(disputed),401);
  await db.query("UPDATE users SET account_status='blocked' WHERE id=$1",[replacement.id]);
  await call(detail.GET,item(disputed),replacement,undefined,dep(disputed),401);
  await assert.rejects(()=>db.query("INSERT INTO fortia_assistance_entries(id,case_id,actor_id,actor_role,request_id,body,kind) VALUES($1,$2,$3,'instructor',$4,'bad','message')",[randomUUID(),disputed,teacher.id,randomUUID()]),/check constraint/i);checks++;
  await assert.rejects(()=>db.query("UPDATE fortia_assistance_entries SET body='edited' WHERE case_id=$1",[disputed]),/immutable/i);checks++;
  console.log("FORTIA ASSISTANCE ISOLATED: "+checks+" checks passed; real route handlers, actual additive migrations, private local S3 mock, no external sends or production data.");
} finally {
  if(prisma)await prisma.$disconnect().catch(()=>{});
  await socket.stop().catch(()=>{});
  await db.close().catch(()=>{});
  await new Promise(resolve=>mockS3.close(resolve));
}

