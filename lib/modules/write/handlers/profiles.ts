import { professionalVerification } from "@/lib/data/professionalKyc";
// ============================================================
// FORTIA HUB — HANDLERS D'ÉCRITURE (Phase 5)
// Généré depuis l'ancien switch ; l'autorisation et la validation
// restent centralisées dans /api/platform/write.
// ============================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

import { canManageFreelance } from "@/lib/data/freelanceWorkspace";
import { resolveTargetUserId, WriteError } from "@/lib/server/writeAuthorization";

import type { WriteHandlerContext } from "../types";

export async function handleProfilesAction(
  action: string,
  context: WriteHandlerContext
): Promise<Response | null> {
  const { auth, data } = context;
  switch (action) {
    case "update-freelance-profile": {
      const ownerUserId = resolveTargetUserId(auth, data.userId);
      const profile = await prisma.$transaction(async (tx) => {
        const owner = await tx.user.findUnique({
          where: { id: ownerUserId },
          select: { id: true, name: true, avatar: true, isActive: true, accountType: true, badge: true, kycStatus: true, accountStatus:true, kycSubmissions:{select:{applicantType:true,status:true,companyName:true},orderBy:{submittedAt:"desc"}} },
        });
        const existing = owner && await tx.freelanceProfile.findFirst({
          where: { userId: owner.id },
          select: { id: true, isDemo: true },
        });
        if (!owner || existing?.isDemo || !canManageFreelance({...owner,kycStatus:professionalVerification(owner,owner.kycSubmissions).status}, !!existing)) {
          throw new WriteError(403, "Un compte freelance actif avec une identité approuvée est requis.");
        }
        if (!existing && (!data.title?.trim() || !data.bio?.trim())) {
          throw new WriteError(400, "Renseignez un titre et une présentation pour créer votre fiche.");
        }
        const serviceRows = data.services as {
          id?: string; title: string; category?: string; description?: string; startingPrice?: number; deliveryDays?: number;
        }[] | undefined;
        if (serviceRows) {
          const submittedIds = serviceRows.flatMap(service => service.id ? [service.id] : []);
          if (new Set(submittedIds).size !== submittedIds.length) throw new WriteError(400, "Une prestation figure plusieurs fois.");
          if (submittedIds.length > 0 && (!existing || await tx.freelanceService.count({
            where: { freelanceId: existing.id, id: { in: submittedIds } },
          }) !== submittedIds.length)) throw new WriteError(403, "Une prestation ne vous appartient pas.");
        }

        const fields = {
          title: data.title, bio: data.bio, category: data.category, hourlyRate: data.hourlyRate,
          skills: data.skills, location: data.location,
        };
        const saved = existing
          ? await tx.freelanceProfile.update({
              where: { id: existing.id },
              data: { ...fields, ...(owner.avatar ? { avatar: owner.avatar } : {}) },
              select: { id: true },
            })
          : await tx.freelanceProfile.create({
              data: { ...fields, userId: owner.id, name: owner.name, avatar: owner.avatar, isVisible: true, kycVerified: true, canSellServices: true },
              select: { id: true },
            });

        if (serviceRows) {
          await tx.freelanceService.deleteMany({
            where: { freelanceId: saved.id, id: { notIn: serviceRows.flatMap(service => service.id ? [service.id] : []) } },
          });
          for (const { id, ...service } of serviceRows) {
            if (id) {
              const result = await tx.freelanceService.updateMany({ where: { id, freelanceId: saved.id }, data: service });
              if (result.count !== 1) throw new WriteError(409, "Une prestation a changé. Rechargez la page avant de réessayer.");
            } else {
              await tx.freelanceService.create({ data: { ...service, freelanceId: saved.id } });
            }
          }
        }
        return saved;
      }, { timeout: 20_000 });

      return NextResponse.json({ success: true, id: profile.id });
    }

    case "update-enterprise-profile": {
        // Identité imposée par la session (un admin peut cibler un utilisateur).
        const ownerUserId = resolveTargetUserId(auth, data.userId);
        // La vérification KYC ne peut JAMAIS être auto-attribuée par ce formulaire.
        const owner = await prisma.user.findUnique({
          where: { id: ownerUserId },
          select: { kycStatus: true, accountType:true, accountStatus:true, isActive:true, kycSubmissions:{select:{applicantType:true,status:true,companyName:true},orderBy:{submittedAt:"desc"}} },
        });
        const verification=owner?professionalVerification(owner,owner.kycSubmissions):null;
        const kycApproved=verification?.status==="approuve"&&verification.kind==="enterprise";
        if(!kycApproved)throw new WriteError(403,"Une vérification d’entreprise approuvée est requise.");
        const companyName=owner?.kycSubmissions.find(d=>d.status==="Approuve"&&d.applicantType==="enterprise")?.companyName?.trim();
        if(!companyName)throw new WriteError(409,"Raison sociale du dossier à vérifier.");
        if(data.companyName&&String(data.companyName).trim()!==companyName)throw new WriteError(403,"La raison sociale doit correspondre à votre dossier approuvé.");
        // La table enterprise_profiles n'a PAS de contrainte unique sur user_id :
        // on utilise findFirst + update/create (l'upsert Prisma échouerait en base).
        const existingEnterpriseProfile = await prisma.enterpriseProfile.findFirst({
          where: { userId: ownerUserId },
        });
        const profile = existingEnterpriseProfile
          ? await prisma.enterpriseProfile.update({
              where: { id: existingEnterpriseProfile.id },
              data: {
                companyName,
                tagline: data.tagline ?? undefined,
                description: data.description ?? undefined,
                logo: data.logo ?? undefined,
                sector: data.sector ?? undefined,
                country: data.country ?? undefined,
                contactEmail: data.contactEmail ?? undefined,
                contactPhone: data.contactPhone ?? undefined,
                website: data.website ?? undefined,
                isVisible: data.isVisible ?? undefined,
                verifiedDocuments: kycApproved,
                canSellServices: kycApproved,
              } as any,
            })
          : await prisma.enterpriseProfile.create({
              data: {
                userId: ownerUserId,
                companyName,
                tagline: data.tagline || "",
                description: data.description || "",
                logo: data.logo || "",
                sector: data.sector || "",
                country: data.country || "",
                verifiedDocuments: kycApproved,
                canSellServices: kycApproved,
                contactEmail: data.contactEmail || "",
                contactPhone: data.contactPhone || "",
                website: data.website || "",
                isVisible: true,
              },
            });

        // Services de l'entreprise (remplacement complet si fournis)
        if (Array.isArray(data.services)) {
          await prisma.enterpriseService.deleteMany({ where: { enterpriseId: profile.id } });
          for (const [si, serv] of data.services.entries()) {
            await prisma.enterpriseService.create({
              data: {
                enterpriseId: profile.id,
                title: serv.title || "Service " + (si + 1),
                description: serv.description || "",
                startingPrice: serv.startingPrice || 0,
                displayOrder: si,
              } as any,
            });
          }
        }

        return NextResponse.json({ success: true, id: profile.id });
      }

    case "update-profile": {
        // Un membre ne peut modifier QUE son profil ; un admin peut cibler un id.
        const targetUserId = resolveTargetUserId(auth, data.id);
        const updatedUser = await prisma.user.update({
          where: { id: targetUserId },
          data: {
            avatar: data.avatar ?? undefined,
            name: data.name ?? undefined,
            phone: data.phone ?? undefined,
          } as any,
        });
        return NextResponse.json({ success: true, id: updatedUser.id });
      }
  }
  return null;
}
