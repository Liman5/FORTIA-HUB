import { professionalVerification } from "@/lib/data/professionalKyc";
// ============================================================
// FORTIA HUB — HANDLERS D'ÉCRITURE (Phase 5)
// Généré depuis l'ancien switch ; l'autorisation et la validation
// restent centralisées dans /api/platform/write.
// ============================================================

import { payoutGuard } from "@/lib/modules/professional/payout";
import { livePaymentsEnabled } from "@/lib/modules/payments/providerMode";
import { professionalOwnsStore } from "@/lib/data/professional";
import { configuredPayoutMethod, isMobileMoneyProvider, normalizeMobileMoneyNumber, walletDestination } from "@/lib/data/walletPayout";
import { createHash } from "node:crypto";
import { money } from "@/lib/modules/professional/ledger";
import { resolveMoneyConfig } from "@/lib/data/currency";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

import { WriteError, requireStoreAccess } from "@/lib/server/writeAuthorization";
import { isSaleScope, saveCommissionRule, type SaleScope } from "@/lib/server/commissions";

import type { WriteHandlerContext } from "../types";
import { lockWithdrawalAccount, withdrawalBinding, prepareWithdrawalOtp, deliverWithdrawalOtp, consumeWithdrawalOtp } from "@/lib/server/withdrawalChallenge";

