import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/services/authSession";
import { effectiveEntitlement, isSandboxEntitlement } from "@/lib/modules/payments/entitlements";
import { r2KeyFromValue } from "@/lib/data/storageKeyPolicy";
import { canReadPrivateKey,parseStorageKey } from "@/lib/server/storageAccess";
import { getSignedDownloadUrl, existsInR2, isPrivateBucketConfigured } from "@/lib/services/r2Storage";
import { unauthorizedError, forbiddenError, notFoundError, withApiRoute } from "@/lib/server/errors";
export const dynamic="force-dynamic";
export const POST=withApiRoute(async(request:NextRequest)=>{
 const user=await getCurrentUser(request);if(!user)throw unauthorizedError();
 const body=await request.json().catch(()=>null);
 const productId=String(body?.productId||""),fileId=String(body?.fileId||"");
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(productId)||!/^[A-Za-z0-9_-]{1,128}$/.test(fileId))throw notFoundError();
 const file=await prisma.productFile.findFirst({where:{id:fileId,productId,product:{moderationStatus:"ok"}},select:{fileUrl:true,fileName:true,mimeType:true,product:{select:{id:true,title:true,image:true}}}});
 if(!file)throw notFoundError();
 const grant=await prisma.entitlement.findUnique({where:{userId_resourceType_resourceId:{userId:user.id,resourceType:"product",resourceId:productId}}});
 if(!grant||!await effectiveEntitlement(grant)||await isSandboxEntitlement(grant))throw forbiddenError("Ce fichier nécessite un droit réel ou gratuit valide pour être conservé hors connexion.");
 const key=r2KeyFromValue(file.fileUrl),parsed=key?parseStorageKey(key):null;
 // Product offline is only for an exact owned private product file, never an arbitrary storage key.
 if(!key||parsed?.folder!=="product-files"||!isPrivateBucketConfigured())throw notFoundError("Fichier indisponible.");
 // UUID namespaces identify the product itself. Even a buyer of both products
 // must not receive another item's object under an unrelated ProductFile row.
 const canonicalNamespace=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(parsed.entityId);
 if(canonicalNamespace&&parsed.entityId!==productId)throw forbiddenError();
 // For historical temporary namespaces, canReadPrivateKey resolves the unique
 // exact linked product and rejects an ambiguous shared key.
 if(!await canReadPrivateKey({...user,userId:user.id,isAdmin:false},parsed))throw forbiddenError();
 if(!await existsInR2(key))throw notFoundError("Fichier indisponible.");
 const mime=file.mimeType.toLowerCase(),kind=mime.startsWith("audio/")?"audio":mime.startsWith("video/")?"video":mime==="application/pdf"||/\.pdf$/i.test(file.fileName)?"pdf":"";
 if(!kind)throw forbiddenError("Ce format n'est pas lisible dans la bibliothèque hors connexion.");
 const url=await getSignedDownloadUrl(key,300,kind==="pdf"?{contentType:"application/pdf",disposition:"inline"}:undefined);
 return NextResponse.json({success:true,owner:user.id,productId,fileId,url,title:file.product.title,fileName:file.fileName,cover:file.product.image,kind},{headers:{"Cache-Control":"private,no-store"}});
});
