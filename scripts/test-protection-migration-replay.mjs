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
  const sql=fs.readFileSync(path.join(root,name,"migration.sql"),"utf8");
  try{await db.exec(sql);console.log("Replay "+name+": OK");}catch(err){throw new Error("Replay failed "+name+" : "+err.message,{cause:err})}
 }
 const tables=await db.query("SELECT relname,relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND (relname LIKE 'fortia_protection_%' OR relname LIKE 'fortia_assistance_%') ORDER BY relname");
 assert.ok(tables.rows.length>=8);
 for(const t of tables.rows){
  assert.equal(t.relrowsecurity,true,t.relname+" RLS");
  const grants=await db.query("SELECT has_table_privilege('anon', $1, 'SELECT') as a,has_table_privilege('authenticated',$1,'INSERT') as b,has_table_privilege('authenticated',$1,'UPDATE') as c,has_table_privilege('authenticated',$1,'DELETE') as d",[t.relname]);
  assert.deepEqual(grants.rows[0],{a:false,b:false,c:false,d:false});
 }
 for(const name of ["fortia_protection_ledger","fortia_protection_enrollments","fortia_assistance_cases","fortia_assistance_entries","fortia_protection_notification_outbox"]){
   assert.equal((await db.query("SELECT count(*)::int n FROM "+name)).rows[0].n,0);
 }
 console.log(names.length+" migrations, "+tables.rows.length+" private tables; no direct grants or test entries.");
 for(const name of names.filter(n=>n.startsWith("20261231"))){await db.exec(fs.readFileSync(path.join(root,name,"migration.sql"),"utf8"));console.log("Repeat "+name+": OK")}
}finally{await db.close()}
