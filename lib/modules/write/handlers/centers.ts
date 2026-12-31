// ============================================================
// FORTIA HUB — HANDLERS D'ÉCRITURE (Phase 5)
// Généré depuis l'ancien switch ; l'autorisation et la validation
// restent centralisées dans /api/platform/write.
// ============================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { professionalVerification } from "@/lib/data/professionalKyc";
import { randomUUID } from "node:crypto";

import { WriteError, assertCenterAccess, requireActorUser } from "@/lib/server/writeAuthorization";

import { uuidOrNull } from "@/lib/validation/common";
import type { WriteHandlerContext } from "../types";

export async function handleCentersAction(
  action: string,
  context: WriteHandlerContext
): Promise<Response | null> {
  const { auth, data } = context;
  switch (action) {
    case "create-training-center": {
      // Only the authenticated owner may open their own space. Never create
      // or verify a trainer on behalf of an administrator or an e-mail address.
      const actor=requireActorUser(auth);
      if(actor.kycStatus!=="approuve")throw new WriteError(403,"Vérification professionnelle requise.");
      if(data.ownerId&&data.ownerId!==actor.id)throw new WriteError(403,"Ce compte ne vous appartient pas.");
      const centerName=String(data.centerName||"").trim().slice(0,120);
      if(centerName.length<2)throw new WriteError(400,"Indiquez le nom du centre.");
      const result=await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM users WHERE id::text=${actor.id} FOR UPDATE`;
        const account=await tx.user.findUnique({where:{id:actor.id},select:{accountType:true,kycStatus:true,isActive:true,accountStatus:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}});
        if(!account||professionalVerification(account,account.kycSubmissions).status!=="approuve")throw new WriteError(403,"Vérification professionnelle requise.");
        const owned=await tx.trainingCenter.findMany({where:{ownerId:actor.id},orderBy:[{createdAt:"desc"},{id:"asc"}]});
        const active=owned.find(c=>c.status==="active");
        if(active)return {center:active,alreadyExists:true};
        // A historical moderation status must never be bypassed by opening a second space.
        if(owned.some(c=>c.status!=="pending"))throw new WriteError(403,"Ce centre est suspendu. Contactez l’assistance.");
        if(owned.length>1)throw new WriteError(409,"Plusieurs anciens centres existent. Contactez l’assistance.");
        if(owned[0]){
          // The verified owner explicitly resumes their own pending center.
          // Preserve its paid-fee flag, amount, courses, quota and history.
          const updated=await tx.trainingCenter.updateMany({where:{id:owned[0].id,ownerId:actor.id,status:"pending"},data:{status:"active",isVerified:true}});
          if(updated.count!==1)throw new WriteError(409,"Le centre a changé. Rechargez la page.");
          return {center:await tx.trainingCenter.findUniqueOrThrow({where:{id:owned[0].id}}),alreadyExists:true};
        }
        const slug=(centerName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"centre")+"-"+randomUUID().slice(0,12);
        const gb=Number(((await tx.platformConfig.findUnique({where:{key:"academy:settings"}}))?.value as {gb?:number})?.gb||4);
        const center=await tx.trainingCenter.create({data:{ownerId:actor.id,centerName,slug,description:String(data.description||"").trim().slice(0,5000),status:"active",isVerified:true,feePaid:false,feeAmountUsd:0,storageQuotaGb:Number.isSafeInteger(gb)&&gb>0?gb:4,storageUsedBytes:0}});
        return {center,alreadyExists:false};
      });
      return NextResponse.json({success:true,id:result.center.id,alreadyExists:result.alreadyExists,centerName:result.center.centerName,status:result.center.status,center:{id:result.center.id,ownerId:result.center.ownerId,centerName:result.center.centerName,slug:result.center.slug,description:result.center.description,logo:result.center.logo,banner:result.center.banner,status:result.center.status,isVerified:result.center.isVerified,feePaid:result.center.feePaid,feeAmountUsd:Number(result.center.feeAmountUsd),storageQuotaGb:result.center.storageQuotaGb,storageUsedBytes:Number(result.center.storageUsedBytes),createdAt:result.center.createdAt.toISOString()}});
    }

    case "admin-add-instructor":
      return NextResponse.json({success:false,error:"Cette procédure a été remplacée par la vérification professionnelle unique. Le membre vérifié ouvre lui-même son centre.",code:"PROCEDURE_RETIRED"},{status:410});

    case "ban-training-center": {
      const id=uuidOrNull(data.centerId);
      if(!id)throw new WriteError(400,"Centre invalide.");
      const current=await prisma.trainingCenter.findUnique({where:{id},select:{status:true,ownerId:true}});
      if(!current)throw new WriteError(404,"Centre introuvable.");
      if(data.expectedStatus!==undefined&&data.expectedStatus!==current.status)throw new WriteError(409,"Le statut du centre a changé.");
      const restoring=["banned","suspended"].includes(current.status);
      if(restoring){
        const owner=current.ownerId?await prisma.user.findUnique({where:{id:current.ownerId},select:{accountType:true,kycStatus:true,isActive:true,accountStatus:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}}):null;
        if(!owner||professionalVerification(owner,owner.kycSubmissions).status!=="approuve")throw new WriteError(403,"Impossible de lever la suspension sans identité professionnelle approuvée et rattachée.");
      }
      const nextStatus=restoring?"active":"banned";
      if(data.status!==undefined&&data.status!==nextStatus)throw new WriteError(409,"Transition de modération invalide.");
      const claimed=await prisma.trainingCenter.updateMany({where:{id,status:current.status},data:{status:nextStatus}});
      if(claimed.count!==1)throw new WriteError(409,"Le statut du centre a changé.");
      return NextResponse.json({success:true,status:nextStatus});
    }

    case "delete-training-center": {
        if (!uuidOrNull(data.centerId))
          return NextResponse.json({ error: "centerId (UUID) requis" }, { status: 400 });
        const center = await prisma.trainingCenter.findUnique({
          where: { id: data.centerId },
          include: { courses: true, commissions: true, storagePurchases: true },
        });
        if (!center) {
          return NextResponse.json({ error: "Centre introuvable." }, { status: 404 });
        }

        await prisma.$transaction(async (tx) => {
          const payload = JSON.parse(JSON.stringify(center)) as never;
          await tx.dataArchive.upsert({
            where: {
              tableName_recordId_reason: {
                tableName: "training_centers",
                recordId: center.id,
                reason: "center_deleted",
              },
            },
            create: {
              tableName: "training_centers",
              recordId: center.id,
              reason: "center_deleted",
              payload,
            },
            update: { payload, archivedAt: new Date() },
          });

          // Les formations restent en base mais sont détachées du centre supprimé.
          await tx.course.updateMany({
            where: { centerId: center.id },
            data: { centerId: null },
          });
          await tx.trainingCenter.delete({ where: { id: center.id } });
        });

        return NextResponse.json({ success: true, archived: true });
      }

    case "update-training-center-config": {
        // Propriétaire du centre ou administrateur (vérifié en base).
        await assertCenterAccess(auth, data.centerId);
        if(data.status!==undefined||data.feeAmountUsd!==undefined)throw new WriteError(403,"Utilisez les transitions dédiées ; les frais historiques ne sont pas modifiables ici.");
        const updated = await prisma.trainingCenter.update({
          where: { id: data.centerId },
          data: {
            // Champs sensibles (quota, frais, statut) réservés à l'administration.
            storageQuotaGb: auth.isAdmin ? (data.storageQuotaGb ?? undefined) : undefined,
            // Activation and suspension use their own guarded transitions. Fee history is immutable.
            // Identité du centre (logo/photo de profil, bannière, présentation)
            centerName: typeof data.centerName === "string" && data.centerName.trim() ? data.centerName.trim() : undefined,
            description: typeof data.description === "string" ? data.description : undefined,
            logo: typeof data.logo === "string" ? data.logo : undefined,
            banner: typeof data.banner === "string" ? data.banner : undefined,
          } as any,
        });
        return NextResponse.json({ success: true, id: updated.id });
      }
  }
  return null;
}
