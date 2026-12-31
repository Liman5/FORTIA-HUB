import "server-only";
import type {Prisma} from "@prisma/client";
import {professionalVerification} from "@/lib/data/professionalKyc";
import {internalSandboxAllowed,internalSandboxRuntimeAllowed} from "./internalSandbox";
import {PaymentError,type ResolvedOrderItem} from "./types";
type Db=Prisma.TransactionClient;
function refuse(msg:string):never{throw new PaymentError(403,"PILOT_ACCESS",msg);}
export async function assertPilotProfessional(db:Db,id:string,buyerId:string){
 if(id===buyerId||!internalSandboxAllowed(id))refuse("Ce professionnel ne participe pas au pilote ou vous achetez votre propre contenu.");
 const user=await db.user.findUnique({where:{id},select:{isActive:true,accountStatus:true,accountType:true,kycStatus:true,kycSubmissions:{select:{status:true,applicantType:true}}}});
 if(!user||professionalVerification(user,user.kycSubmissions).status!=="approuve")refuse("Le professionnel n’est pas vérifié.");
}
export async function assertPilotItems(db:Db,buyerId:string,items:readonly Pick<ResolvedOrderItem,"type"|"resourceId"|"metadata">[],lock=false){
 if(!await internalSandboxRuntimeAllowed(buyerId,db,lock))refuse("Paiement de test réservé aux comptes internes autorisés.");
 const buyer=await db.user.findUnique({where:{id:buyerId},select:{isActive:true,accountStatus:true}});
 if(!buyer?.isActive||buyer.accountStatus!=="active")refuse("Compte indisponible.");
 for(const item of items){
  if(item.type==="course"){
   const c=await db.course.findUnique({where:{id:item.resourceId},select:{instructorId:true,centerId:true,isPublished:true,moderationStatus:true,fundsFrozen:true,center:{select:{ownerId:true,status:true}}}});
   if(!c?.isPublished||c.moderationStatus!=="ok"||c.fundsFrozen||String(item.metadata.instructorId||"")!==(c.instructorId||"")||String(item.metadata.centerId||"")!==(c.centerId||""))refuse("Formation indisponible.");
   if(c.instructorId){
    if(!c.center||c.center.ownerId!==c.instructorId||c.center.status!=="active")refuse("Centre de formation inactif.");
    await assertPilotProfessional(db,c.instructorId,buyerId);
   }else if(c.centerId)refuse("Formateur non rapproché.");
  }else if(item.type==="product"){
   const p=await db.product.findUnique({where:{id:item.resourceId},select:{vendorId:true,storeId:true,isPublished:true,moderationStatus:true,fundsFrozen:true,store:{select:{vendorId:true,status:true,isOpen:true}}}});
   if(!p?.isPublished||p.moderationStatus!=="ok"||p.fundsFrozen||String(item.metadata.vendorId||"")!==(p.vendorId||"")||String(item.metadata.storeId||"")!==(p.storeId||""))refuse("Produit indisponible.");
   if(p.storeId||p.vendorId){
    if(!p.vendorId||!p.store||p.store.vendorId!==p.vendorId||p.store.status!=="active"||!p.store.isOpen)refuse("Boutique non rapprochée ou suspendue.");
    await assertPilotProfessional(db,p.vendorId,buyerId);
   }
  }else refuse("Seuls les produits numériques et les formations sont disponibles dans le pilote.");
 }
}
