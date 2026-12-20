import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { AppShell } from "@/components/layout/AppShell";
import { CourseLearningPage } from "@/components/learning/CourseLearningPage";
import { getLearnLessonKind, type LearnCourse, type LearnProgress } from "@/components/learning/learningModel";
import { prisma } from "@/lib/prisma";
import { publicCatalogueName } from "@/lib/data/explorer";
import { getCurrentUser } from "@/lib/services/authSession";
import { assertCourseAccess } from "@/lib/modules/academy/progress";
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
  const [{ slug }, query, cookieStore] = await Promise.all([params, searchParams, cookies()]);
  const selected = typeof query.lesson === "string" && query.lesson.length <= 128 ? query.lesson : "";
  const viewer = await getCurrentUser({ cookies: cookieStore } as unknown as NextRequest).catch(() => null);
  if (!viewer) {
    const next = "/course/" + encodeURIComponent(slug) + "/learn" + (selected ? "?" + new URLSearchParams({ lesson: selected }) : "");
    redirect("/login?" + new URLSearchParams({ next }));
  }

  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(slug);
  const course = await prisma.course.findFirst({
    where: { isPublished: true, ...(uuid ? { OR: [{ slug }, { id: slug }] } : { slug }) },
    select: { id: true, title: true, slug: true, categoryLabel: true, instructorName: true, price: true, isPublished: true },
  });
  if (!course) notFound();
  try {
    await assertCourseAccess(viewer.id, course.id, course);
  } catch (error) {
    if (isAppError(error) && error.status === 403) redirect("/course/" + encodeURIComponent(course.slug || course.id));
    throw error;
  }

  const [chapters, quiz, finished, attempts, certificate] = await Promise.all([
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
    prisma.courseLessonProgress.findMany({
      where: { userId: viewer.id, courseId: course.id },
      select: { lessonId: true },
    }),
    prisma.courseQuizAttempt.findMany({
      where: { userId: viewer.id, courseId: course.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { score: true, total: true, passed: true },
    }),
    prisma.certificate.findFirst({
      where: { userId: viewer.id, courseId: course.id },
      select: { certificateNumber: true, studentName: true, courseTitle: true, category: true, issueDate: true, grade: true, qrCodeUrl: true, verified: true },
    }),
  ]);

  const serialized: LearnCourse = {
    id: course.id, slug: course.slug, title: course.title, category: course.categoryLabel, instructor: publicCatalogueName([course.instructorName], "Équipe pédagogique"),
    chapters: chapters.map((chapter) => ({
      id: chapter.id, title: chapter.title,
      lessons: chapter.lessons.map((lesson) => {
        const kind = getLearnLessonKind(lesson.type, lesson.content, lesson.videoUrl);
        return {
          id: lesson.id, title: lesson.title, duration: lesson.duration, kind,
          content: kind === "article" ? lesson.content : "",
          hasMedia: (kind === "video" || kind === "pdf") && Boolean(lesson.videoUrl.trim()),
          videoProtected: kind === "video" && lesson.videoProtected,
        };
      }),
    })),
    // Neither answers/corrections nor private media references go into the client payload.
    quiz: quiz.map((question) => ({
      id: question.id, question: question.question,
      options: question.options.map((option) => ({ id: option.id, label: option.optionText })),
    })),
  };
  const bestQuiz = attempts
    .map((item) => ({ ...item, percent: item.total > 0 ? Math.round(100 * item.score / item.total) : 0 }))
    .sort((a, b) => b.percent - a.percent)[0] || null;
  const progress: LearnProgress = {
    completedLessonIds: finished.map((item) => item.lessonId),
    bestQuiz,
    certificate: certificate ? { ...certificate, id: certificate.certificateNumber, courseId: course.id } : null,
  };
  return (
    <AppShell>
      <CourseLearningPage key={course.id + ":" + viewer.id} accountId={viewer.id} course={serialized} initialLessonId={selected} progress={progress} />
    </AppShell>
  );
}
