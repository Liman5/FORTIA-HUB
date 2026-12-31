// ============================================================
// FORTIA HUB — PROGRESSION PÉDAGOGIQUE SERVEUR (Phase 3)
// ------------------------------------------------------------
// Source de vérité de la progression : une ligne par leçon terminée.
// Aucune valeur de progression envoyée par le navigateur n'est acceptée
// pour débloquer une attestation.
// ============================================================

import { Prisma } from "@prisma/client";
import {randomUUID} from "node:crypto";
import {getProtectedHybridEnrollmentId,assertProtectedHybridAccess,protectedLessonRows} from "./protectionAccess";
import { prisma } from "@/lib/prisma";
import {effectiveEntitlement,isSandboxEntitlement,sandboxEntitlementPaymentId,legacySandboxCourse} from "@/lib/modules/payments/entitlements";
import {
  completion,
  groupRules,
  matchesAnswer,
  defaultRule,
} from "@/lib/data/pedagogy";
import { readPolicy } from "./pedagogy";
import { AppError, forbiddenError, notFoundError } from "@/lib/server/errors";

type Db = Prisma.TransactionClient | typeof prisma;

export const QUIZ_PASS_THRESHOLD = 0.7;

export interface CourseAccess {
  course: {
    id: string;
    title: string;
    categoryLabel: string;
    price: unknown;
    isPublished: boolean;
    instructorId?: string | null;
    moderationStatus?: string;
  };
  enrollmentId: string | null;
  entitled: boolean;
  /** Temporary sandbox-only access: never creates a legacy entitlement. */
  hybridEnrollmentId?: string;
  pilotPaymentId?: string;
}

export interface CourseProgressSummary {
  totalLessons: number;
  completedLessons: number;
  progressPercent: number;
  totalQuizzes: number;
  bestQuiz: {
    score: number;
    total: number;
    percent: number;
    passed: boolean;
  } | null;
}

/** Vérifie l'accès réel (entitlement, inscription ou formation gratuite publiée). */
export async function assertCourseAccess(
  userId: string,
  courseId: string,
  loadedCourse?: CourseAccess["course"],
): Promise<CourseAccess> {
  const course =
    loadedCourse?.id === courseId
      ? loadedCourse
      : await prisma.course.findUnique({
          where: { id: courseId },
          select: {
            id: true,
            title: true,
            categoryLabel: true,
            price: true,
            isPublished: true,
            instructorId: true,
            moderationStatus: true,
          },
        });
  if (course?.moderationStatus && course.moderationStatus!=="ok" && course.instructorId!==userId) throw forbiddenError("Formation suspendue.");
  if (!course) throw notFoundError("Formation introuvable.");

  if(course.instructorId!==userId&&(await readPolicy(courseId)).baseAvailable===false)throw forbiddenError("Cette formation se suit en direct depuis le calendrier.");
  const isFree = Number(course.price) === 0 && course.isPublished;
  if (!isFree && course.instructorId !== userId) {
    const [grant, enrollment] = await Promise.all([
      prisma.entitlement.findUnique({
        where: {
          userId_resourceType_resourceId: {
            userId,
            resourceType: "course",
            resourceId: courseId,
          },
        },
      }),
      prisma.courseEnrollment.findUnique({
        where: { userId_courseId: { userId, courseId } },
        select: { id: true },
      }),
    ]);
    const entitled = grant ? await effectiveEntitlement(grant) : false;
    if (grant ? !entitled : !enrollment||await legacySandboxCourse(userId,courseId)) {
      const hybridEnrollmentId=await getProtectedHybridEnrollmentId(userId,courseId);
      if(hybridEnrollmentId)return {course,enrollmentId:null,entitled:false,hybridEnrollmentId};
      throw forbiddenError("Vous n'avez pas accès à cette formation.");
    }
    const pilotPaymentId=grant&&await isSandboxEntitlement(grant)?await sandboxEntitlementPaymentId(grant):null;
    return { course, enrollmentId:pilotPaymentId?null:enrollment?.id || null, entitled, ...(pilotPaymentId?{pilotPaymentId}:{}) };
  }

  const enrollment = await prisma.courseEnrollment.findUnique({
    where: { userId_courseId: { userId, courseId } },
    select: { id: true },
  });
  return { course, enrollmentId: enrollment?.id || null, entitled: false };
}

