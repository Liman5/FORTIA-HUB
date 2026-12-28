import assert from "node:assert/strict";
import {test} from "node:test";
import {leaseOwner, offlineLeaseState, localAccountOwner, OFFLINE_LEASE_KEY, OFFLINE_TTL_MS} from "../../lib/services/offlineSession";
import {downloadMime,offlineRecordStatus,type OfflineVideoRecord} from "../../lib/services/offlineVideo";

const now=1_900_000_000_000;
function storage(owner:string,logged=true,profile=owner,checkedAt=now){
  const values:Record<string,string>={"fortia_user_logged_in":String(logged),"fortia_user_profile":JSON.stringify({id:profile}),[OFFLINE_LEASE_KEY]:JSON.stringify({owner,checkedAt})};
  return {getItem:(key:string)=>values[key]??null};
}
test("offline lease is scoped to the verified account, never a logged-out or different profile",()=>{
  assert.equal(leaseOwner(storage("A"),now),"A");
  assert.equal(leaseOwner(storage("A",false),now),null);
  assert.equal(leaseOwner(storage("A",true,"B"),now),null);
  assert.equal(leaseOwner(storage("A",true,"A",now-1),now+OFFLINE_TTL_MS),null);
  assert.equal(leaseOwner(storage("A",true,"A",now+1),now),null);
  assert.equal(leaseOwner(storage("A",true,"A",now-OFFLINE_TTL_MS),now),"A");
});
const base:OfflineVideoRecord={key:"fh_A_C_L",userId:"A",courseId:"C",lessonId:"L",videoUrl:"",contentType:"video/mp4",videoProtected:false,salt:"",iv:"",data:new ArrayBuffer(0),size:500,source:"https://fixture.invalid/audio",grantVersion:1,authorizedAt:now-1,savedAt:now,chunks:2,received:500};
test("only completed, nonexpired passive media is playable",()=>{
  assert.equal(offlineRecordStatus(base,now),"ready");
  assert.equal(offlineRecordStatus({...base,received:499},now),"partial");
  assert.equal(offlineRecordStatus({...base,chunks:0,received:0},now),"broken");
  assert.equal(offlineRecordStatus({...base,contentType:"text/html"},now),"broken");
  assert.equal(offlineRecordStatus(base,now+OFFLINE_TTL_MS+1),"expired");
  assert.equal(offlineRecordStatus(base,now-1),"broken");
  assert.equal(offlineRecordStatus({...base,grantVersion:undefined},now),"unverified");
  assert.equal(offlineRecordStatus({...base,chunks:undefined,received:undefined,data:new ArrayBuffer(528)},now),"ready");
  assert.equal(downloadMime("application/octet-stream","pdf"),"application/pdf");
  assert.throws(()=>downloadMime("text/html","pdf"));
  assert.throws(()=>downloadMime("image/svg+xml","video"));
});

test("offline empty states are distinct and never authorize from identity alone",()=>{
  assert.equal(offlineLeaseState(storage("A",false),now),"signed-out");
  assert.equal(offlineLeaseState(storage("A",true,"B"),now),"invalid");
  assert.equal(offlineLeaseState(storage("A",true,"A",now-OFFLINE_TTL_MS-1),now),"expired");
  const missing={getItem:(key:string)=>key===OFFLINE_LEASE_KEY?null:storage("A").getItem(key)};
  assert.equal(localAccountOwner(missing),"A");
  assert.equal(offlineLeaseState(missing,now),"missing");
  assert.equal(leaseOwner(missing,now),null);
  const locked={getItem:(key:string)=>key==="fortia:offline-locked-v1"?"A":storage("A").getItem(key)};
  assert.equal(offlineLeaseState(locked,now),"locked");
  assert.equal(leaseOwner(locked,now),null);
});