import { getCurrentUser } from "@/lib/services/authSession";
import { prisma } from "@/lib/prisma";
import {
  forbiddenError,
  unauthorizedError,
  withApiRoute,
} from "@/lib/server/errors";
import { enforceRateLimit } from "@/lib/server/rateLimits";
import {effectiveEntitlement,isSandboxEntitlement} from "@/lib/modules/payments/entitlements";
export const GET = withApiRoute(async (req) => {
  const user = await getCurrentUser(req);
  if (!user) throw unauthorizedError();
  if (
    user.kycStatus !== "approuve" &&
    !["admin", "superadmin", "super_admin"].includes(user.accountType)
  )
    throw forbiddenError("Validation requise.");
  await enforceRateLimit("academyProgress", req, user.id);
  const params = new URL(req.url).searchParams;
  const courseId = params.get("course") || "";
  const page = Math.min(10000, Math.max(0, Number(params.get("page")) | 0));
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      instructorId: user.id,
      OR: [{ centerId: null }, { center: { status: "active" } }],
    },
    select: {
      id: true,
      rating: true,
      _count: { select: { reviews: true, enrollments: true } },
    },
  });
  if (!course) throw forbiddenError("Formation inaccessible.");
  const [students, revenue] = await Promise.all([
    prisma.courseEnrollment.findMany({
      where: { courseId },
      orderBy: [{ enrolledAt: "desc" }, { id: "asc" }],
      skip: page * 20,
      take: 20,
      select: {
        userId: true,
        progress: true,
        user: {
          select: {
            name: true,
            quizAttempts: {
              where: { courseId },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { score: true, total: true },
            },
          },
        },
      },
    }),
    prisma.instructorCommission.aggregate({
      where: { courseId, instructorId: user.id, order: { status: "Paye" } },
      _sum: { instructorEarningsUsd: true },
    }),
  ]);
  const rights = await prisma.entitlement.findMany({
    where: {
      resourceType: "course",
      resourceId: courseId,
      userId: { in: students.map((s) => s.userId) },
    },
  });
  const invalid = new Set(
    (await Promise.all(rights.map(async r=>!await effectiveEntitlement(r)||await isSandboxEntitlement(r)?r.userId:null))).filter(Boolean),
  );
  return Response.json(
    {
      reviews: course._count.reviews,
      rating: Number(course.rating),
      count: course._count.enrollments,
      revenue: Number(revenue._sum.instructorEarningsUsd || 0),
      students: students
        .filter((s) => !invalid.has(s.userId))
        .map((s) => ({
          name: s.user.name.includes("@")
            ? "Apprenant"
            : s.user.name.split(" ")[0],
          progress: s.progress,
          last: s.user.quizAttempts[0],
        })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
