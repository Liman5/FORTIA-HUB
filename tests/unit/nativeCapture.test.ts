import assert from "node:assert/strict";
import {test} from "node:test";
import {requestNativeCapture} from "../../lib/services/nativeCapture";

test("native capture waits for exact acknowledgment and releases only after two frame callbacks",async()=>{
 const frameCallbacks:FrameRequestCallback[]=[];
 const globals=globalThis as unknown as {window?:unknown;requestAnimationFrame?:unknown};
 const previousWindow=globals.window,previousRaf=globals.requestAnimationFrame;
 const messages:string[]=[];
 const native={onmessage:null as ((ev:{data:unknown})=>void)|null,postMessage(message:string){messages.push(message);}};
 try{
  globals.window={FortiaCaptureBridge:native};
  globals.requestAnimationFrame=(fn:FrameRequestCallback)=>{frameCallbacks.push(fn);return frameCallbacks.length;};
  let settled=false;
  const promise=requestNativeCapture(true).then(result=>{settled=true;return result;});
  assert.equal(messages.length,1);const token=messages[0].slice(6);
  native.onmessage?.({data:"other-ffffffffffffffff:ready"});await Promise.resolve();assert.equal(settled,false);
  native.onmessage?.({data:token+":ready"});const lease=await promise;assert.equal(settled,true);
  lease.release();lease.release();assert.equal(messages.length,1);assert.equal(frameCallbacks.length,1);
  frameCallbacks.shift()?.(0);assert.equal(messages.length,1);
  frameCallbacks.shift()?.(0);assert.deepEqual(messages,["begin:"+token,"end:"+token]);
 }finally{globals.window=previousWindow;globals.requestAnimationFrame=previousRaf;}
});
test("native missing bridge and explicit denial fail closed while browser remains usable",async()=>{
 const globals=globalThis as unknown as {window?:unknown};
 const previous=globals.window;
 try{
  globals.window={};await assert.rejects(()=>requestNativeCapture(true),/Mettez à jour/);
  const native={onmessage:null as ((ev:{data:unknown})=>void)|null,postMessage(message:string){queueMicrotask(()=>native.onmessage?.({data:message.slice(6)+":denied"}));}};
  globals.window={FortiaCaptureBridge:native};
  await assert.rejects(()=>requestNativeCapture(true),/indisponible/);
  globals.window={};
  const web=await requestNativeCapture(false);assert.equal(typeof web.release,"function");web.release();
 }finally{globals.window=previous;}
});
