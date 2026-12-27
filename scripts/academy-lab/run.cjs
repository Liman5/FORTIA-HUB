const fs=require("fs"),path=require("path"),from=require("module").createRequire(process.cwd()+"/package.json"),{PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict");
(async()=>{
delete process.env.DATABASE_URL;delete process.env.DATABASE_POOL_URL;const db=new PGlite();const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});assert.ok(sql.includes("-- CreateSchema"));await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
try{
const u=await p.user.create({data:{email:"teacher@example.invalid",passwordHash:"invalid",name:"Formateur",kycStatus:"approuve"}});
const center=await p.trainingCenter.create({data:{centerName:"Atelier",ownerId:u.id,slug:"atelier",status:"active",feePaid:true}});
const {createInstructorCourseRecord,updateCourseRecord}=from("./lib/modules/academy/courses.ts");
assert.equal(from("./lib/prisma").prisma,p);
const {readPolicy}=from("./lib/modules/academy/pedagogy");
const {recordLessonProgress,recordQuizAttempt,assertCourseAccess}=from("./lib/modules/academy/progress");
const data={title:"Test",isPublished:true,price:25,description:"test",learningOutcomes:["Un","Deux"],chapters:[{title:"Module 1",lessons:[{type:"article",title:"Texte",content:"Test"}]},{title:"Module 2",lessons:[{type:"article",content:"pdf",videoUrl:"course-media/test/file.pdf",title:"PDF"}]}],quiz:[{question:"a?",options:["a","b"],correctAnswer:1}],pedagogy:{language:"fr",subcategory:"Économie",priceXof:15000,rate:600,offline:false}};
let id=await createInstructorCourseRecord({instructorId:u.id,centerId:center.id,data});
const c=await p.course.findUnique({where:{id},include:{chapters:{orderBy:{displayOrder:"asc"},include:{lessons:true}},quizzes:{include:{options:true}}}});
assert.equal(c.chapters.length,2);assert.equal(Number(c.price),25);assert.equal(c.quizzes[0].options.length,2);
assert.equal((await readPolicy(id)).subcategory,"Économie");
console.log("Persisted chapters, lessons, policy, quiz, options, XOF",c.chapters.length);
const student=await p.user.create({data:{email:"learner@example.invalid",passwordHash:"invalid",name:"Élève"}});
await assert.rejects(assertCourseAccess(student.id,id));
await p.courseEnrollment.create({data:{userId:student.id,courseId:id}});
let summary=await recordLessonProgress(student.id,id,c.chapters[0].lessons[0].id,true,{position:1,total:1,elapsed:5});
assert.equal(summary.progressPercent,50);
const q=c.quizzes[0];const attempt=await recordQuizAttempt(student.id,id,[{quizId:q.id,optionId:q.options.find(x=>x.isCorrect).id}]);
assert.equal(attempt.passed,true);
await updateCourseRecord(id,{isPublished:false,chapters:c.chapters.reverse()},{isAdmin:false});
assert.ok(await assertCourseAccess(student.id,id));assert.equal(await p.courseLessonProgress.count(),1);
console.log("Progress, attempt, reordering, withdrawal ok");
const mock=(id,exports)=>{const file=from.resolve(id);require.cache[file]={id:file,loaded:true,exports}};
mock("./lib/services/authSession.ts",{getCurrentUser:async()=>u});
mock("./lib/server/rateLimits.ts",{enforceRateLimit:async()=>{}});
mock("./lib/services/r2Storage.ts",{studioHead:async()=>({etag:"test",bytes:1024,mime:"audio/mpeg"}),getSizedPrivateUploadUrl:async()=>"mock",sealStudioFile:async()=>{}});
const {NextRequest}=from("next/server");
const {POST}=from("./app/api/academy/studio/route.ts");const draft=crypto.randomUUID();
const f={id:crypto.randomUUID(),kind:"audio",seconds:62,size:1024,mime:"audio/mpeg"};
const send=async(action,fields={})=>{console.log("testing",action);const r=await POST(new NextRequest("https://localhost/api/academy/studio",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,center:center.id,draft,...fields})}),{});let v=await r.json();if(!r.ok)throw Error(action+" "+JSON.stringify(v));return v}
await send("reserve",{files:[f]});await send("upload",{file:f.id});await send("seal",{file:f.id});
const form={title:"Audio",description:"test",category:"ai",categoryLabel:"IA",level:"Debutant",price:15000,policy:{language:"fr",subcategory:"Art"},chapters:[{title:"A",id:crypto.randomUUID(),lessons:[{id:crypto.randomUUID(),kind:"audio",title:"Épisode",seconds:62,text:"",file:f.id}]}],quiz:[],fullDescription:"",objectives:["Test"],publish:true};
const receipt=await send("finish",{form});
assert.equal((await send("finish",{form})).result,receipt.result);
assert.equal((await p.trainingCenter.findUnique({where:{id:center.id}})).storageUsedBytes,1024n);
assert.equal(await p.storageObject.count(),1);
assert.equal(Number((await p.course.findUnique({where:{id:receipt.result}})).price),25);
console.log("API reserve upload seal finish replay verified");
const {releaseDue}=from("./lib/modules/academy/revenue");
const order=await p.marketplaceOrder.create({data:{orderNumber:"lab-order",buyerName:"Lab",buyerEmail:student.email,storeName:"Lab",productTitle:"test",buyerUserId:student.id,status:"Paye",amountUsd:25,platformCommissionUsd:1,vendorEarningsUsd:24}});
const sale=await p.instructorCommission.create({data:{orderId:order.id,instructorId:u.id,courseId:id,courseTitle:"Lab",instructorEarningsUsd:24,status:"pending:"+new Date(Date.now()+86400000).toISOString()}});
assert.equal(await releaseDue(),0);
const mature=async status=>p.instructorCommission.update({where:{id:sale.id},data:{status}});
await mature("blocked");assert.equal(await releaseDue(),0);
await mature("pending:"+new Date(Date.now()-1000).toISOString());
assert.equal(await releaseDue(),1);assert.equal(await releaseDue(),0);
await mature("pending:"+new Date(Date.now()-1000).toISOString());
await p.refund.create({data:{orderId:order.id,amountMinor:2500,status:"pending"}});assert.equal(await releaseDue(),0);console.log("Hold, block, release, replay and refund ok");
const second=await send("reserve",{draft:crypto.randomUUID(),files:[]});assert.ok(second.success);
const {GET}=from("./app/api/catalog/route");const response=await GET(new NextRequest("https://localhost/api/catalog?q=art"));
assert.equal(response.status,200);assert.equal((await response.json()).data.courses.length,1);console.log("Search and subcategory ok")

}finally{await p.$disconnect();await db.close()}
})().catch(e=>{console.log(e.message.slice(-800),e.stack.split("\n").slice(-4));process.exitCode=1})