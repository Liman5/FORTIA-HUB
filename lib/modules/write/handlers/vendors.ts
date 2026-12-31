import { professionalVerification } from "@/lib/data/professionalKyc";
// ============================================================
// FORTIA HUB — HANDLERS D'ÉCRITURE (Phase 5)
// Généré depuis l'ancien switch ; l'autorisation et la validation
// restent centralisées dans /api/platform/write.
// ============================================================

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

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
        const stores=await tx.store.findMany({where:{OR:[{vendorId:owner.id},{vendorId:null,ownerEmail:{equals:owner.email,mode:"insensitive"}}]}});
        const existing=stores.length===1&&stores[0].vendorId===owner.id&&stores[0].status==="pending"?stores[0]:null;
        if(stores.length&&!existing)throw new WriteError(409,"Une boutique est déjà associée à votre compte ou suspendue. Consultez votre espace professionnel.");
        // A verified owner explicitly activates their own old pending application with current shop details.
        // Never bind an old email-only application or alter another account or suspended shop.
        const pending=await tx.vendorApplication.findFirst({where:{userId:owner.id,status:"En_attente"},orderBy:[{submittedAt:"desc"},{id:"desc"}]});
        const values={userId:owner.id,applicantName:owner.name,email:owner.email,phone:owner.phone,storeName,storeCategory,storeDescription,experienceBio:String(data.experienceBio||"").slice(0,2000),status:"Approuve" as const};
        if(pending){const claimed=await tx.vendorApplication.updateMany({where:{id:pending.id,userId:owner.id,status:"En_attente"},data:values});if(claimed.count!==1)throw new WriteError(409,"Votre candidature a changé. Rechargez la page.");}
        const app=pending||await tx.vendorApplication.create({data:values});
        const slug=(storeName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"boutique")+"-"+app.id.slice(0,12);
        if(existing){
          const changed=await tx.store.updateMany({where:{id:existing.id,vendorId:owner.id,status:"pending"},data:{status:"active",isVerified:true,name:storeName,description:storeDescription,categories:[storeCategory]}});
          if(changed.count!==1)throw new WriteError(409,"La boutique a changé. Rechargez la page.");
          return {id:app.id,storeId:existing.id};
        }
        const store=await tx.store.create({data:{vendorId:owner.id,ownerName:owner.name,ownerEmail:owner.email,ownerPhone:owner.phone,name:storeName,slug,description:storeDescription,categories:[storeCategory],status:"active",isVerified:true,salesCount:0,totalRevenueUsd:0,rating:5}});
        return {id:app.id,storeId:store.id};
      });
      return NextResponse.json({success:true,...result});
    }

    case "approve-vendor-app":
    case "reject-vendor-app":
      // Retained as an explicitly authorized legacy action, with no write.
      return NextResponse.json({success:false,code:"PROCEDURE_RETIRED",error:"Les anciennes candidatures sont consultables en historique. La vérification professionnelle est l’unique décision ; le membre vérifié ouvre sa boutique."},{status:410});

    case "update-store": {
        // Boutique résolue et propriété vérifiée (propriétaire ou admin).
        const targetStore = await requireStoreAccess(auth, data.storeId);

        if(data.status!==undefined){
          if(!auth.isAdmin)throw new WriteError(403,"Modération réservée à l’administration.");
          const requested=data.status;
          if(requested!=="active"&&requested!=="suspended")throw new WriteError(400,"Transition de modération invalide.");
          const current=await prisma.store.findUnique({where:{id:targetStore.id},select:{status:true,vendorId:true}});
          if(!current)throw new WriteError(404,"Boutique introuvable.");
          if(current.status==="pending")throw new WriteError(409,"L’ouverture d’une boutique pending relève de son propriétaire vérifié.");
          if(requested==="active"){
            if(current.status!=="suspended")throw new WriteError(409,"Seule une boutique suspendue peut être rétablie.");
            const account=current.vendorId?await prisma.user.findUnique({where:{id:current.vendorId},select:{accountType:true,kycStatus:true,isActive:true,accountStatus:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}}):null;
            if(!account||professionalVerification(account,account.kycSubmissions).status!=="approuve")throw new WriteError(403,"Identité professionnelle rattachée et vérifiée requise pour rétablir la boutique.");
          }
          if(requested==="suspended"&&current.status!=="active")throw new WriteError(409,"Seule une boutique active peut être suspendue.");
          const changed=await prisma.store.updateMany({where:{id:targetStore.id,status:current.status},data:{status:requested}});
          if(changed.count!==1)throw new WriteError(409,"Le statut a changé.");
          return NextResponse.json({success:true,id:targetStore.id,status:requested});
        }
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