async function assertPilotAccess(tx:Db,userId:string,courseId:string,paymentId:string){
  const grant=await tx.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId,resourceType:"course",resourceId:courseId}}});
  if(!grant||paymentId!==await sandboxEntitlementPaymentId(grant,tx)||!await effectiveEntitlement(grant,tx,true))throw forbiddenError("Accès de test indisponible.");
}

/** Calcule la progression à partir des preuves serveur uniquement. */
export async function computeCourseProgress(
  userId: string,
  courseId: string,
  db: Db = prisma,
  hybridEnrollmentId?:string,
  pilotPaymentId?:string,
): Promise<CourseProgressSummary> {
  const [totalLessons, completedLessons, questions, attempts, policy] =
    await Promise.all([
      db.courseLesson.count({ where: { chapter: { courseId } } }),
      pilotPaymentId?db.$queryRaw<{lesson_id:string}[]>`SELECT p.lesson_id FROM fortia_sandbox_lesson_progress p JOIN course_lessons l ON l.id=p.lesson_id JOIN course_chapters c ON c.id=l.chapter_id WHERE p.payment_id=${pilotPaymentId}::uuid AND c.course_id=${courseId}::uuid`.then(r=>r.length):hybridEnrollmentId?protectedLessonRows(db,hybridEnrollmentId,courseId).then(r=>r.length):db.courseLessonProgress.count({ where: { userId, courseId } }),
      db.courseQuiz.findMany({
        where: { courseId },
        orderBy: { displayOrder: "asc" },
        select: { id: true },
      }),
      pilotPaymentId?db.$queryRaw<{score:number,total:number,passed:boolean,answers:unknown}[]>`SELECT score,total,passed,answers FROM fortia_sandbox_quiz_attempts WHERE payment_id=${pilotPaymentId}::uuid AND course_id=${courseId}::uuid ORDER BY created_at DESC`:hybridEnrollmentId?db.$queryRaw<{score:number,total:number,passed:boolean,answers:unknown}[]>`SELECT score,total,passed,answers FROM fortia_protection_quiz_attempts WHERE enrollment_id=${hybridEnrollmentId} ORDER BY created_at DESC`:db.courseQuizAttempt.findMany({
        where: { userId, courseId },
        orderBy: { createdAt: "desc" },
        select: { score: true, total: true, passed: true, answers: true },
      }),
      readPolicy(courseId, db),
    ]);

  const required = groupRules(
    questions.map((q) => q.id),
    policy,
  ).filter((g) => g.rule.required);
  const totalQuizzes = required.reduce((sum, g) => sum + g.ids.length, 0);
  const results = required.map(
    (group) =>
      attempts
        .filter(
          (a) =>
            group.ids.every((id) => Object.hasOwn(a.answers as object, id)) &&
            a.total === group.ids.length,
        )
        .sort((a, b) => b.score - a.score)[0],
  );
  const score = results.reduce((sum, a) => sum + (a?.score || 0), 0);
  const bestQuiz =
    totalQuizzes && results.some(Boolean)
      ? {
          score,
          total: totalQuizzes,
          percent: Math.round((100 * score) / totalQuizzes),
          passed: results.every(
            (a, i) =>
              !!a?.passed &&
              100 * a.score >= a.total * required[i].rule.threshold,
          ),
        }
      : null;
  const progressPercent = Math.min(
    completion(completedLessons, totalLessons),
    totalQuizzes && !bestQuiz?.passed ? 99 : 100,
  );
  return {
    totalLessons,
    completedLessons,
    progressPercent,
    totalQuizzes,
    bestQuiz,
  };
}

