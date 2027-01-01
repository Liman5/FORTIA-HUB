// Full embedded, in-memory migration replay; ignores all application credentials.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
const root=path.resolve("prisma/migrations");
const names=fs.readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
const db=new PGlite();
try{
 await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
 for(const name of names){
  if(name==="20261231180000_fortia_protection_alternative_slots"){
   // The old single-mode schema must still reject a duplicate before the upgrade.
   await db.exec("INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details) VALUES('legacy-offer','legacy-course','teacher','live',7,true,'{\"priceFcfa\":60001}')");
   await assert.rejects(()=>db.exec("INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details) VALUES('alternative-offer','legacy-course','teacher','live',1,true,'{}')"),/unique|duplicate/i);
  }
  const sql=fs.readFileSync(path.join(root,name,"migration.sql"),"utf8");
  try{await db.exec(sql);console.log("Replay "+name+": OK");}catch(err){throw new Error("Replay failed "+name+" : "+err.message,{cause:err})}
  if(name==="20261231180000_fortia_protection_alternative_slots"){
   await db.exec("INSERT INTO fortia_protection_offers(id,course_id,teacher_id,mode,version,active,details) VALUES('alternative-offer','legacy-course','teacher','live',1,true,'{\"priceFcfa\":72000}')");
   const preserved=await db.query("SELECT id,version,details FROM fortia_protection_offers WHERE course_id='legacy-course' ORDER BY id");
   assert.deepEqual(preserved.rows,[{id:"alternative-offer",version:1,details:{priceFcfa:72000}},{id:"legacy-offer",version:7,details:{priceFcfa:60001}}]);
   assert.equal((await db.query("SELECT count(*)::int n FROM pg_constraint WHERE conrelid='fortia_protection_enrollments'::regclass AND confrelid='fortia_protection_offers'::regclass AND contype='f'")).rows[0].n,1);
   console.log("Legacy offer version and enrollment FK preserved; alternate slot accepted.");
  }
 }
 const tables=await db.query("SELECT relname,relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (relname LIKE 'fortia_protection_%' OR relname LIKE 'fortia_assistance_%') ORDER BY relname");
 assert.ok(tables.rows.length>=8);
 for(const t of tables.rows){
  assert.equal(t.relrowsecurity,true,t.relname+" RLS");
  const grants=await db.query("SELECT has_table_privilege('anon', $1, 'SELECT') as a,has_table_privilege('authenticated',$1,'INSERT') as b,has_table_privilege('authenticated',$1,'UPDATE') as c,has_table_privilege('authenticated',$1,'DELETE') as d",[t.relname]);
  assert.deepEqual(grants.rows[0],{a:false,b:false,c:false,d:false});
 }
 for(const name of ["fortia_protection_ledger","fortia_protection_enrollments","fortia_assistance_cases","fortia_assistance_entries","fortia_assistance_staff_profiles","fortia_protection_notification_outbox"]){
   assert.equal((await db.query("SELECT count(*)::int n FROM "+name)).rows[0].n,0);
 }
 console.log(names.length+" migrations, "+tables.rows.length+" private tables; no direct grants or test entries.");
 for(const name of names.filter(n=>n.startsWith("20261231")||n==="20270101150000_fortia_assistance_staff_identity")){await db.exec(fs.readFileSync(path.join(root,name,"migration.sql"),"utf8"));console.log("Repeat "+name+": OK")}
}finally{await db.close()}
