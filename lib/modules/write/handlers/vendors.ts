import { professionalVerification } from "@/lib/data/professionalKyc";
// ============================================================
// FORTIA HUB — HANDLERS D'ÉCRITURE (Phase 5)
// Généré depuis l'ancien switch ; l'autorisation et la validation
// restent centralisées dans /api/platform/write.
// ============================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyUser } from "@/lib/services/notifyUser";

import { WriteError, requireActorUser, requireStoreAccess } from "@/lib/server/writeAuthorization";

import type { WriteHandlerContext } from "../types";

export async function handleVendorsAction(
  action: string,
  context: WriteHandlerContext
): Promise<Response | null> {
  const { auth, data } = context;
  switch (action) {
    case "submit-vendor-app": {
      const actor=requireActorUser(auth);
      if(actor.kycStatus!=="approuve")throw new WriteError(403,"Vérifiez votre identité professionnelle avant d’ouvrir une boutique.");
      const storeName=String(data.storeName||"").trim().slice(0,150);
      const storeCategory=String(data.storeCategory||"").trim().slice(0,150);
      const storeDescription=String(data.storeDescription||"").trim().slice(0,5000);
      if(storeName.length<2||!storeCategory)throw new WriteError(400,"Nom et catégorie de boutique requis.");
      const result=await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM users WHERE id::text=${actor.id} FOR UPDATE`;
        const owner=await tx.user.findUnique({where:{id:actor.id},select:{id:true,email:true,name:true,phone:true,accountStatus:true,isActive:true,accountType:true,kycStatus:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}});
        if(!owner||professionalVerification(owner,owner.kycSubmissions).status!=="approuve")throw new WriteError(403,"Vérification professionnelle requise.");
        const existing=await tx.store.findFirst({where:{OR:[{vendorId:owner.id},{vendorId:null,ownerEmail:{equals:owner.email,mode:"insensitive"}}]}});
        if(existing)throw new WriteError(409,"Une boutique est déjà associée à votre compte. Consultez votre espace professionnel.");
        // A verified owner explicitly activates their own old pending application with current shop details.
        // Never bind an old email-only application or alter another account or suspended shop.
        const pending=await tx.vendorApplication.findFirst({where:{userId:owner.id,status:"En_attente"},orderBy:[{submittedAt:"desc"},{id:"desc"}]});
        const values={userId:owner.id,applicantName:owner.name,email:owner.email,phone:owner.phone,storeName,storeCategory,storeDescription,experienceBio:String(data.experienceBio||"").slice(0,2000),status:"Approuve" as const};
        if(pending){const claimed=await tx.vendorApplication.updateMany({where:{id:pending.id,userId:owner.id,status:"En_attente"},data:values});if(claimed.count!==1)throw new WriteError(409,"Votre candidature a changé. Rechargez la page.");}
        const app=pending||await tx.vendorApplication.create({data:values});
        const slug=(storeName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"boutique")+"-"+app.id.slice(0,12);
        const store=await tx.store.create({data:{vendorId:owner.id,ownerName:owner.name,ownerEmail:owner.email,ownerPhone:owner.phone,name:storeName,slug,description:storeDescription,categories:[storeCategory],status:"active",isVerified:true,salesCount:0,totalRevenueUsd:0,rating:5}});
        return {id:app.id,storeId:store.id};
      });
      return NextResponse.json({success:true,...result});
    }

    case "approve-vendor-app": {
      // Legacy application review: never activate without a bound verified account.
      const application=await prisma.vendorApplication.findUnique({where:{id:data.id}});
      if(!application)throw new WriteError(404,"Candidature introuvable.");
      if(!application.userId)throw new WriteError(409,"Candidature historique non rattachée à un compte.");
      const userId=application.userId;
      const store=await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM users WHERE id::text=${userId} FOR UPDATE`;
        const owner=await tx.user.findUnique({where:{id:userId},select:{id:true,name:true,email:true,phone:true,accountType:true,isActive:true,accountStatus:true,kycStatus:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}});
        if(!owner||professionalVerification(owner,owner.kycSubmissions).status!=="approuve")throw new WriteError(403,"Identité professionnelle approuvée requise.");
        if(await tx.store.findFirst({where:{OR:[{vendorId:userId},{vendorId:null,ownerEmail:{equals:owner.email,mode:"insensitive"}}]}}))throw new WriteError(409,"Une boutique existe déjà.");
        const changed=await tx.vendorApplication.updateMany({where:{id:application.id,userId,status:"En_attente"},data:{status:"Approuve"}});
        if(changed.count!==1)throw new WriteError(409,"Candidature déjà traitée.");
        const slug=(application.storeName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"boutique")+"-"+application.id.slice(0,12);
        return tx.store.create({data:{vendorId:userId,ownerName:owner.name,ownerEmail:owner.email,ownerPhone:owner.phone,name:application.storeName,slug,description:application.storeDescription,categories:[application.storeCategory],status:"active",isVerified:true,salesCount:0,totalRevenueUsd:0,rating:5}});
      });
      await notifyUser(userId,{title:"Boutique approuvée",message:"Votre boutique "+store.name+" est ouverte.",type:"success",linkTab:"vendor"});
      return NextResponse.json({success:true,storeId:store.id,notified:true});
    }

    case "reject-vendor-app": {
        const app = await prisma.vendorApplication.findUnique({
          where: { id: data.id },
        });
        if (!app) {
          return NextResponse.json({ error: "Candidature introuvable" }, { status: 404 });
        }
        if (app.status !== "En_attente") {
          return NextResponse.json(
            { error: "Cette candidature a déjà été traitée." },
            { status: 409 }
          );
        }

        const claimedRejection = await prisma.vendorApplication.updateMany({
          where: { id: app.id, status: "En_attente" },
          data: { status: "Rejete" } as any,
        });
        if (claimedRejection.count === 0) {
          return NextResponse.json(
            { error: "Cette candidature a déjà été traitée." },
            { status: 409 }
          );
        }

        const sellerUser = app.userId
          ? await prisma.user.findUnique({ where: { id: app.userId } })
          : await prisma.user.findFirst({ where: { email: app.email } });

        if (sellerUser) {
          await notifyUser(sellerUser.id, {
            title: "Boutique non approuvee",
            message: "Bonjour " + app.applicantName + ", votre demande de boutique " + app.storeName + " n'a pas ete approuvee.",
            type: "warning",
            linkTab: "vendor",
          });
        }

        return NextResponse.json({ success: true, notified: !!sellerUser });
      }

    case "update-store": {
        // Boutique résolue et propriété vérifiée (propriétaire ou admin).
        const targetStore = await requireStoreAccess(auth, data.storeId);

        const storeData: any = {};
        if (typeof data.name === "string" && data.name) storeData.name = data.name;
        if (typeof data.description === "string") storeData.description = data.description;
        if (typeof data.logo === "string") storeData.logo = data.logo;
        if (typeof data.banner === "string") storeData.banner = data.banner;
        if (Array.isArray(data.categories)) storeData.categories = data.categories;
        // Ouverture / mise en pause des ventes de la boutique.
        if (data.isOpen===true&&!auth.isAdmin&&requireActorUser(auth).kycStatus!=="approuve")throw new WriteError(403,"Vérification professionnelle requise.");
        if (typeof data.isOpen === "boolean") storeData.isOpen = data.isOpen;

        const updated = await prisma.store.update({
          where: { id: targetStore.id },
          data: storeData,
        });
        return NextResponse.json({ success: true, id: updated.id });
      }
  }
  return null;
}
