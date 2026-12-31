import "server-only";
import type {Prisma} from "@prisma/client";
import {prisma} from "@/lib/prisma";
import {forbiddenError} from "@/lib/server/errors";
import {readPolicy} from "./pedagogy";
import {protectionSandboxRuntimeEnabled,protectionPilotUserAllowed} from "./protectionModel";
type Db=Prisma.TransactionClient|typeof prisma;
export async function getProtectedHybridEnrollmentId(userId:string,courseId:string,db:Db=prisma,lock=false):Promise<string|null>{
  if(!protectionPilotUserAllowed(userId)||!await protectionSandboxRuntimeEnabled(db,lock)||(await readPolicy(courseId,db)).baseAvailable===false)return null;
  const rows=lock?await db.$queryRaw<{id:string;teacher_id:string}[]>`SELECT e.id,e.teacher_id FROM fortia_protection_enrollments e JOIN users u ON u.id::text=e.learner_id JOIN courses c ON c.id::text=e.course_id
    WHERE e.learner_id=${userId} AND e.course_id=${courseId} AND e.snapshot->>'mode'='hybrid' AND e.status IN ('active','completed')
    AND e.installments->0->>'status' IN ('reserved','released') AND u.is_active AND u.account_status='active' AND c.moderation_status='ok' AND NOT c.funds_frozen FOR UPDATE OF e`:
    await db.$queryRaw<{id:string;teacher_id:string}[]>`SELECT e.id,e.teacher_id FROM fortia_protection_enrollments e JOIN users u ON u.id::text=e.learner_id JOIN courses c ON c.id::text=e.course_id
    WHERE e.learner_id=${userId} AND e.course_id=${courseId} AND e.snapshot->>'mode'='hybrid' AND e.status IN ('active','completed')
    AND e.installments->0->>'status' IN ('reserved','released') AND u.is_active AND u.account_status='active' AND c.moderation_status='ok' AND NOT c.funds_frozen`;
  return rows[0]&&protectionPilotUserAllowed(userId,rows[0].teacher_id)?rows[0].id:null;
}
export async function assertProtectedHybridAccess(db:Db,userId:string,courseId:string,expected:string){
  if(await getProtectedHybridEnrollmentId(userId,courseId,db,true)!==expected)throw forbiddenError("Accès de test à la formation suspendu.");
}
export async function protectedLessonRows(db:Db,enrollmentId:string,courseId:string){
  return db.$queryRaw<{lessonId:string}[]>`SELECT p.lesson_id AS "lessonId" FROM fortia_protection_lesson_progress p
    JOIN course_lessons l ON l.id::text=p.lesson_id JOIN course_chapters c ON l.chapter_id=c.id
    WHERE p.enrollment_id=${enrollmentId} AND c.course_id::text=${courseId}`;
}
export async function protectionCourseInUse(db:Db,courseId:string,hybridOnly=false):Promise<boolean>{
  // Safe if the feature/migration is not installed; never rely on feature flags to erase history.
  const exists=await db.$queryRaw<{name:string|null}[]>`SELECT to_regclass('fortia_protection_enrollments')::text AS name`;
  if(!exists[0]?.name)return false;
  const rows=await db.$queryRaw<{id:string}[]>`SELECT id FROM fortia_protection_enrollments WHERE course_id=${courseId} AND status<>'cancelled'
    AND installments->0->>'status'<>'unpaid' AND (NOT ${hybridOnly} OR snapshot->>'mode'='hybrid') LIMIT 1`;
  return !!rows[0];
}

