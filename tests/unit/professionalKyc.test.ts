import test from "node:test";
import assert from "node:assert/strict";
import {professionalVerification} from "../../lib/data/professionalKyc";
const individual={applicantType:"freelance",status:"Approuve"};
const enterprise={applicantType:"enterprise",status:"Approuve"};
const account={accountType:"buyer",kycStatus:"approuve",isActive:true,accountStatus:"active"};
test("verification requires approved account AND matching bound dossier",()=>{
 assert.deepEqual(professionalVerification(account),{status:"non_soumis",kind:null});
 assert.deepEqual(professionalVerification(account,[individual]),{status:"approuve",kind:"freelance"});
 assert.deepEqual(professionalVerification(account,[enterprise]),{status:"approuve",kind:"enterprise"});
 assert.deepEqual(professionalVerification({...account,accountType:"enterprise"},[individual]),{status:"non_soumis",kind:null});
 assert.deepEqual(professionalVerification({...account,accountType:"enterprise"},[enterprise]),{status:"approuve",kind:"enterprise"});
 assert.deepEqual(professionalVerification({...account,kycStatus:"rejete"},[individual]),{status:"rejete",kind:null});
 assert.equal(professionalVerification({...account,isActive:false},[individual]).status,"non_soumis");
 assert.equal(professionalVerification({...account,accountStatus:"deletion_pending"},[individual]).status,"non_soumis");
});
test("pending and rejected applications do not grant professional privileges",()=>{
 assert.equal(professionalVerification({...account,kycStatus:"non_soumis"},[{applicantType:"freelance",status:"En_attente"}]).status,"en_attente");
 assert.equal(professionalVerification({...account,kycStatus:"en_attente"},[{applicantType:"freelance",status:"Rejete"}]).status,"rejete");
});
