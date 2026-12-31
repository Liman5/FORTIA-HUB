import {z} from "zod";
import {scryptSync,randomUUID,randomBytes} from "node:crypto";
import {prisma} from "@/lib/prisma";
import type {Prisma} from "@prisma/client";
import {getCurrentUser} from "@/lib/services/authSession";
import {enforceRateLimit} from "@/lib/server/rateLimits";
import {AppError,forbiddenError,withApiRoute,unauthorizedError} from "@/lib/server/errors";
import {getSizedPrivateUploadUrl,readBoundedPrivateObject,sealStudioFile,studioHead} from "@/lib/services/r2Storage";
import {validateMp4Preview} from "@/lib/server/mp4Preview";
import {asset,limits,normalize,fits,kinds,type Asset} from "@/lib/data/studio";
import {resolveMoneyConfig} from "@/lib/data/currency";
import {pedagogy} from "@/lib/data/pedagogy";
import {createInstructorCourseRecord,updateCourseRecord} from "@/lib/modules/academy/courses";
import {readPolicy} from "@/lib/modules/academy/pedagogy";
import {rateLimitPersistent} from "@/lib/server/rateLimit";
export const maxDuration=60;
const id=z.string().uuid();
const label=z.string().trim().min(1).max(250);
const schema=z.object({action:z.enum(["info","reserve","upload","seal","finish"]),center:id,draft:id,files:z.array(asset).max(500).default([]),file:id.optional(),course:id.optional()});
const form=z.object({title:label,category:label,categoryLabel:label,description:z.string().trim().min(1).max(10000),fullDescription:z.string().max(50000),level:label,objectives:z.array(label).max(100),price:z.number().int().min(0).max(999999999),policy:pedagogy,version:z.string().optional(),removeDemo:z.boolean().optional(),removeCover:z.boolean().optional(),publish:z.boolean(),code:z.string().trim().min(4).max(100).optional(),protection:z.enum(["set","remove","keep"]).default("keep"),
 chapters:z.array(z.object({id,title:label,lessons:z.array(z.object({id,title:label,kind:z.enum(kinds),seconds:z.number().min(0).max(86400),text:z.string().max(100000),file:id.optional()})).min(1)})),
 quiz:z.array(z.object({id:id.optional(),question:z.string().trim().min(1).max(4000),options:z.array(z.string().trim().min(1).max(2000)).min(1).max(30),correctAnswer:z.number().int().min(0),correctAnswers:z.array(z.number().int().min(0)).min(1).optional(),explanation:z.string().max(8000)})).max(200)});
