import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyReviewPayment, recordedOrderPaymentMode } from '../../lib/modules/professional/financeReview';
test('Finance review uses recorded provider mode, never a mock credit or an inferred historical live balance',()=>{
 assert.equal(classifyReviewPayment({provider:'saspay',status:'Valide',gatewayResponse:{mode:'sandbox'}}),'unclassified');
 assert.equal(classifyReviewPayment({provider:'saspay',status:'Valide',gatewayResponse:{fortiaPaymentMode:'sandbox'}}),'sandboxConfirmed');
 assert.equal(classifyReviewPayment({provider:'saspay',status:'Echoue',gatewayResponse:{fortiaPaymentMode:'sandbox'}}),'sandboxOther');
 assert.equal(classifyReviewPayment({provider:'stripe',status:'Valide',gatewayResponse:{fortiaPaymentMode:'live'}}),'liveConfirmed');
 assert.equal(classifyReviewPayment({provider:'sandbox',status:'Valide',gatewayResponse:null}),'sandboxConfirmed');
 assert.equal(classifyReviewPayment({provider:'free',status:'Valide',gatewayResponse:null}),'free');
});

test('Recorded order provenance is derived only from successful persisted payment records',()=>{
 assert.equal(recordedOrderPaymentMode([{provider:'saspay',status:'Valide',gatewayResponse:{fortiaPaymentMode:'sandbox'}}]),'sandbox');
 assert.equal(recordedOrderPaymentMode([{provider:'saspay',status:'En_attente',gatewayResponse:{fortiaPaymentMode:'sandbox'}}]),'unclassified');
 assert.equal(recordedOrderPaymentMode([{provider:'stripe',status:'Valide',gatewayResponse:{fortiaPaymentMode:'live'}},{provider:'sandbox',status:'Valide',gatewayResponse:null}]),'unclassified');
});