/** Met à jour l'inscription et le cache d'affichage (jamais une preuve). */
async function syncProgressCache(
  userId: string,
  courseId: string,
  summary: CourseProgressSummary,
  db: Db = prisma,
): Promise<void> {
  const completedAt = summary.progressPercent === 100 ? new Date() : null;
  await db.courseEnrollment.upsert({
    where: { userId_courseId: { userId, courseId } },
    create: {
      userId,
      courseId,
      progress: summary.progressPercent,
      completedAt,
    },
    update: {
      progress: summary.progressPercent,
      completedAt,
    },
  });

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { courseProgress: true },
  });
  let map: Record<string, number> = {};
  try {
    const parsed =
      typeof user?.courseProgress === "string"
        ? JSON.parse(user.courseProgress)
        : user?.courseProgress;
    if (parsed && typeof parsed === "object") map = { ...parsed };
  } catch {
    map = {};
  }
  map[courseId] = summary.progressPercent;
  await db.user.update({
    where: { id: userId },
    data: { courseProgress: map as never },
  });
}

/** Enregistre (ou retire) la complétion d'une leçon appartenant au cours. */
export async function recordLessonProgress(
  userId: string,
  courseId: string,
  lessonId: string,
  completed: boolean,
  evidence?: { position: number; total: number; elapsed: number },
): Promise<CourseProgressSummary> {
  const access=await assertCourseAccess(userId, courseId);
  const hybrid=access.hybridEnrollmentId;
  const pilot=access.pilotPaymentId;

  const lesson = await prisma.courseLesson.findFirst({
    where: { id: lessonId, chapter: { courseId } },
    select: { id: true, type: true, content: true, videoUrl: true },
  });
  if (!lesson) {
    throw new AppError(
      400,
      "LESSON_NOT_IN_COURSE",
      "Cette leçon n'appartient pas à la formation.",
    );
  }

  if (completed) {
    const policy=await readPolicy(courseId);
    const media =
      lesson.type === "video" ||
      ["audio", "pdf"].includes(lesson.content) ||
      /\.pdf$/i.test(lesson.videoUrl);
    if (lesson.type === "quiz") {
      const result = await computeCourseProgress(userId, courseId,prisma,hybrid,pilot);
      if (!result.bestQuiz?.passed)
        throw new AppError(409, "QUIZ_REQUIRED", "Validez le quiz.");
    } else if (
      !evidence ||
      evidence.elapsed <
        (media
          ? 1
          : Math.min(60, Math.max(4, lesson.content.length * 0.025))) ||
      evidence.total <= 0 ||
      evidence.position > evidence.total ||
      evidence.position / evidence.total <
        (lesson.content === "pdf" ? 1 : (policy.threshold??90)/100) ||
      (media && !lesson.videoUrl) ||
      (!media && !lesson.content.trim() && !lesson.videoUrl.trim())
    ) {
      throw new AppError(
        409,
        "READ_REQUIRED",
        "Terminez la lecture du support avant de valider.",
      );
    }
  }
  return prisma.$transaction(async (tx) => {
    if(pilot){
      await assertPilotAccess(tx,userId,courseId,pilot);
      if(completed)await tx.$executeRaw`INSERT INTO fortia_sandbox_lesson_progress(payment_id,lesson_id) VALUES(${pilot}::uuid,${lessonId}::uuid) ON CONFLICT(payment_id,lesson_id) DO UPDATE SET completed_at=now()`;
      else await tx.$executeRaw`DELETE FROM fortia_sandbox_lesson_progress WHERE payment_id=${pilot}::uuid AND lesson_id=${lessonId}::uuid`;
      return computeCourseProgress(userId,courseId,tx,undefined,pilot);
    }
    if(hybrid){
      await assertProtectedHybridAccess(tx,userId,courseId,hybrid);
      if(completed)await tx.$executeRaw`INSERT INTO fortia_protection_lesson_progress(enrollment_id,lesson_id) VALUES(${hybrid},${lessonId}) ON CONFLICT(enrollment_id,lesson_id) DO UPDATE SET completed_at=now()`;
      else await tx.$executeRaw`DELETE FROM fortia_protection_lesson_progress WHERE enrollment_id=${hybrid} AND lesson_id=${lessonId}::uuid`;
      return computeCourseProgress(userId,courseId,tx,hybrid);
    }
    if (completed) {
      await tx.courseLessonProgress.upsert({
        where: { userId_lessonId: { userId, lessonId } },
        create: { userId, courseId, lessonId },
        update: { completedAt: new Date() },
      });
    } else {
      await tx.courseLessonProgress.deleteMany({ where: { userId, lessonId } });
    }

    const summary = await computeCourseProgress(userId, courseId, tx);
    await syncProgressCache(userId, courseId, summary, tx);
    return summary;
  });
}

