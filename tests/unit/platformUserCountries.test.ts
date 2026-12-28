import {test} from "node:test";
import assert from "node:assert/strict";
import {createPhoneCountryCounter,createDiscoveryCounter} from "../../lib/modules/admin/platformUserCountries";

test("country statistics count accounts once, keep invalid/ambiguous/absent numbers unknown, and omit individual data",()=>{
 const counter=createPhoneCountryCounter();
 for(const phone of ["+22890123456","+22890123456","+33612345678","+12025550123","+14165550123","+18005550123","","90123456","+22800000000"])counter.add(phone);
 const result=counter.result();
 assert.deepEqual(result,{total:9,identified:5,unknown:4,countries:[
   {country:"TG",name:"Togo",count:2},
   {country:"CA",name:"Canada",count:1},
   {country:"US",name:"États-Unis",count:1},
   {country:"FR",name:"France",count:1},
 ]});
 assert.ok(!JSON.stringify(result).includes("+22890123456"));
});
test("no phone records returns empty counts without fabricated country",()=>{
 assert.deepEqual(createPhoneCountryCounter().result(),{total:0,identified:0,unknown:0,countries:[]});
});

test("discovery counter accepts only enumerated optional answers without exposing raw config",()=>{
 const counter=createDiscoveryCounter();
 for(const data of [{source:"facebook",intent:"seller"},{source:"facebook"},{source:"tiktok"},{source:"other"},undefined,{source:"untrusted"},{source:["facebook"]}])counter.add(data);
 assert.deepEqual(counter.result(),{answered:4,unanswered:3,sources:[{source:"facebook",name:"Facebook",count:2},{source:"other",name:"Autre",count:1},{source:"tiktok",name:"TikTok",count:1}]});
});
