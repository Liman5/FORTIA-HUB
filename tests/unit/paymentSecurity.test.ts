import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {assertPaymentEvent} from "../../lib/modules/payments/webhooks";
import {strictMinorFromMajor,strictCurrency} from "../../lib/modules/payments/money";
import {stripeProvider} from "../../lib/modules/payments/providers/stripe";
import {verifiedSaspaySession} from "../../lib/modules/payments/providers/saspay";
import {recordedPaymentMode} from "../../lib/modules/payments/providerMode";
import type {ParsedProviderEvent} from "../../lib/modules/payments/types";
const payment={id:"synthetic",provider:"stripe",providerRef:"session",currency:"USD",amountMinor:1000};
const event:ParsedProviderEvent={eventId:"e",type:"payment_succeeded",providerRef:"session",paymentId:"synthetic",currency:"USD",amountMinor:1000,raw:{}};
test("reject missing, wrong, zero, fractional and oversized amounts; never fallback currency",()=>{
 assert.doesNotThrow(()=>assertPaymentEvent("stripe",event,payment));
 for(const amountMinor of [undefined,0,-1,999,1000.1,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>assertPaymentEvent("stripe",{...event,amountMinor},payment));
 for(const currency of [undefined,"XOF","invalid",""])assert.throws(()=>assertPaymentEvent("stripe",{...event,currency},payment));
 for(const altered of [{providerRef:""},{providerRef:"other"},{paymentId:"other"}])assert.throws(()=>assertPaymentEvent("stripe",{...event,...altered},payment));
 assert.equal(strictCurrency("invalid"),null);
 assert.equal(strictMinorFromMajor("10.00","USD"),1000);
 assert.equal(strictMinorFromMajor("10.001","USD"),undefined);
 assert.equal(strictMinorFromMajor("10.25","XOF"),undefined);
});
test("signed Stripe checkout not paid is ignored; signed paid event binds amount and session",async()=>{
 const oldKey=process.env.STRIPE_SECRET_KEY,oldSecret=process.env.STRIPE_WEBHOOK_SECRET;
 process.env.STRIPE_SECRET_KEY="sk_test_synthetic";process.env.STRIPE_WEBHOOK_SECRET="whsec_synthetic";
 try {
  for(const payment_status of ["unpaid","paid"]){
   const body=JSON.stringify({id:"evt_test",type:"checkout.session.completed",data:{object:{id:"session",payment_status,amount_total:1000,currency:"usd",client_reference_id:"synthetic",metadata:{paymentId:"synthetic"}}}});
   const timestamp=Math.floor(Date.now()/1000);const signature=createHmac("sha256","whsec_synthetic").update(`${timestamp}.${body}`).digest("hex");
   const result=await stripeProvider.verifyWebhook(body,new Headers({"stripe-signature":`t=${timestamp},v1=${signature}`}));
   assert.equal(result.type,payment_status==="paid"?"payment_succeeded":"ignored");
   if(payment_status==="paid")assert.doesNotThrow(()=>assertPaymentEvent("stripe",result,payment));
  }
 } finally {if(oldKey===undefined)delete process.env.STRIPE_SECRET_KEY;else process.env.STRIPE_SECRET_KEY=oldKey;if(oldSecret===undefined)delete process.env.STRIPE_WEBHOOK_SECRET;else process.env.STRIPE_WEBHOOK_SECRET=oldSecret;}
});
test("SasPay verification requires requested amount, session, metadata and success",()=>{
 const session={id:"session",amount:"10.00",currency:"USD",metadata:{paymentId:"synthetic"},status:"PAID",transactionStatus:"SUCCESS",transactionReference:"txn",paidAt:null};
 assert.equal(verifiedSaspaySession(session,payment),true);
 for(const altered of [{id:"other"},{amount:"0"},{amount:"10.001"},{currency:"XOF"},{metadata:{paymentId:"other"}},{status:"PENDING",transactionStatus:"PENDING"}])assert.equal(verifiedSaspaySession({...session,...altered},payment),false);
});
test("historic and sandbox payments cannot be inferred live",()=>{
 assert.equal(recordedPaymentMode({provider:"stripe",gatewayResponse:{mode:"live"}}),"unclassified");
 assert.equal(recordedPaymentMode({provider:"sandbox",gatewayResponse:{fortiaPaymentMode:"live"}}),"sandbox");
 assert.equal(recordedPaymentMode({provider:"stripe",gatewayResponse:{fortiaPaymentMode:"sandbox"}}),"sandbox");
});

import {flutterwaveProvider} from "../../lib/modules/payments/providers/flutterwave";
test("Flutterwave failed then success receives distinct id; verification binds transaction and reference",async(t)=>{
 const oldKey=process.env.FLUTTERWAVE_SECRET_KEY,oldSecret=process.env.FLUTTERWAVE_WEBHOOK_SECRET;
 process.env.FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-synthetic";process.env.FLUTTERWAVE_WEBHOOK_SECRET="synthetic";
 let verified={id:123,tx_ref:"synthetic",status:"successful",amount:10,currency:"USD"};
 t.mock.method(globalThis,"fetch",async()=>new Response(JSON.stringify({data:verified}),{status:200}));
 const parse=(status:string)=>flutterwaveProvider.verifyWebhook(JSON.stringify({event:"charge.completed",data:{id:123,tx_ref:"synthetic",status,meta:{paymentId:"synthetic"}}}),new Headers({"verif-hash":"synthetic"}));
 try {
  const failed=await parse("failed"),paid=await parse("successful");
  assert.equal(failed.type,"payment_failed");assert.equal(paid.type,"payment_succeeded");assert.notEqual(failed.eventId,paid.eventId);
  assert.doesNotThrow(()=>assertPaymentEvent("flutterwave",paid,{...payment,provider:"flutterwave",providerRef:"synthetic"}));
  verified={...verified,tx_ref:"other"};await assert.rejects(parse("successful"));
  verified={...verified,tx_ref:"synthetic",id:124};await assert.rejects(parse("successful"));
 } finally {if(oldKey===undefined)delete process.env.FLUTTERWAVE_SECRET_KEY;else process.env.FLUTTERWAVE_SECRET_KEY=oldKey;if(oldSecret===undefined)delete process.env.FLUTTERWAVE_WEBHOOK_SECRET;else process.env.FLUTTERWAVE_WEBHOOK_SECRET=oldSecret;}
});