type FileEntry=Asset&{key:string;stage:string;sealed:boolean}
type Job={until:number;files:FileEntry[];course?:string;result?:string}
const json=(v:unknown)=>JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const fail=(msg:string):never=>{throw new AppError(409,"STUDIO",msg)};
const ok=(v:object)=>Response.json({success:true,...v},{headers:{"Cache-Control":"private,no-store"}});
export const POST=withApiRoute(async req=>{
 const user=await getCurrentUser(req);if(!user)throw unauthorizedError();
 if(user.kycStatus!=="approuve")throw forbiddenError("Vérification professionnelle requise.");
 await enforceRateLimit("academyProgress",req,user.id);
 const body=await req.json().catch(()=>null);const parsed=schema.safeParse(body);
 if(!parsed.success)return fail("Fichiers ou identifiants invalides.");
 const {action,center,draft,course,files,file}=parsed.data;
 const where={id:center,ownerId:user.id,status:"active"};
 const account=await prisma.trainingCenter.findFirst({where});if(!account)throw forbiddenError();
 const prefix="academy:studio:"+center+":",key=prefix+draft;
 const settings=(await prisma.platformConfig.findUnique({where:{key:"academy:settings"}}))?.value as {limits?:typeof limits}|null;
 const caps={...limits,...settings?.limits};
 const row=await prisma.platformConfig.findUnique({where:{key}});const job=row?.value as unknown as Job|undefined;
 if(job?.result&&action!=="info")return ok({result:job.result});
 const current=course?await prisma.course.findFirst({where:{id:course,instructorId:user.id,centerId:center},include:{chapters:{include:{lessons:true}}}}):null;
 if(course&&(!current||current.moderationStatus!=="ok"))throw forbiddenError();
 const reservations=async(db:Prisma.TransactionClient)=> (await db.platformConfig.findMany({where:{key:{startsWith:prefix,not:key}}})).reduce((n,r)=>{const j=r.value as unknown as Job;return n+(j.until>Date.now()&&!j.result?j.files.reduce((a,b)=>a+b.size,0):0)},0);
 const rate=resolveMoneyConfig(await prisma.siteContent.findFirst({select:{fcfaRate:true}})).rate;
 if(action==="info"){
 const policies=await prisma.platformConfig.findMany({where:{key:{startsWith:"academy:policy:"}}});
 const categories=new Map<string,string>();for(const p of policies){const sub=(p.value as {subcategory?:string}).subcategory;if(sub)categories.set(normalize(sub),sub)}
 const inventory=await prisma.storageObject.findMany({where:{entityId:center,folder:"course-media",status:"confirmed"},select:{contentType:true,size:true}});
 const plans=(await prisma.pricePlan.findMany({where:{isActive:true,code:{startsWith:"storage_"},currency:"USD"},orderBy:{amountMinor:"asc"}})).filter(p=>/^storage_\d+gb$/.test(p.code)).map(p=>({gb:parseInt(p.code.slice(8)),usd:p.amountMinor/100}));
 return ok({plans,rate,limits:caps,used:Number(account.storageUsedBytes),capacity:account.storageQuotaGb*1024**3,reserved:await reservations(prisma),inventory,categories:[...categories.values()]})
 }
 if(action==="reserve"){
 if(new Set(files.map(f=>f.id)).size!==files.length||files.some(f=>f.size>caps[f.kind]*1048576)||["cover","demo"].some(k=>files.filter(f=>f.kind===k).length>1))return fail("Fichiers en double ou hors limite.");
 return prisma.$transaction(async tx=>{
 const locked=await tx.trainingCenter.update({where:{id:center},data:{storageUsedBytes:{increment:0}}});
 if(locked.status!=="active"||locked.ownerId!==user.id)throw forbiddenError("Centre de formation inaccessible.");
 const latest=(await tx.platformConfig.findUnique({where:{key}}))?.value as unknown as Job|undefined;
 if(latest?.result)return ok({result:latest.result});
 if(!fits(Number(locked.storageUsedBytes),await reservations(tx),files.reduce((n,f)=>n+f.size,0),locked.storageQuotaGb))return fail("Quota insuffisant. Ajoutez du stockage ou réduisez les fichiers.");
 const entries=files.map(f=>{
 const prev=latest?.files.find(a=>a.id===f.id&&a.kind===f.kind&&a.size===f.size&&a.mime===f.mime);
 if(prev&&latest?.course===course)return prev;
 const name=randomUUID()+"."+({pdf:"pdf",demo:"mp4",audio:f.mime==="audio/mpeg"?"mp3":"wav",video:f.mime==="video/mp4"?"mp4":"webm",cover:f.mime.split("/")[1]})[f.kind];
 return {...f,stage:"studio-staging/"+center+"/"+name,key:"course-media/"+center+"/"+name,sealed:false}
 });
 const value=json({until:Date.now()+86400000,files:entries,course});
 await tx.platformConfig.upsert({where:{key},create:{key,value},update:{value}});
 return ok({ready:entries.filter(f=>f.sealed).map(f=>f.id)})
 },{timeout:15000})
 }
 if(!job||job.until<Date.now()||job.course!==course)return fail("Réservation expirée. Relancez la publication.");
 if(action==="upload"||action==="seal"){
 const snapshot=json(job);const item=job.files.find(f=>f.id===file);if(!item)return fail("Fichier inconnu.");
 if(item.sealed)return ok({ready:true});
 if(action==="upload")return ok({url:await getSizedPrivateUploadUrl(item.stage,item.mime,item.size)});
 const head=await studioHead(item.stage);
 if(!head.etag||head.bytes!==item.size||head.mime!==item.mime)return fail("Le fichier reçu ne correspond pas à la sélection.");
 if(item.kind==="demo"){
 const bytes=await readBoundedPrivateObject(item.stage,30*1048576,req.signal);
 if(!bytes)return fail("Démo illisible.");try{validateMp4Preview(bytes)}catch{return fail("MP4 invalide ou supérieur à 30 secondes.")}
 }
 await sealStudioFile(item.stage,item.key,head.etag);
 const final=await studioHead(item.key);if(final.bytes!==item.size||final.mime!==item.mime)return fail("Vérification du fichier impossible.");
 item.sealed=true;
 const saved=await prisma.platformConfig.updateMany({where:{key,value:{equals:snapshot}},data:{value:json(job)}});
 if(!saved.count){const latest=await prisma.platformConfig.findUnique({where:{key}});const state=latest?.value as unknown as Job;if(state?.result||state?.files?.find(f=>f.key===item.key)?.sealed)return ok({});return fail("Une autre session a modifié ce brouillon. Réessayez.")}
 return ok({})
 }
 const valid=form.safeParse(body.form);if(!valid.success)return fail("Vérifiez les informations et les leçons. Champ à corriger · "+valid.error.issues[0].path.join("."));
 const data=valid.data;
 const liveOnly=data.policy.baseAvailable===false;
 const previousPolicy=current?await readPolicy(current.id):null;
 if(current&&((previousPolicy?.baseAvailable===false)!==liveOnly))return fail("Le type de programme ne peut pas être changé après la création.");
 if(liveOnly&&data.publish)return fail("Enregistrez les créneaux accompagnés avant de publier.");
 if(liveOnly&&(data.chapters.length||data.quiz.length))return fail("La formation en direct ne nécessite pas de leçons enregistrées ni de quiz.");
 if(!liveOnly&&!data.chapters.length)return fail("Ajoutez au moins une leçon à votre programme à votre rythme.");
 if(liveOnly&&data.price<2)return fail("Indiquez un tarif de présentation positif pour le programme en direct.");
 if(data.publish&&(user.kycStatus!=="approuve"||account.status!=="active"))throw forbiddenError("Centre actif et validation KYC requis pour publier.");
 if(job.files.some(f=>!f.sealed))return fail("Transferts incomplets.");
 if(data.protection==="set"&&!data.code)return fail("Choisissez un code.");
 if(data.protection==="set"&&await rateLimitPersistent("studio-code:"+user.id,20,60000))return fail("Réessayez dans une minute.");
 const previous=current?.chapters.flatMap(c=>c.lessons)||[];
 const lessons=data.chapters.flatMap(c=>c.lessons);
 if(new Set(lessons.map(l=>l.id)).size!==lessons.length||new Set(data.chapters.map(c=>c.id)).size!==data.chapters.length)return fail("Identifiant répété.");
 if(current&&previous.some(p=>!lessons.some(l=>l.id===p.id))&&await prisma.entitlement.count({where:{resourceType:"course",resourceId:current.id,status:"active"}}))return fail("Une leçon achetée doit être conservée.");
 const salt=randomBytes(16).toString("hex");
 const codeHash=data.protection==="set"?"s1:"+salt+":"+scryptSync(data.code!,salt,32).toString("hex"):"";
 let seconds=0;
 const chapters=data.chapters.map(c=>({...c,lessons:c.lessons.map(l=>{
 const old=previous.find(p=>p.id===l.id),a=job.files.find(f=>f.id===l.file);
 const media=["audio","video","pdf"].includes(l.kind);
 if(a&&a.kind!==l.kind||media&&!a&&!old?.videoUrl||!media&&l.kind!=="quiz"&&!l.text.trim()||l.kind==="quiz"&&!data.quiz.length)return fail("Support manquant ou incompatible · "+l.title);
 const time=Math.round(a?.seconds||l.seconds);seconds+=time;
 const secret=data.protection==="keep"?old?.videoCodeHash||"":data.protection==="set"?codeHash:"";
 return {id:l.id,title:l.title,duration:Math.floor(time/3600)+" h "+Math.floor(time%3600/60)+" min "+time%60+" s",type:l.kind==="video"?"video":l.kind==="quiz"?"quiz":"article",videoUrl:media?a?.key||old?.videoUrl:"",content:media?l.kind==="video"?"":l.kind:l.kind==="exercise"?"Exercice · "+l.text:l.text,videoProtected:!!secret,videoCodeHash:secret}
 })}));
 const unchanged=current&&data.price===(previousPolicy?.priceXof??Math.round(Number(current.price)*rate));
 const price=unchanged?Number(current!.price):liveOnly?Math.max(.01,Math.round(data.price*100/rate)/100):Math.round(data.price*100/rate)/100;
 if(data.price>0&&!price)return fail("Prix trop faible après conversion.");
 const cover=job.files.find(f=>f.kind==="cover"),demo=job.files.find(f=>f.kind==="demo");
 const courseId=course||randomUUID();
 const policy={...data.policy,seconds,priceXof:data.price,rate:unchanged?previousPolicy?.rate||rate:rate};
 const payload={title:data.title,category:data.category,categoryLabel:data.categoryLabel,level:data.level,description:data.description,fullDescription:data.fullDescription,price,learningOutcomes:data.objectives,image:cover?"/api/academy/cover/"+courseId+"?v="+cover.id:data.removeCover?"":current?.image||"",instructorName:account.centerName,lessonsCount:lessons.length,durationHours:Math.round(seconds/3600),isPublished:data.publish,chapters,quiz:data.quiz,pedagogy:policy};
 const result=await prisma.$transaction(async tx=>{
 const locked=await tx.trainingCenter.update({where:{id:center},data:{storageUsedBytes:{increment:0}}});
 if(locked.status!=="active"||locked.ownerId!==user.id)throw forbiddenError("Centre de formation inaccessible.");
 const latest=(await tx.platformConfig.findUnique({where:{key}}))?.value as unknown as Job;
 if(latest?.result)return latest.result;
 if(!latest||JSON.stringify(latest)!==JSON.stringify(job)||latest.until<Date.now())return fail("Réservation modifiée.");
 if(!fits(Number(locked.storageUsedBytes),0,job.files.reduce((a,b)=>a+b.size,0),locked.storageQuotaGb))return fail("Quota insuffisant.");
 if(current){
 const original=await tx.course.findUnique({where:{id:courseId},include:{chapters:{include:{lessons:true}},quizzes:{include:{options:true}}}});
 if(!original||original.updatedAt.toISOString()!==data.version)return fail("Une autre version existe. Rechargez la formation avant de la modifier.");
 await tx.platformConfig.create({data:{key:"academy:version:"+courseId+":"+draft,value:json({original,policy:previousPolicy})}});
 await updateCourseRecord(courseId,payload,{isAdmin:false},tx)
 }else await createInstructorCourseRecord({instructorId:user.id,centerId:center,data:payload},tx,courseId);
 for(const [kind,entry,remove] of [["cover",cover,data.removeCover],["demo",demo,data.removeDemo]] as const){
 if(!entry&&!remove)continue;
 const k="academy:"+kind+":"+courseId,value=entry?.key||"";
 await tx.platformConfig.upsert({where:{key:k},create:{key:k,value},update:{value}})
 }
 for(const a of job.files)await tx.storageObject.create({data:{key:a.key,folder:"course-media",entityId:center,size:a.size,contentType:a.mime,status:"confirmed"}});
 await tx.trainingCenter.update({where:{id:center},data:{storageUsedBytes:{increment:job.files.reduce((a,b)=>a+b.size,0)}}});
 await tx.platformConfig.update({where:{key},data:{value:json({...job,result:courseId,owner:user.id})}});
 return courseId
 },{timeout:45000});
 return ok({result})
})