export async function handleFinanceAction(
  action: string,
  context: WriteHandlerContext
): Promise<Response | null> {
  const { auth, data } = context;
  switch (action) {
    case "save-commission-rule": {
        // Action réservée aux administrateurs finances (politique d'accès).
        if (!auth.admin) {
          return NextResponse.json(
            {
              success: false,
              error: "Session administrateur requise pour modifier un taux de commission.",
            },
            { status: 401 }
          );
        }

        const scope: SaleScope = isSaleScope(data.scope) ? data.scope : "general";
        const mode = data.mode === "fixed" ? "fixed" : "percent";
        const value = Math.max(0, Number(data.value) || 0);
        const isActive = data.isActive !== false;

        if (mode === "percent" && value > 100) {
          return NextResponse.json(
            { success: false, error: "Un pourcentage ne peut pas dépasser 100 %." },
            { status: 400 }
          );
        }

        const rule = await saveCommissionRule({ scope, mode, value, isActive });
        return NextResponse.json({ success: true, rule });
      }

    case "configure-wallet-destination": {
        const user=auth.user;
        if(!user||user.kycStatus!=="approuve")throw new WriteError(403,"Connectez-vous avec votre compte professionnel.");
        const store=await requireStoreAccess(auth,data.storeId);
        if(!professionalOwnsStore(store,user))throw new WriteError(403,"Seul le propriétaire peut configurer son Mobile Money.");
        const number=normalizeMobileMoneyNumber(data.accountNumber);
        const provider=data.provider;
        if(!number||!isMobileMoneyProvider(provider))throw new WriteError(400,"Saisissez un numéro Mobile Money au format international.");
        const accountName=String(data.accountName).trim();
        await prisma.$transaction(async tx=>{
          await tx.$queryRaw`SELECT id FROM stores WHERE CAST(id AS text) = ${store.id} FOR UPDATE`;
          const current=await tx.store.findUnique({where:{id:store.id},select:{status:true,vendorId:true,ownerEmail:true}});
          if(!current||current.status!=="active"||!professionalOwnsStore(current,user))throw new WriteError(403,"Boutique active requise.");
          const values={method:configuredPayoutMethod,providerName:provider,accountNumber:number,accountName};
          await tx.storePayoutInfo.upsert({where:{storeId:store.id},create:{storeId:store.id,...values},update:values});
        });
        return NextResponse.json({success:true});
      }
    case "submit-payout": {
        if(!livePaymentsEnabled())throw new WriteError(409,"Retraits réels désactivés. Utilisez le laboratoire de test.");
        // Le vendeur ne peut demander un retrait que sur SA boutique.
        const store = await requireStoreAccess(auth, data.storeId);
        const amountUsd=Number(data.amountUsd);
        if(!Number.isSafeInteger(money(amountUsd))||money(amountUsd)/100!==amountUsd||amountUsd<20)throw new WriteError(400,"Minimum de retrait de 20 USD, au centime près.");
        if(!auth.user||auth.user.kycStatus!=="approuve"||!professionalOwnsStore(store,auth.user))throw new WriteError(403,"Vérification du compte requise.");
        const user=auth.user;
        const issuing=data.phase==="request-code";
        const outcome=await prisma.$transaction(async tx=>{
          await lockWithdrawalAccount(tx,user.id);
          const account=await tx.user.findUnique({where:{id:user.id},select:{email:true,kycStatus:true,isActive:true,accountStatus:true,accountType:true,name:true,kycSubmissions:{select:{status:true,applicantType:true},orderBy:{submittedAt:"desc"}}}});
          if(!account||!account.email||professionalVerification(account,account.kycSubmissions).status!=="approuve"||!account.isActive||account.accountStatus!=="active")throw new WriteError(403,"Vérification du compte requise.");
          const balance=await payoutGuard(tx,store.id,true);
          if(balance.reconciliationRequired)throw new WriteError(409,"Retenues à rapprocher avant retrait.");
          if(money(amountUsd)>balance.available)throw new WriteError(409,"Solde retirable prouvé insuffisant. L'historique non rapproché reste conservé.");
          const current=await tx.store.findUnique({where:{id:store.id},select:{vendorId:true,ownerEmail:true,payoutInfo:true}});
          if(!current||!professionalOwnsStore(current,user))throw new WriteError(403,"Boutique non autorisée.");
          const destination=walletDestination(current.payoutInfo);
          if(!destination||destination.revision!==data.payoutRevision||!current.payoutInfo)throw new WriteError(409,"Configurez ou actualisez votre Mobile Money avant le retrait.");
          const payoutMethod=destination.provider;
          const accountDetails=current.payoutInfo.accountNumber+" | "+current.payoutInfo.accountName;
          const duplicate=await tx.payoutRequest.findFirst({where:{storeId:store.id,amountUsd,payoutMethod,accountDetails,requestedAt:{gte:new Date(Date.now()-60000)}}});
          if(duplicate)throw new WriteError(409,"Ce retrait a déjà été demandé.");
          const binding=withdrawalBinding(user.id,account.email,store.id,money(amountUsd),destination.revision,payoutMethod,accountDetails);
          if(issuing) {
            const challenge=await prepareWithdrawalOtp(tx,user.id,binding);
            return {challenge,email:account.email,lastFour:destination.lastFour};
          }
          if(!await consumeWithdrawalOtp(tx,user.id,binding,data.challengeId,data.otpCode))return {invalid:true};
          const rate=resolveMoneyConfig(await tx.siteContent.findFirst({select:{fcfaRate:true}})).rate;
          const created=await tx.payoutRequest.create({data:{storeId:store.id,storeName:store.name,vendorName:account.name,amountUsd,amountFcfa:Math.round(amountUsd*rate),payoutMethod,accountDetails,status:"En_attente"}});
          return {created};
        });
        if(outcome.challenge){
          const {value,code}=outcome.challenge;
          if(!await deliverWithdrawalOtp(user.id,outcome.email!,value,code,amountUsd,outcome.lastFour!))throw new WriteError(503,"Impossible d'envoyer le code. Réessayez dans une minute.");
          return NextResponse.json({success:true,id:value.id});
        }
        if(outcome.invalid)throw new WriteError(409,"Code invalide, expiré ou déjà utilisé. Demandez un nouveau code si nécessaire.");
        return NextResponse.json({ success: true, id: outcome.created!.id });
      }

    case "approve-payout": {
        if(!livePaymentsEnabled())throw new WriteError(409,"Retraits réels désactivés. Utilisez le laboratoire de test.");
        const proof=typeof data.transactionHashOrRef==="string"?data.transactionHashOrRef.trim():"";
        if(proof.length<6||proof.length>200)throw new WriteError(400,"Référence du versement effectué requise. Aucune transaction n’est déclenchée automatiquement.");
        const payout = await prisma.payoutRequest.findUnique({ where: { id: data.id } });
        if (!payout) {
          return NextResponse.json({ error: "Demande de retrait introuvable" }, { status: 404 });
        }
        if (payout.status !== "En_attente") {
          return NextResponse.json(
            { error: "Cette demande de retrait a déjà été traitée." },
            { status: 409 }
          );
        }

        await prisma.$transaction(async (tx) => {
          if(!payout.storeId)throw new WriteError(409,"Boutique introuvable.");
          const balance=await payoutGuard(tx,payout.storeId,true);
          if(!balance.active||balance.reconciliationRequired||balance.outstanding>balance.free||money(payout.amountUsd)<=0)throw new WriteError(409,"Retrait bloqué. Vérifiez le solde et les remboursements.");
          // A single real transfer reference cannot mark two payouts as paid, even across stores.
          const proofKey="academy:pro:payout-ref:"+createHash("sha256").update(proof.toLowerCase()).digest("hex");
          if(await tx.payoutRequest.findFirst({where:{id:{not:payout.id},transactionHashOrRef:{equals:proof,mode:"insensitive"}}}))throw new WriteError(409,"Référence de versement déjà utilisée.");
          if(await tx.platformConfig.findUnique({where:{key:proofKey}}))throw new WriteError(409,"Référence de versement déjà utilisée.");
          await tx.platformConfig.create({data:{key:proofKey,value:{payoutId:payout.id,storeId:payout.storeId}}});
          // Transition atomique : une seconde approbation simultanée échoue.
          const approved = await tx.payoutRequest.updateMany({
            where: { id: payout.id, status: "En_attente" },
            data: { status: "Paye",transactionHashOrRef:proof } as any,
          });
          if (approved.count === 0) {
            throw new WriteError(409, "Cette demande de retrait a déjà été traitée.");
          }

          if (payout.storeId) {
            const storeDoc = await tx.store.findUnique({ where: { id: payout.storeId } });
            if (storeDoc) {
              const newBalance = Math.max(
                Number(storeDoc.totalRevenueUsd || 0) - Number(payout.amountUsd || 0),
                0
              );
              await tx.store.update({
                where: { id: payout.storeId },
                data: { totalRevenueUsd: newBalance } as any,
              });
            }
          }
        });

        return NextResponse.json({
          success: true,
          message: "Retrait approuvé.",
        });
      }
  }
  return null;
}
