import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_LEGAL_BUNDLE } from "@/lib/data/legalDefaults";
import {
  type LegalBundle, type LegalDraft, LEGAL_CURRENT_KEY, LEGAL_DRAFT_KEY, LEGAL_VERSION_PREFIX,
  decodeLegalBundle, decodeLegalDraft, isLegalVersion, isLegalText,
} from "@/lib/data/legal";
export {legalAcceptanceKey} from "@/lib/data/legal";
import {AppError} from "@/lib/server/errors";

type LegalDb = Pick<Prisma.TransactionClient, "platformConfig">;
const versionKey = (version: string) => LEGAL_VERSION_PREFIX + version;

export async function getPublishedLegalBundle(db: LegalDb = prisma): Promise<LegalBundle> {
  const current = await db.platformConfig.findUnique({ where: {key: LEGAL_CURRENT_KEY}, select: {value:true} });
  if (!current) {
    const defaults = decodeLegalBundle(DEFAULT_LEGAL_BUNDLE);
    const frozen = await db.platformConfig.findUnique({ where: {key: versionKey(defaults.version)}, select: {value:true} });
    if (!frozen) return defaults;
    const archived = decodeLegalBundle(frozen.value);
    if (archived.version !== defaults.version) throw new Error("Legal version mismatch");
    return archived;
  }
  const pointer = current.value as {version?: unknown} | null;
  if (!isLegalVersion(pointer?.version)) throw new Error("Invalid current legal version");
  const row = await db.platformConfig.findUnique({where:{key: versionKey(pointer.version)},select:{value:true}});
  if (!row) throw new Error("Missing published legal version");
  const bundle = decodeLegalBundle(row.value);
  if (bundle.version !== pointer.version) throw new Error("Legal version mismatch");
  return bundle;
}

function sameLegalBundle(a: LegalBundle,b: LegalBundle) {
  return a.version===b.version && a.terms===b.terms && a.privacy===b.privacy && a.publishedAt===b.publishedAt && a.internalTest===b.internalTest;
}

/** Immutable archive for the exact accepted text. Never overwrites a version. */
export async function ensureLegalVersion(bundle: LegalBundle, db: LegalDb) {
  const key = versionKey(bundle.version);
  await db.platformConfig.createMany({data:[{key,value:{...bundle},description:"Version juridique immuable"}],skipDuplicates:true});
  const row = await db.platformConfig.findUnique({where:{key},select:{value:true}});
  if (!row || !sameLegalBundle(bundle,decodeLegalBundle(row.value))) throw new Error("Legal version mismatch");
}

export async function readLegalAdmin(db: LegalDb = prisma) {
  const published = await getPublishedLegalBundle(db);
  const row = await db.platformConfig.findUnique({where:{key:LEGAL_DRAFT_KEY},select:{value:true}});
  const draft: LegalDraft = row ? decodeLegalDraft(row.value) : {revision:"",terms:published.terms,privacy:published.privacy,updatedAt:null};
  const history = await db.platformConfig.findMany({where:{key:{startsWith:LEGAL_VERSION_PREFIX}},select:{value:true}});
  const versions = history.map(r=>decodeLegalBundle(r.value));
  if(!versions.some(v=>v.version===published.version)) versions.push(published);
  return {published,draft,history:versions.sort((a,b)=>(b.publishedAt??"").localeCompare(a.publishedAt??"")).map(({version,publishedAt,internalTest})=>({version,publishedAt,internalTest}))};
}
function assertRevision(current: LegalDraft, revision: string) {
  if(current.revision!==revision) throw new AppError(409,"LEGAL_CONFLICT","Le brouillon a changé. Rechargez avant de continuer.");
}
function translateConflict(error: unknown): never {
  if(error instanceof Prisma.PrismaClientKnownRequestError && ["P2034","P2002"].includes(error.code)) throw new AppError(409,"LEGAL_CONFLICT","Le document a changé. Rechargez avant de continuer.");
  throw error;
}
export async function saveLegalDraft(input: {revision:string; terms:string; privacy:string}) {
  if (!isLegalText(input.terms) || !isLegalText(input.privacy)) throw new AppError(400,"LEGAL_TEXT_INVALID","Les deux documents doivent être renseignés.");
  try {
    return await prisma.$transaction(async tx=>{
      const {draft} = await readLegalAdmin(tx);
      assertRevision(draft,input.revision);
      const next = {revision:randomUUID(),terms:input.terms,privacy:input.privacy,updatedAt:new Date().toISOString()};
      await tx.platformConfig.upsert({where:{key:LEGAL_DRAFT_KEY},create:{key:LEGAL_DRAFT_KEY,value:next,description:"Brouillon juridique privé"},update:{value:next}});
      return next;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  } catch(error) { return translateConflict(error); }
}
export async function publishLegalDraft(input:{revision:string; internalTest:boolean}) {
  try {
    return await prisma.$transaction(async tx=>{
      const {draft,published} = await readLegalAdmin(tx);
      assertRevision(draft,input.revision);
      if(!draft.revision) throw new AppError(400,"LEGAL_SAVE_FIRST","Enregistrez d’abord le brouillon.");
      await ensureLegalVersion(published,tx);
      const next:LegalBundle = {version:randomUUID(),publishedAt:new Date().toISOString(),terms:draft.terms,privacy:draft.privacy,internalTest:input.internalTest};
      await ensureLegalVersion(next,tx);
      await tx.platformConfig.upsert({where:{key:LEGAL_CURRENT_KEY},create:{key:LEGAL_CURRENT_KEY,value:{version:next.version},description:"Version juridique publiée"},update:{value:{version:next.version}}});
      const revision=randomUUID();
      await tx.platformConfig.update({where:{key:LEGAL_DRAFT_KEY},data:{value:{...draft,revision}}});
      return next;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  } catch(error) {return translateConflict(error);}
}
