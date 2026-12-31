// ============================================================
// FORTIA HUB — HANDLER D'ÉCRITURE : ACADÉMIE
// ------------------------------------------------------------
// Adaptateur HTTP : autorisation, identité de session, appel du
// service métier `lib/modules/academy`, réponse compatible.
// ============================================================

import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import {
  WriteError,
  assertCenterAccess,
  assertCourseAccess,
  requireActorUser,
} from "@/lib/server/writeAuthorization";
import { uuidOrNull } from "@/lib/validation/common";
import {
  archiveAndDeleteCourse,
  createCourseRecord,
  createInstructorCourseRecord,
  setCourseFeaturedRecord,
  suspendCourseRecord,
  updateCourseRecord,
} from "@/lib/modules/academy/courses";
import {
  createCourseCategory,
  deleteCourseCategory,
  updateCourseCategory,
} from "@/lib/modules/academy/categories";
import type { WriteHandlerContext } from "../types";

export async function handleAcademyAction(
  action: string,
  context: WriteHandlerContext,
): Promise<Response | null> {
  const { auth, data } = context;

  if (
    !auth.isAdmin &&
    (action === "submit-course-by-instructor" || action === "update-course")
  ) {
    const owner = requireActorUser(auth);
    if(action==="submit-course-by-instructor"&&owner.kycStatus!=="approuve")throw new WriteError(403,"Vérification professionnelle requise pour créer une formation.");
    if (action === "update-course") await assertCourseAccess(auth, data.id);
    const course =
      action === "update-course"
        ? await prisma.course.findUnique({
            where: { id: String(data.id) },
            select: { centerId: true, moderationStatus: true },
          })
        : null;
    const centerId = course?.centerId || uuidOrNull(data.centerId);
    const center = centerId
      ? await prisma.trainingCenter.findUnique({
          where: { id: centerId },
          select: { status: true, feePaid: true, ownerId: true },
        })
      : null;
    if (
      center?.status === "banned" ||
      (!course && (!center || center.ownerId !== owner.id))
    )
      throw new WriteError(403, "Centre de formation inaccessible.");
    if (
      data.isPublished &&
      (owner.kycStatus !== "approuve" ||
        (course && course.moderationStatus !== "ok") ||
        (!center || center.status !== "active"))
    )
      throw new WriteError(
        403,
        "Publication indisponible. Vérifiez la validation KYC, l’activation du centre et la modération.",
      );
  }
  switch (action) {
    case "create-course": {
      const id = await createCourseRecord(data);
      return NextResponse.json({ success: true, id });
    }

    case "update-course": {
      // Propriétaire de la formation ou administrateur uniquement.
      await assertCourseAccess(auth, data.id);
      const id = await updateCourseRecord(String(data.id), data, {
        isAdmin: auth.isAdmin,
      });
      return NextResponse.json({ success: true, id });
    }

    case "create-course-category": {
      const result = await createCourseCategory(data);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status || 400 },
        );
      }
      return NextResponse.json({
        success: true,
        id: result.id,
        code: result.code,
      });
    }

    case "update-course-category": {
      const result = await updateCourseCategory(data);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status || 400 },
        );
      }
      return NextResponse.json({ success: true, id: result.id });
    }

    case "delete-course-category": {
      const result = await deleteCourseCategory(data.id);
      if (!result.ok) {
        return NextResponse.json(
          { error: result.error },
          { status: result.status || 400 },
        );
      }
      return NextResponse.json({ success: true });
    }

    case "set-course-featured": {
      if (!data.courseId) {
        return NextResponse.json({ error: "courseId requis" }, { status: 400 });
      }
      const updated = await setCourseFeaturedRecord(
        String(data.courseId),
        !!data.isFeatured,
      );
      return NextResponse.json({
        success: true,
        id: updated.id,
        isFeatured: updated.isFeatured,
      });
    }

    case "submit-course-by-instructor": {
      // Identité du formateur issue de la SESSION (un admin peut cibler).
      const instructorId = auth.isAdmin
        ? uuidOrNull(data.instructorId)
        : requireActorUser(auth).id;
      if (!instructorId) {
        throw new WriteError(
          401,
          "Session formateur introuvable ou expirée : reconnectez-vous puis republiez la formation.",
        );
      }

      const centerId = uuidOrNull(data.centerId);
      if (centerId) await assertCenterAccess(auth, centerId);

      const id = await createInstructorCourseRecord({
        instructorId,
        centerId,
        data,
      });
      return NextResponse.json({ success: true, id });
    }

    case "suspend-course": {
      await assertCourseAccess(auth, data.id);
      const id = await suspendCourseRecord(String(data.id));
      return NextResponse.json({ success: true, id });
    }

    case "delete-course": {
      await assertCourseAccess(auth, data.id);
      if(!auth.isAdmin || await prisma.courseEnrollment.count({where:{courseId:String(data.id)}})|| await prisma.entitlement.count({where:{resourceType:"course",resourceId:String(data.id)}})||await prisma.marketplaceOrderItem.count({where:{resourceId:String(data.id)}})){await suspendCourseRecord(String(data.id));return NextResponse.json({success:true,archived:true})}
      const deleted = await archiveAndDeleteCourse(String(data.id));
      if (!deleted) {
        return NextResponse.json(
          { error: "Formation introuvable." },
          { status: 404 },
        );
      }
      return NextResponse.json({ success: true, archived: true });
    }
  }

  return null;
}
