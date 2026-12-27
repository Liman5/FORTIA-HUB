import {test} from "node:test";
import assert from "node:assert/strict";
import {asset,normalize,totals,durationSeconds,cleanXof,fits} from "../../lib/data/studio";
import {due} from "../../lib/modules/academy/revenue";
const demo={kind:"demo",seconds:30,mime:"video/mp4",id:crypto.randomUUID(),size:30*1048576};
test("Démo MP4 aux limites exactes",()=>{assert.ok(asset.safeParse(demo).success);for(const change of [{seconds:30.01},{seconds:0},{size:demo.size+1},{mime:"video/webm"}])assert.ok(!asset.safeParse({...demo,...change}).success)});
test("Prix entiers et normalisation des sous-catégories",()=>{assert.equal(cleanXof("0015 000"),"15000");assert.equal(cleanXof("000"),"0");assert.equal(normalize("Éco-nomie"),normalize("economie"))});
test("Durées et inventaire",()=>{assert.equal(durationSeconds("1 h 5 min 2 s"),3902);assert.deepEqual(totals([{lessons:[{kind:"video",seconds:40},{kind:"pdf",seconds:300}]},{lessons:[{kind:"audio",seconds:20}]}],[demo]),{seconds:360,lessons:3,videos:1,docs:1,size:demo.size})});
test("Le quota tient compte des réservations concurrentes",()=>{assert.ok(fits(0,0,1024**3,1));assert.ok(!fits(0,1,1024**3,1))});
test("Les blocages et remboursements ne deviennent jamais disponibles par échéance",()=>{const now=new Date(1000000000);for(const status of ["blocked","refunded","pending:invalid","available","pending:"+new Date(+now+1).toISOString()])assert.ok(!due(status,now));assert.ok(due("pending:"+now.toISOString(),now))})

import { cleanupStorage } from "../../lib/server/maintenance";
import { requiresRetentionAudit } from "../../lib/data/storageRetention";
import { prisma } from "../../lib/prisma";
test("Heuristic sweep never authorizes physical deletion of even a candidate",async t=>{
  const query=prisma.$queryRawUnsafe;
  const original=prisma.storageObject.findMany;
  t.after(()=>{prisma.$queryRawUnsafe=query; prisma.storageObject.findMany=original});
  const folders=["course-media","course-previews","course-preview-staging","studio-staging","product-files","kyc-documents","certificates"];
  const now=new Date(Date.now()-72*3600*1000);
  prisma.storageObject.findMany=(async()=>[...folders.map(folder=>({key:folder+"/e/f",size:10,createdAt:now})),{key:"site-media/e/f",size:20,createdAt:now}]) as any;
  prisma.$queryRawUnsafe=(async()=>[]) as any;
  for(const folder of folders)assert.ok(requiresRetentionAudit(folder));
  const result=await cleanupStorage({dryRun:false,minAgeHours:24});
  assert.equal(result.dryRun,true);
  assert.equal(result.deletionBlocked,true);
  assert.equal(result.orphanCount,1);
  assert.equal(result.deletedCount,0);
  assert.equal(result.samples[0]?.key,"site-media/e/f");
  const simulated=await cleanupStorage({dryRun:true,minAgeHours:24});
  assert.equal(simulated.deletionBlocked,false);
  assert.equal(simulated.deletedCount,0);
});