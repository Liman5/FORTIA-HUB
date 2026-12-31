// ============================================================
// FORTIA HUB — SERVICE MÉTIER DES FORMATIONS (Phase 6)
// ============================================================

import { readPolicy, writePolicy } from "./pedagogy";
import {protectionCourseInUse} from "./protectionAccess";
import { AppError } from "@/lib/server/errors";
import { prisma } from "@/lib/prisma";
import { UUID_PATTERN } from "@/lib/validation/common";
import { normalizeCourseLevel, slugifyCourseTitle } from "./courseIdentity";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export type CourseWriteData = Record<string, any>;

export async function uniqueCourseSlug(
  base: string,
  excludeId?: string,db:TransactionClient=prisma,
): Promise<string> {
  const root = slugifyCourseTitle(base) || `cours-${Date.now()}`;
  let candidate = root;
  let suffix = 2;
  while (suffix < 500) {
    const existing = await db.course
      .findUnique({ where: { slug: candidate }, select: { id: true } })
      .catch(() => null);
    if (!existing || existing.id === excludeId) return candidate;
    candidate = `${root}-${suffix}`;
    suffix += 1;
  }
  return `${root}-${Date.now()}`;
}

export async function resolveCourseCategoryId(
  ref: unknown,db:TransactionClient=prisma,
): Promise<string | undefined> {
  const value = String(ref || "").trim();
  if (!value) return undefined;
  const category = await db.courseCategory
    .findUnique({
      where: UUID_PATTERN.test(value) ? { id: value } : { code: value },
    })
    .catch(() => null);
  return category?.id ?? undefined;
}

async function createChapters(
  tx: TransactionClient,
  courseId: string,
  chapters: unknown,
): Promise<void> {
  if (!Array.isArray(chapters)) return;
  const current = await tx.courseChapter.findMany({
    where: { courseId },
    include: { lessons: true },
  });
  const saved = new Set(current.map((c) => c.id)),
    known = new Set(current.flatMap((c) => c.lessons.map((l) => l.id)));
  const keep: string[] = [],
    lessonIds: string[] = [];
  for (const [displayOrder, c] of chapters.entries()) {
    const data = {
      courseId,
      title: String(c.title || "Module " + (displayOrder + 1)),
      displayOrder,
    };
    const row = saved.has(c.id)
      ? await tx.courseChapter.update({ where: { id: c.id }, data })
      : await tx.courseChapter.create({ data });
    keep.push(row.id);
    if (!Array.isArray(c.lessons))
      throw new AppError(400, "INVALID_MODULE", "Module incomplet.");
    for (const [index, l] of c.lessons.entries()) {
      const oldLesson = current.flatMap(c=>c.lessons).find(p=>p.id===l.id);
      const fields = {
        chapterId: row.id,
        title: String(l.title || "Leçon " + (index + 1)),
        duration: String(l.duration || ""),
        type: l.type || "video",
        videoUrl: String(l.videoUrl || ""),
        content: String(l.content || ""),
        videoProtected: l.videoProtected===undefined?!!oldLesson?.videoProtected:!!l.videoProtected,
        videoCodeHash: typeof l.videoCodeHash==="string"?l.videoCodeHash:oldLesson?.videoCodeHash||"",
        displayOrder: index,
      };
      const lesson = known.has(l.id)
        ? await tx.courseLesson.update({ where: { id: l.id }, data: fields })
        : await tx.courseLesson.create({ data: fields });
      lessonIds.push(lesson.id);
    }
  }
  const omitted = [...known].filter((id) => !lessonIds.includes(id));
  if (omitted.length) {
    const [progress, enrolled, entitled] = await Promise.all([
      tx.courseLessonProgress.count({ where: { lessonId: { in: omitted } } }),
      tx.courseEnrollment.count({ where: { courseId } }),
      tx.entitlement.count({ where: { resourceType: "course", resourceId: courseId, status: "active" } }),
    ]);
    if (progress || enrolled || entitled || await protectionCourseInUse(tx,courseId,true))
      throw new AppError(
        409,
        "LESSON_IN_USE",
        "Une leçon déjà suivie ou accessible à un apprenant ne peut être supprimée. Conservez-la dans le programme.",
      );
    await tx.courseLesson.deleteMany({ where: { id: { in: omitted } } });
  }
  await tx.courseChapter.deleteMany({
    where: { courseId, id: { notIn: keep }, lessons: { none: {} } },
  });
}

