import { notFound, redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import type { NextRequest } from "next/server";
import { AppShell } from "@/components/layout/AppShell";
import { CourseLearningPage } from "@/components/learning/CourseLearningPage";
import { getLearnLessonKind, type LearnCourse, type LearnProgress } from "@/components/learning/learningModel";
import { prisma } from "@/lib/prisma";
import { publicCatalogueName } from "@/lib/data/explorer";
import { getCurrentUser } from "@/lib/services/authSession";
import {readPolicy} from "@/lib/modules/academy/pedagogy";
import {protectedLessonRows} from "@/lib/modules/academy/protectionAccess";
import { assertCourseAccess,computeCourseProgress,type CourseAccess } from "@/lib/modules/academy/progress";
import { isAppError } from "@/lib/server/errors";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Lecteur de formation | FORTIA HUB",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lesson?: string | string[] }>;
}) {
  const [{ slug }, query, cookieStore, requestHeaders] = await Promise.all([params, searchParams, cookies(),headers()]);
  const nativeCaptureRequired=(requestHeaders.get("user-agent")||"").includes("FortiaAndroid/");
  const selected = typeof query.lesson === "string" && query.lesson.length <= 128 ? query.lesson : "";
  const viewer = await getCurrentUser({ cookies: cookieStore } as unknown as NextRequest).catch(() => null);
  if (!viewer) {
    const next = "/course/" + encodeURIComponent(slug) + "/learn" + (selected ? "?" + new URLSearchParams({ lesson: selected }) : "");
    redirect("/login?" + new URLSearchParams({ next }));
  }

  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(slug);
  const course = await prisma.course.findFirst({
    where: { moderationStatus:"ok", ...(uuid ? { OR: [{ slug }, { id: slug }] } : { slug }) },
    select: { id: true,image:true, title: true, slug: true, categoryLabel: true, instructorId:true,instructorName: true, price: true, isPublished: true },
  });
  if (!course) notFound();
  let access:CourseAccess;
  try {
    access=await assertCourseAccess(viewer.id, course.id, course);
  } catch (error) {
    if (isAppError(error) && error.status === 403) redirect("/course/" + encodeURIComponent(course.slug || course.id));
    throw error;
  }

  const hybrid=access.hybridEnrollmentId;
  const pilot=access.pilotPaymentId;
  const [chapters, quiz, finished, certificate] = await Promise.all([
    prisma.courseChapter.findMany({
      where: { courseId: course.id },
      orderBy: { displayOrder: "asc" },
      select: {
        id: true, title: true,
        lessons: {
          orderBy: { displayOrder: "asc" },
          select: { id: true, title: true, duration: true, type: true, content: true, videoUrl: true, videoProtected: true },
        },
      },
    }),
    prisma.courseQuiz.findMany({
      where: { courseId: course.id },
      orderBy: { displayOrder: "asc" },
      select: { id: true, question: true, options: { orderBy: { displayOrder: "asc" }, select: { id: true, optionText: true } } },
    }),
    pilot?prisma.$queryRaw<{lessonId:string}[]>`SELECT p.lesson_id AS "lessonId" FROM fortia_sandbox_lesson_progress p JOIN course_lessons l ON l.id=p.lesson_id JOIN course_chapters c ON c.id=l.chapter_id WHERE p.payment_id=${pilot}::uuid AND c.course_id=${course.id}::uuid`:hybrid?protectedLessonRows(prisma,hybrid,course.id):prisma.courseLessonProgress.findMany({
      where: { userId: viewer.id, courseId: course.id },
      select: { lessonId: true },
    }),

    hybrid||pilot?Promise.resolve(null):prisma.certificate.findFirst({
      where: { userId: viewer.id, courseId: course.id },
      select: { certificateNumber: true, studentName: true, courseTitle: true, category: true, issueDate: true, grade: true, qrCodeUrl: true, verified: true },
    }),
  ]);

  const [basePolicy,summary]=await Promise.all([readPolicy(course.id),computeCourseProgress(viewer.id,course.id,prisma,hybrid,pilot)]);
  const policy=hybrid||pilot?{...basePolicy,offline:false,certificate:false}:basePolicy;
  const prefix=pilot?"academy:position:sandbox:"+pilot+":":hybrid?"academy:position:protection:"+hybrid+":":"academy:position:"+viewer.id+":"+course.id+":";
 const positions=Object.fromEntries((await prisma.platformConfig.findMany({where:{key:{startsWith:prefix}}})).map(r=>[r.key.slice(prefix.length),r.value])) as NonNullable<LearnCourse["positions"]>;
 const last=Object.keys(positions).sort((a,b)=>positions[b].at-positions[a].at)[0];
 const serialized: LearnCourse = {positions,last,policy,cover:course.image,
    id: course.id, slug: course.slug, title: course.title, category: course.categoryLabel, instructor: publicCatalogueName([course.instructorName], "Équipe pédagogique"),
    chapters: chapters.map((chapter) => ({
      id: chapter.id, title: chapter.title,
      lessons: chapter.lessons.map((lesson) => {
        const kind = getLearnLessonKind(lesson.type, lesson.content, lesson.videoUrl);
        return {
          id: lesson.id, title: lesson.title, duration: lesson.duration, kind,
          content: kind === "article" ? lesson.content || (!/^(?:https?:|course-media)/.test(lesson.videoUrl)?lesson.videoUrl:"") : "",
          hasMedia: (kind === "audio" || kind === "video" || kind === "pdf") && Boolean(lesson.videoUrl.trim()),
          videoProtected: ["video", "audio", "pdf"].includes(kind) && lesson.videoProtected,
        };
      }),
    })),
    // Neither answers/corrections nor private media references go into the client payload.
    quiz: quiz.map((question,i) => ({
      id: question.id, question: question.question,
      options: policy.rules[i]?.format==="Courte"?[]:question.options.map((option) => ({ id: option.id, label: option.optionText })),
    })),
  };

  const progress: LearnProgress = {
    completedLessonIds: finished.map((item) => item.lessonId),
    bestQuiz:summary.bestQuiz,
    certificate: certificate ? { ...certificate, id: certificate.certificateNumber, courseId: course.id } : null,
  };
  return (
    <AppShell>
      <CourseLearningPage key={course.id + ":" + viewer.id} accountId={viewer.id} course={serialized} initialLessonId={selected} progress={progress} nativeCaptureRequired={nativeCaptureRequired} />
    </AppShell>
  );
}