export interface QuizCorrection {
  quizId: string;
  correctOptionId: string;
  correctOptionIndex: number;
  explanation: string;
  isCorrect: boolean;
}

export interface QuizAttemptResult {
  score: number;
  total: number;
  percent: number;
  passed: boolean;
  corrections: QuizCorrection[];
}

/**
 * Calcule le score À PARTIR DES RÉPONSES et des bonnes réponses en base.
 * Le navigateur ne peut donc jamais déclarer un score ou une réussite.
 */
export async function recordQuizAttempt(
  userId: string,
  courseId: string,
  answers: Array<{ quizId: string; optionId: string }>,
  scope = "Final",
  start = false,
) {
  const access=await assertCourseAccess(userId,courseId);
  const hybrid=access.hybridEnrollmentId;
  const pilot=access.pilotPaymentId;
  return prisma.$transaction(
    async (tx) => {
      if(pilot)await assertPilotAccess(tx,userId,courseId,pilot);
      if(hybrid)await assertProtectedHybridAccess(tx,userId,courseId,hybrid);
      const all = await tx.courseQuiz.findMany({
        where: { courseId },
        orderBy: { displayOrder: "asc" },
        include: { options: { orderBy: { displayOrder: "asc" } } },
      });
      const policy = await readPolicy(courseId, tx);
      const group = groupRules(
        all.map((q) => q.id),
        policy,
      ).find((g) => g.rule.scope === scope);
      if (!group) throw new AppError(409, "NO_QUIZ", "Quiz indisponible.");
      const quizzes = all.filter((q) => group.ids.includes(q.id));
      const key = pilot?"academy:timer:sandbox:"+pilot+":"+group.ids[0]:hybrid?"academy:timer:protection:"+hybrid+":"+group.ids[0]:"academy:timer:" + userId + ":" + group.ids[0];
      const now = Date.now();
      await tx.platformConfig.createMany({
        data: [{ key, value: { until: 0 } }],
        skipDuplicates: true,
      });
      const [timer] = await tx.$queryRaw<
        { value: { until: number } }[]
      >`SELECT value FROM platform_config WHERE key = ${key} FOR UPDATE`;
      const previous = pilot?await tx.$queryRaw<{answers:unknown}[]>`SELECT answers FROM fortia_sandbox_quiz_attempts WHERE payment_id=${pilot}::uuid AND course_id=${courseId}::uuid`:hybrid?await tx.$queryRaw<{answers:unknown}[]>`SELECT answers FROM fortia_protection_quiz_attempts WHERE enrollment_id=${hybrid}`:await tx.courseQuizAttempt.findMany({
        where: { userId, courseId },
        select: { answers: true },
      });
      const count = previous.filter((a) =>
        Object.hasOwn(a.answers as object, group.ids[0]),
      ).length;
      const { minutes, tries, threshold } = group.rule;
      if (tries && count >= tries)
        throw new AppError(409, "LIMIT", "Nombre de tentatives atteint.");
      const until = timer.value.until;
      if (minutes && until && until < now) {
        if(pilot)await tx.$executeRaw`INSERT INTO fortia_sandbox_quiz_attempts(id,course_id,payment_id,score,total,passed,answers) VALUES(${randomUUID()},${courseId}::uuid,${pilot}::uuid,0,${quizzes.length},false,${JSON.stringify({[group.ids[0]]:"timeout"})}::jsonb)`;
        else if(hybrid)await tx.$executeRaw`INSERT INTO fortia_protection_quiz_attempts(id,enrollment_id,score,total,passed,answers) VALUES(${randomUUID()},${hybrid},0,${quizzes.length},false,${JSON.stringify({[group.ids[0]]:"timeout"})}::jsonb)`;
        else await tx.courseQuizAttempt.create({
          data: {
            userId,
            courseId,
            score: 0,
            total: quizzes.length,
            passed: false,
            answers: { [group.ids[0]]: "timeout" },
          },
        });
        await tx.platformConfig.update({
          where: { key },
          data: { value: { until: 0 } },
        });
        return { expired: true };
      }
      if (start) {
        const deadline = until || (minutes ? now + minutes * 60000 : 0);
        await tx.platformConfig.update({
          where: { key },
          data: { value: { until: deadline } },
        });
        return { deadline, count };
      }
      if (minutes && !until)
        throw new AppError(409, "START_REQUIRED", "Démarrez le quiz.");
      const stored = Object.fromEntries(
        answers.map((a) => [a.quizId, a.optionId]),
      );
      if (
        answers.length !== quizzes.length ||
        group.ids.some((id) => !stored[id]?.trim())
      )
        throw new AppError(
          400,
          "INCOMPLETE_QUIZ",
          "Répondez à toutes les questions.",
        );
      const corrections = quizzes.map((q) => {
        const format = (policy.rules[all.indexOf(q)] || defaultRule).format;
        if (
          format !== "Courte" &&
          stored[q.id]
            .split(",")
            .some((id) => !q.options.some((o) => o.id === id))
        )
          throw new AppError(400, "INVALID_OPTION", "Option invalide.");
        return {
          quizId: q.id,
          isCorrect: matchesAnswer(format, q.options, stored[q.id]),
          explanation: q.explanation,
          correctOptionIndex: q.options.findIndex((o) => o.isCorrect),
          correctOptionId: q.options.find((o) => o.isCorrect)?.id || "",
        };
      });
      const total = quizzes.length,
        score = corrections.filter((c) => c.isCorrect).length,
        passed = 100 * score >= threshold * total;
      if(pilot)await tx.$executeRaw`INSERT INTO fortia_sandbox_quiz_attempts(id,course_id,payment_id,score,total,passed,answers) VALUES(${randomUUID()},${courseId}::uuid,${pilot}::uuid,${score},${total},${passed},${JSON.stringify(stored)}::jsonb)`;
      else if(hybrid) await tx.$executeRaw`INSERT INTO fortia_protection_quiz_attempts(id,enrollment_id,score,total,passed,answers) VALUES(${randomUUID()},${hybrid},${score},${total},${passed},${JSON.stringify(stored)}::jsonb)`;
      else await tx.courseQuizAttempt.create({
        data: { userId, courseId, score, total, passed, answers: stored },
      });
      await tx.platformConfig.update({
        where: { key },
        data: { value: { until: 0 } },
      });
      const summary = await computeCourseProgress(userId, courseId, tx,hybrid,pilot);
      if(!hybrid&&!pilot)await syncProgressCache(userId, courseId, summary, tx);
      return {
        total,
        score,
        passed,
        percent: Math.round((100 * score) / total),
        corrections,
        count: count + 1,
        allPassed: summary.bestQuiz?.passed ?? !summary.totalQuizzes,
      };
    },
    { timeout: 15000 },
  );
}