async function createQuizzes(
  tx: TransactionClient,
  courseId: string,
  quizzes: unknown,
): Promise<void> {
  if (!Array.isArray(quizzes)) return;
  const current = await tx.courseQuiz.findMany({
    where: { courseId },
    select: { id: true },
  });
  const keep: string[] = [];
  for (const [index, quiz] of quizzes.entries()) {
    if (
      !quiz.question?.trim() ||
      !Array.isArray(quiz.options) ||
      !quiz.options.length ||
      quiz.options.some((v: unknown) => typeof v !== "string" || !v.trim()) ||
      !quiz.options.some(
        (_: unknown, i: number) =>
          quiz.correctAnswers?.includes(i) || i === quiz.correctAnswer,
      )
    )
      throw new AppError(400, "INVALID_QUIZ", "Question ou choix incomplet.");
    const data = {
      courseId,
      question: quiz.question,
      explanation: quiz.explanation || "",
      displayOrder: index,
    };
    const createdQuiz = current.some((q) => q.id === quiz.id)
      ? await tx.courseQuiz.update({ where: { id: quiz.id }, data })
      : await tx.courseQuiz.create({ data });
    keep.push(createdQuiz.id);
    await tx.quizOption.deleteMany({ where: { quizId: createdQuiz.id } });
    for (const [optionIndex, option] of quiz.options.entries()) {
      await tx.quizOption.create({
        data: {
          quizId: createdQuiz.id,
          optionText: option,
          isCorrect: Array.isArray(quiz.correctAnswers)
            ? quiz.correctAnswers.includes(optionIndex)
            : optionIndex === quiz.correctAnswer,
          displayOrder: optionIndex,
        },
      });
    }
  }
  await tx.courseQuiz.deleteMany({ where: { courseId, id: { notIn: keep } } });
}

/** Création administrative (l'instructeur n'est pas imposé par la session). */
export async function createCourseRecord(
  data: CourseWriteData,
): Promise<string> {
  if(data.pedagogy?.baseAvailable===false)throw new AppError(409,"LIVE_ONLY_STUDIO","Créez une formation en direct depuis votre studio formateur.");
  const categoryId = await resolveCourseCategoryId(data.category);
  return prisma.$transaction(
    async (tx) => {
      const course = await tx.course.create({
        data: {
          title: data.title || "Cours sans titre",
          slug: data.slug || "cours-" + Date.now(),
          categoryId,
          categoryLabel: data.categoryLabel || data.category || "",
          description: data.description || "",
          fullDescription: data.fullDescription || "",
          level: data.level || "Tous_niveaux",
          durationHours: data.durationHours || 0,
          lessonsCount: data.lessonsCount || 0,
          price: data.price || 0,
          rating: 0,
          reviewsCount: 0,
          studentsCount: 0,
          image: data.image || "",
          badge: data.badge || "",
          instructorName: data.instructorName || "",
          instructorRole: data.instructorRole || "",
          instructorAvatar: data.instructorAvatar || "",
          learningOutcomes: data.learningOutcomes || [],
          isPublished: data.isPublished ?? true,
          isFeatured: data.isFeatured ?? false,
        } as never,
      });
      await createChapters(tx, course.id, data.chapters);
      await createQuizzes(tx, course.id, data.quiz);
      await writePolicy(tx, course.id, data.pedagogy);
      return course.id;
    },
    { timeout: 30000 },
  );
}

export interface InstructorCourseInput {
  instructorId: string;
  centerId?: string | null;
  data: CourseWriteData;
}

export async function createInstructorCourseRecord(
  input: InstructorCourseInput,transaction?:TransactionClient,assignedId?:string,
): Promise<string> {
  const { data } = input;
  if(data.pedagogy?.baseAvailable===false&&(!assignedId||!input.centerId||data.isPublished!==false||!Number.isFinite(Number(data.price))||Number(data.price)<=0||data.chapters?.length||data.quiz?.length))
    throw new AppError(409,"LIVE_ONLY_STUDIO","Créez le brouillon en direct dans le studio, puis publiez les créneaux.");
  const categoryId = await resolveCourseCategoryId(
    data.category || data.categoryId,transaction,
  );
  const title = String(data.title || "").trim() || "Cours sans titre";
  const slug = await uniqueCourseSlug(String(data.slug || title),undefined,transaction);

  const save=async(tx:TransactionClient)=>{
      const course = await tx.course.create({
        data: {
          title,
          slug,
          id:assignedId,instructorId: input.instructorId,
          centerId: input.centerId || undefined,
          categoryId,
          categoryLabel: data.categoryLabel || data.category || "",
          description: data.description || "",
          fullDescription: data.fullDescription || "",
          level: normalizeCourseLevel(data.level),
          durationHours: data.durationHours || 0,
          lessonsCount: data.lessonsCount || 0,
          price: data.price || 0,
          image: data.image || "",
          badge: data.badge || "",
          instructorName: data.instructorName || "",
          instructorRole: data.instructorRole || "",
          instructorAvatar: data.instructorAvatar || "",
          learningOutcomes: data.learningOutcomes || [],
          isPublished: data.isPublished ?? false,
        } as never,
      });
      await createChapters(tx, course.id, data.chapters);
      await createQuizzes(tx, course.id, data.quiz);
      await writePolicy(tx, course.id, data.pedagogy);
      return course.id;
    };return transaction?save(transaction):prisma.$transaction(save,{timeout:30000});
}

