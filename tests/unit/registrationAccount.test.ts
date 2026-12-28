import {test} from "node:test";
import assert from "node:assert/strict";
import {registrationAccountType,accountKindLabel} from "../../lib/data/registrationAccount";
import {authActionSchema} from "../../lib/validation/auth";
test("only personal and enterprise are created; existing freelance is a personal account activity",()=>{
 for(const type of ["buyer","freelance","admin","superadmin",undefined])assert.equal(registrationAccountType(type),"buyer");
 assert.equal(registrationAccountType("enterprise"),"enterprise");
 assert.equal(accountKindLabel("freelance"),"Personnel");
 assert.equal(accountKindLabel("enterprise"),"Entreprise");
});
test("registration schema downgrades stale freelance registration and rejects admin types",()=>{
 const input={action:"register",name:"Test account",email:"test@example.invalid",password:"Example!123",phone:"+22890000000",legalVersion:"internal-test-v1",acceptedLegal:true};
 for(const [type,expected] of [["buyer","buyer"],["freelance","buyer"],["enterprise","enterprise"]]){const parsed=authActionSchema.parse({...input,accountType:type});assert.equal(parsed.action,"register");if(parsed.action==="register")assert.equal(parsed.accountType,expected);}
 assert.equal(authActionSchema.safeParse({...input,accountType:"admin"}).success,false);
 assert.equal(authActionSchema.safeParse({...input,phone:""}).success,false);
 assert.equal(authActionSchema.safeParse({...input,phone:undefined}).success,false);
 assert.equal(authActionSchema.safeParse({...input,phone:"+228123"}).success,false);
 assert.equal(authActionSchema.safeParse({...input,acceptedLegal:false}).success,false);
});
