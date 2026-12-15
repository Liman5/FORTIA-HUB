// ============================================================
// FORTIA HUB — Rattrapage : statut KYC du COMPTE (users.kyc_status)
// ------------------------------------------------------------
// Les dossiers KYC approuvés avant le correctif n'avaient pas mis à jour
// `users.kyc_status` (le profil affichait donc « KYC non soumis »).
// Ce script, idempotent et non destructif, aligne le compte sur les
// dossiers réellement approuvés (et sur les profils vérifiés).
//
//   npx tsx scripts/sync-kyc-status.ts
// ============================================================

import dotenv from "dotenv";
dotenv.config({ path: ".env.local", quiet: true });

const { prisma } = await import("@/lib/prisma");
const { applyKycApprovalToUser } = await import("@/lib/modules/kyc/submissions");

async function main() {
  const approved = await prisma.kycSubmission.findMany({
    where: { status: "Approuve" },
    select: { id: true, applicantId: true, email: true, applicantType: true },
  });
  console.log(`Dossiers KYC approuvés : ${approved.length}`);

  let updated = 0;
  for (const sub of approved) {
    let userId = sub.applicantId;
    if (!userId && sub.email) {
      const owner = await prisma.user.findFirst({
        where: { email: sub.email.toLowerCase() },
        select: { id: true },
      });
      userId = owner?.id || null;
    }
    if (!userId) continue;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { kycStatus: true },
    });
    if (!user || user.kycStatus === "approuve") continue;

    await applyKycApprovalToUser(userId, sub.applicantType);
    updated++;
    console.log(`  ✓ ${sub.email || userId} → kyc_status=approuve (${sub.applicantType})`);
  }

  // Profils déjà vérifiés mais compte non aligné
  const freelances = await prisma.freelanceProfile.findMany({
    where: { kycVerified: true, userId: { not: null } },
    select: { userId: true },
  });
  for (const row of freelances) {
    if (!row.userId) continue;
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: { kycStatus: true },
    });
    if (!user || user.kycStatus === "approuve") continue;
    await applyKycApprovalToUser(row.userId, "freelance");
    updated++;
    console.log(`  ✓ profil freelance vérifié → compte ${row.userId} aligné`);
  }

  const enterprises = await prisma.enterpriseProfile.findMany({
    where: { verifiedDocuments: true, userId: { not: null } },
    select: { userId: true },
  });
  for (const row of enterprises) {
    if (!row.userId) continue;
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: { kycStatus: true },
    });
    if (!user || user.kycStatus === "approuve") continue;
    await applyKycApprovalToUser(row.userId, "enterprise");
    updated++;
    console.log(`  ✓ profil entreprise vérifié → compte ${row.userId} aligné`);
  }

  console.log(`Comptes alignés : ${updated}`);
}

main()
  .catch((error) => {
    console.error("ERREUR", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