export async function updateCourseRecord(
  courseId: string,
  data: CourseWriteData,
  options: { isAdmin: boolean },transaction?:TransactionClient,
): Promise<string> {
  const categoryId =
    data.categoryId ??
    (data.category ? await resolveCourseCategoryId(data.category,transaction) : undefined);

  const save=async(tx:TransactionClient)=>{
      await tx.$queryRaw`SELECT id FROM courses WHERE id::text=${courseId} FOR UPDATE`;
      const policy=await readPolicy(courseId,tx);
      const isLiveOnly=policy.baseAvailable===false;
      if(data.pedagogy?.baseAvailable!==undefined&&((data.pedagogy.baseAvailable===false)!==isLiveOnly))
        throw new AppError(409,"COURSE_MODE_IMMUTABLE","Le type de programme ne peut pas être changé après la création.");
      if(isLiveOnly&&(data.isPublished===true||data.chapters?.length||data.quiz?.length||data.price!==undefined&&(!Number.isFinite(Number(data.price))||Number(data.price)<=0)))
        throw new AppError(409,"LIVE_ONLY_STUDIO","Utilisez les créneaux accompagnés pour publier la formation en direct.");
      const updated = await tx.course.update({
        where: { id: courseId },
        data: {
          title: data.title ?? undefined,
          slug: data.slug ?? undefined,
          categoryId,
          categoryLabel: data.categoryLabel ?? undefined,
          description: data.description ?? undefined,
          fullDescription: data.fullDescription ?? undefined,
          level: data.level ? normalizeCourseLevel(data.level) : undefined,
          durationHours: data.durationHours ?? undefined,
          lessonsCount: data.lessonsCount ?? undefined,
          price: data.price ?? undefined,
          image: data.image ?? undefined,
          badge: data.badge ?? undefined,
          instructorName: data.instructorName ?? undefined,
          instructorRole: data.instructorRole ?? undefined,
          instructorAvatar: data.instructorAvatar ?? undefined,
          learningOutcomes: data.learningOutcomes ?? undefined,
          // Champs de réputation / mise en avant : réservés à l'administration.
          rating: options.isAdmin ? (data.rating ?? undefined) : undefined,
          reviewsCount: options.isAdmin
            ? (data.reviewsCount ?? undefined)
            : undefined,
          isPublished: data.isPublished ?? undefined,
          isFeatured: options.isAdmin
            ? (data.isFeatured ?? undefined)
            : undefined,
        } as never,
      });

      if (Array.isArray(data.chapters)) {
        await createChapters(tx, courseId, data.chapters);
      }
      if (Array.isArray(data.quiz)) {
        await createQuizzes(tx, courseId, data.quiz);
      }
      await writePolicy(tx, courseId, isLiveOnly&&data.pedagogy!==undefined?{...policy,...data.pedagogy,baseAvailable:false}:data.pedagogy);
      return updated.id;
    };return transaction?save(transaction):prisma.$transaction(save,{timeout:30000});
}

export async function suspendCourseRecord(courseId: string): Promise<string> {
  const updated = await prisma.course.update({
    where: { id: courseId },
    data: { isPublished: false } as never,
  });
  return updated.id;
}

export async function setCourseFeaturedRecord(
  courseId: string,
  isFeatured: boolean,
): Promise<{ id: string; isFeatured: boolean }> {
  return prisma.course.update({
    where: { id: courseId },
    data: { isFeatured } as never,
    select: { id: true, isFeatured: true },
  });
}

export async function archiveAndDeleteCourse(
  courseId: string,
): Promise<boolean> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: {
      chapters: { include: { lessons: true } },
      quizzes: { include: { options: true } },
      reviews: true,
      certificates: true,
    },
  });
  if (!course) return false;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM courses WHERE id::text=${courseId} FOR UPDATE`;
    if(await protectionCourseInUse(tx,courseId))throw new AppError(409,"COURSE_PROTECTED","Cette formation comporte des inscriptions protégées qui doivent être conservées.");
    const payload = JSON.parse(JSON.stringify(course)) as never;
    await tx.dataArchive.upsert({
      where: {
        tableName_recordId_reason: {
          tableName: "courses",
          recordId: course.id,
          reason: "course_deleted",
        },
      },
      create: {
        tableName: "courses",
        recordId: course.id,
        reason: "course_deleted",
        payload,
      },
      update: { payload, archivedAt: new Date() },
    });

    await tx.entitlement.updateMany({
      where: {
        resourceType: "course",
        resourceId: course.id,
        status: { in: ["active", "suspended"] },
      },
      data: { status: "revoked", revokedAt: new Date() },
    });

    await tx.course.delete({ where: { id: course.id } });
  });

  return true;
}
