import test from "node:test";
import assert from "node:assert/strict";
import {initialSandboxState,runSandboxAction,sandboxConserved,sandboxPaymentClass,parseSandboxState} from "../../lib/modules/professional/sandboxModel";
import {RESET_SIMULATION_CONFIRM} from "../../lib/data/sandboxFinance";
const at="2027-01-01T10:00:00.000Z";
test("Sandbox: initialisation explicite en FCFA, conservation et flux fictifs",()=>{
  let s=initialSandboxState();
  assert.throws(()=>runSandboxAction(s,{action:"reset",amount:15000},at),/confirmation/);
  s=runSandboxAction(s,{action:"reset",amount:15000,confirmation:RESET_SIMULATION_CONFIRM},at);
  const go=(action:Parameters<typeof runSandboxAction>[1]["action"],amount:number)=>{s=runSandboxAction(s,{action,amount},at);assert.ok(sandboxConserved(s))};
  assert.equal(s.available,15000);assert.equal(s.epoch,1);
  go("sale",3000);go("block",3000);
  assert.throws(()=>go("release",3000),/insuffisant/);
  go("unblock",3000);go("refundHold",1000);go("release",2000);
  go("requestPayout",5000);go("rejectPayout",1000);go("approvePayout",4000);go("refundAvailable",2000);
  assert.equal(s.available,11000);assert.equal(s.payoutPaid,4000);assert.equal(s.refunded,3000);
  assert.throws(()=>go("approvePayout",1),/insuffisant/);
  const next=runSandboxAction(s,{action:"reset",amount:0,confirmation:RESET_SIMULATION_CONFIRM},at);
  assert.equal(next.available,0);assert.equal(next.epoch,2);assert.equal(next.revision,s.revision+1);assert.ok(sandboxConserved(next));
});
test("Sandbox: aucune opération négative/décimale ni état incohérent",()=>{
  const s=initialSandboxState();
  for(const n of[-1,0.5,Infinity,1000000001])assert.throws(()=>runSandboxAction(s,{action:"sale",amount:n},at),/invalide/);
  assert.throws(()=>parseSandboxState({...s,available:100}),/incohérente/);
});
test("Une inscription fournisseur/test sans marqueur fiable est non classifiée",()=>{
  assert.equal(sandboxPaymentClass({provider:"sandbox",status:"Valide",gatewayResponse:{mode:"sandbox"}}),"sandboxConfirmed");
  assert.equal(sandboxPaymentClass({provider:"sandbox",status:"Echoue",gatewayResponse:{mode:"sandbox"}}),"sandboxOther");
  assert.equal(sandboxPaymentClass({provider:"sandbox",status:"Valide",gatewayResponse:{}}),"unclassified");
  assert.equal(sandboxPaymentClass({provider:"saspay",status:"Valide",gatewayResponse:{mode:"sandbox"}}),"unclassified");
  assert.equal(sandboxPaymentClass({provider:"free",status:"Valide",gatewayResponse:{}}),"free");
});
