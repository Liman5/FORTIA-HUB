// Never run fixtures, mutations or webhook simulations against production.
const localHosts=new Set(['localhost','127.0.0.1','[::1]','::1']);
export function isIsolatedDatabaseUrl(raw){
 try {const url=new URL(raw);return ['postgresql:','postgres:'].includes(url.protocol)&&localHosts.has(url.hostname)&&/^\/fortia_test(?:_[a-z0-9_]+)?$/i.test(decodeURIComponent(url.pathname));}catch{return false;}
}
export function isLocalTestOrigin(raw){try{const url=new URL(raw);return ['http:','https:'].includes(url.protocol)&&localHosts.has(url.hostname)&&!url.username&&!url.password&&!url.search&&!url.hash;}catch{return false;}}
export function assertIsolatedTestEnvironment({database=true,http=true,env=process.env}={}){
 if(database){if(env.FORTIA_TEST_DB_CONFIRM!=='isolated-test'||!isIsolatedDatabaseUrl(env.DATABASE_URL)||(env.DATABASE_POOL_URL&&!isIsolatedDatabaseUrl(env.DATABASE_POOL_URL)))throw Error('Test bloqué: fournir une base locale dédiée fortia_test (ou fortia_test_*) et FORTIA_TEST_DB_CONFIRM=isolated-test. Aucune connexion de production autorisée.');}
 if(http&&!isLocalTestOrigin(env.BASE_URL||'http://localhost:3100'))throw Error('Test bloqué: BASE_URL doit désigner un serveur local de test.');
}

export async function assertTestServerIsolation(env=process.env){
 const origin=env.BASE_URL||'http://localhost:3100';
 if(!isLocalTestOrigin(origin))throw Error('Serveur HTTP de test non local.');
 const response=await fetch(new URL('/api/test-isolation',origin),{redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000)}).catch(()=>null);
 const body=response?.ok?await response.json().catch(()=>null):null;
 if(body?.isolated!==true)throw Error('Le serveur HTTP ne prouve pas son isolement. Démarrer le build avec la même base locale dédiée et FORTIA_TEST_DB_CONFIRM=isolated-test.');
}
