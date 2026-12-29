const {PGlite}=require("@electric-sql/pglite"),{PrismaPGlite}=require("pglite-prisma-adapter"),from=require("module").createRequire(process.cwd()+"/package.json"),{PrismaClient}=from("@prisma/client"),assert=require("node:assert/strict"),bcrypt=from("bcryptjs");
(async()=>{
 for(const key of ["DATABASE_URL","DATABASE_POOL_URL","RESEND_API_KEY","SUPABASE_URL","SUPABASE_ANON_KEY","SUPABASE_SERVICE_ROLE_KEY"])delete process.env[key];
 process.env.NODE_ENV="test";process.env.JWT_SECRET="isolated-password-reset-synthetic-secret";
 process.env.RESEND_API_KEY="re_synthetic_test";process.env.SENDER_EMAIL="Fortia Hub <test@example.invalid>";process.env.NEXT_PUBLIC_APP_URL="https://www.fortiahub.com";
 let messages=[],fail=false;
 // All provider requests must be handled locally; never pass a request through to the network.
 global.fetch=async(input,init)=>{
  assert.equal(new URL(String(input)).hostname,"api.resend.com");
  if(fail)return new Response(JSON.stringify({message:"synthetic failure",name:"validation_error"}),{status:422,headers:{"Content-Type":"application/json"}});
  messages.push(JSON.parse(init.body));
  return new Response(JSON.stringify({id:"synthetic-message"}),{status:200,headers:{"Content-Type":"application/json"}});
 };
 const db=new PGlite();
 const sql=require("child_process").execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],{encoding:"utf8"});
 await db.exec(sql.slice(sql.indexOf("-- CreateSchema")));
 const p=global.prisma=new PrismaClient({adapter:new PrismaPGlite(db)});
 try{
  assert.equal(from("./lib/prisma").prisma,p);
  const {NextRequest}=from("next/server");
  const forgot=from("./app/api/auth/forgot-password/route.ts").POST,reset=from("./app/api/auth/reset-password/route.ts").POST;
  const old="Original!123",password="NewSecret!456",hash=await bcrypt.hash(old,10);
  const mk=async(email,extra={})=>p.user.create({data:{name:"Synthetic",email,passwordHash:hash,...extra}});
  const first=await mk("first@example.invalid"),second=await mk("second@example.invalid"),blocked=await mk("blocked@example.invalid",{isActive:false,accountStatus:"blocked"});
  const key=user=>"private:password-reset:"+user.id;
  const session=async(user,token)=>p.session.create({data:{token,userId:user.id,expiresAt:new Date(Date.now()+86400000)}});
  await session(first,"first-1");await session(first,"first-2");await session(second,"second-1");
  let ipCounter=0;
  const call=async(route,path,body,ip="192.0.2."+(++ipCounter))=>{
    const response=await route(new NextRequest("https://attacker.example/api/auth/"+path,{method:"POST",headers:{"Content-Type":"application/json","x-forwarded-for":ip,origin:"https://attacker.example",host:"attacker.example"},body:JSON.stringify(body)}),{});
    return {status:response.status,body:await response.json(),cookie:response.headers.get("set-cookie"),cache:response.headers.get("cache-control")};
  };
  const ask=email=>call(forgot,"forgot-password",{email});
  const use=accessToken=>call(reset,"reset-password",{accessToken,password});
  const token=()=>{
    const html=messages.at(-1).html;
    assert.ok(html.includes("https://www.fortiahub.com/reset-password#token="));
    assert.ok(!html.includes("attacker.example"));
    return decodeURIComponent(html.match(/#token=([^"]+)/)[1]);
  };
  const known=await ask(first.email),firstToken=token();
  assert.equal(known.status,200);assert.equal(known.cache,"no-store");
  assert.deepEqual((await ask("missing@example.invalid")).body,known.body);
  assert.deepEqual((await ask(blocked.email)).body,known.body);
  assert.equal(messages.length,1);
  const row=await p.platformConfig.findUnique({where:{key:key(first)}});
  assert.ok(!JSON.stringify(row).includes(firstToken));assert.match(row.value.tokenHash,/^[a-f0-9]{64}$/);
  await ask(first.email);const fresh=token();assert.notEqual(firstToken,fresh);
  assert.equal((await use(firstToken)).status,401);
  assert.equal((await use(fresh.slice(0,-1)+(fresh.endsWith("A")?"B":"A"))).status,401);
  const pair=await Promise.all([use(fresh),use(fresh)]);
  assert.equal(pair.filter(x=>x.status===200).length,1,JSON.stringify(pair));
  assert.ok(pair.some(x=>x.status===401||x.status===409));assert.ok(pair.find(x=>x.status===200).cookie.includes("fh_session="));
  assert.equal((await use(fresh)).status,401);
  assert.ok(await bcrypt.compare(password,(await p.user.findUnique({where:{id:first.id}})).passwordHash));
  assert.equal(await p.session.count({where:{userId:first.id}}),0);
  assert.equal(await p.session.count({where:{userId:second.id}}),1);
  assert.equal((await p.user.findUnique({where:{id:second.id}})).passwordHash,hash);
  await ask(second.email);const expired=token();const secondRow=await p.platformConfig.findUnique({where:{key:key(second)}});
  await p.platformConfig.update({where:{key:key(second)},data:{value:{...secondRow.value,expiresAt:Date.now()-1}}});
  assert.equal((await use(expired)).status,401);
  await ask(second.email);const stale=token();await p.user.update({where:{id:second.id},data:{passwordHash:await bcrypt.hash("Other!12345",10)}});
  assert.equal((await use(stale)).status,401);
  fail=true;await ask(first.email);assert.equal(await p.platformConfig.count({where:{key:key(first)}}),0);
  fail=false;await ask(first.email);assert.equal(messages.length,4,"per-email fourth request suppressed");
  for(let i=0;i<5;i++)assert.equal((await call(forgot,"forgot-password",{email:"nonexistent"+i+"@example.invalid"},"198.51.100.42")).status,200);
  assert.equal((await call(forgot,"forgot-password",{email:"nonexistent6@example.invalid"},"198.51.100.42")).status,429);
  console.log("PASS: isolated PGlite forgot/reset routes + mock Resend: enumeration response, fixed origin, hashed challenge, rotation, invalid/expired/stale tokens, simultaneous replay, session revocation and account isolation, provider failure and per-address/IP limits.");
 }finally{await p.$disconnect();await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
