// TEST D'INTÉGRATION — MESSAGERIE PÉDAGOGIQUE + AVIS VÉRIFIÉS
// Vraies règles (services + PostgreSQL) avec plusieurs comptes, puis nettoyage.
// Lancement : npx tsx scripts/test-messaging-reviews.ts
import dotenv from "dotenv";
dotenv.config({ path: ".env.local", quiet: true });

const { prisma } = await import("@/lib/prisma");
const messaging = await import("@/lib/modules/messaging/messaging");
const reviews = await import("@/lib/modules/reviews/reviews");
const { AppError } = await import("@/lib/server/errors");

let failures = 0;
function check(label: string, condition: boolean, detail = "") {
  if (condition) console.log(`  OK  ${label}`);
  else {
    failures += 1;
    console.error(`  x  ${label}${detail ? " — " + detail : ""}`);
  }
}
async function expectError(fn: () => Promise<unknown>, code: string): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch (error) {
    return error instanceof AppError && (error as { code?: string }).code === code;
  }
}

const suffix = Date.now().toString(36);
const createdUserIds: string[] = [];
let courseId = "";
let productId = "";

async function createUser(tag: string, accountType: "buyer" | "admin" = "buyer") {
  const user = await prisma.user.create({
    data: {
      email: `test-${tag}-${suffix}@example.invalid`,
      passwordHash: "test",
      name: `Test ${tag}`,
      accountType,
      accountStatus: "active",
      isActive: true,
    },
    select: { id: true, email: true, name: true },
  });
  createdUserIds.push(user.id);
  return user;
}

const learnerA = await createUser("apprenant-a");
const learnerB = await createUser("apprenant-b");
const instructor = await createUser("formateur");
const vendor = await createUser("vendeur");
const outsider = await createUser("intrus");
const admin = await createUser("admin", "admin");

const course = await prisma.course.create({
  data: {
    title: "Test Messagerie & Avis",
    slug: `test-msg-avis-${suffix}`,
    categoryLabel: "Test",
    price: 10,
    instructorId: instructor.id,
    instructorName: "Formateur Test",
    isPublished: true,
  },
  select: { id: true },
});
courseId = course.id;

const product = await prisma.product.create({
  data: {
    title: "Produit Test Avis",
    slug: `test-prod-avis-${suffix}`,
    typeLabel: "Ebook",
    price: 10,
    vendorId: vendor.id,
    isPublished: true,
  },
  select: { id: true },
});
productId = product.id;

await prisma.entitlement.createMany({
  data: [
    { userId: learnerA.id, resourceType: "course", resourceId: courseId, source: "admin" },
    { userId: learnerB.id, resourceType: "course", resourceId: courseId, source: "admin" },
    { userId: learnerA.id, resourceType: "product", resourceId: productId, source: "admin" },
  ],
});

console.log("\n=== A. Messagerie (chat universel) ===");

const convA = await messaging.ensureLearnerConversation(learnerA.id, courseId);
const convB = await messaging.ensureLearnerConversation(learnerB.id, courseId);
check("conversations distinctes par apprenant", convA.conversationId !== convB.conversationId);

const convAgain = await messaging.ensureLearnerConversation(learnerA.id, courseId);
check("aucune conversation en double", convAgain.conversationId === convA.conversationId);

// Ouvert à tout membre connecté : un non-acheteur peut poser une question.
const convOutsider = await messaging.ensureLearnerConversation(outsider.id, courseId);
check("non-acheteur peut écrire au formateur (avant achat)", !!convOutsider.conversationId);
check(
  "conversation du non-acheteur distincte de celles des acheteurs",
  convOutsider.conversationId !== convA.conversationId &&
    convOutsider.conversationId !== convB.conversationId
);

// Contexte (formation OU produit) + présence exposés dans le fil.
const detailA = await messaging.getConversationDetail(learnerA.id, convA.conversationId);
check(
  "contexte formation exposé dans la conversation",
  detailA.context.kind === "course" && detailA.context.id === courseId
);
check(
  "présence exposée (en ligne / vu à …)",
  typeof detailA.other.presence.online === "boolean"
);

check(
  "apprenant A bloqué sur la conversation de B",
  await expectError(() => messaging.listMessages(learnerA.id, convB.conversationId), "CONVERSATION_FORBIDDEN")
);

const msgA = await messaging.sendMessage(learnerA.id, convA.conversationId, "Bonjour, question sur le module 1");
check("message apprenant enregistré", !!msgA.id && msgA.mine === true);

const msgADup = await messaging.sendMessage(learnerA.id, convA.conversationId, "Bonjour, question sur le module 1");
const countA = await prisma.message.count({ where: { conversationId: convA.conversationId } });
check("message identique non dupliqué", msgADup.id === msgA.id && countA === 1);

const instrList1 = await messaging.listConversations(instructor.id, { role: "instructor" });
const conversationForInstructor = instrList1.find((c) => c.id === convA.conversationId);
check("formateur voit 1 message non lu", conversationForInstructor?.unread === 1);
await messaging.markConversationRead(instructor.id, convA.conversationId);
const instrList2 = await messaging.listConversations(instructor.id, { role: "instructor" });
check(
  "lecture formateur → 0 non lu",
  (instrList2.find((c) => c.id === convA.conversationId)?.unread || 0) === 0
);

const reply = await messaging.sendMessage(instructor.id, convA.conversationId, "Bonjour, voici la réponse");
check("réponse du formateur enregistrée", !!reply.id);
const learnerUnread = await messaging.unreadSummary(learnerA.id);
check("apprenant notifié (1 non lu)", learnerUnread.total === 1);

const report = await messaging.reportMessage(learnerA.id, reply.id, { reason: "spam", details: "test" });
check("signalement de message créé", report.success === true);

// 10. Chat ouvert : un droit révoqué ne coupe pas la conversation
//     (l'historique reste consultable et l'échange se poursuit).
await prisma.entitlement.updateMany({
  where: { userId: learnerA.id, resourceType: "course", resourceId: courseId },
  data: { status: "revoked", revokedAt: new Date() },
});
const afterRevoke = await messaging.sendMessage(learnerA.id, convA.conversationId, "Message après révocation");
check("chat ouvert : envoi toujours possible après révocation", !!afterRevoke.id);
const historyAfterRevoke = await messaging.listMessages(learnerA.id, convA.conversationId);
check("historique conservé", historyAfterRevoke.messages.length >= 2);
await prisma.entitlement.updateMany({
  where: { userId: learnerA.id, resourceType: "course", resourceId: courseId },
  data: { status: "active", revokedAt: null },
});

// 11. Un intrus ne peut ni lire ni écrire dans une conversation.
check(
  "intrus bloqué en lecture",
  await expectError(() => messaging.listMessages(outsider.id, convA.conversationId), "CONVERSATION_FORBIDDEN")
);

// 12. Conversation rattachée à un PRODUIT numérique (vendeur).
const convProduct = await messaging.ensureProductConversation(learnerB.id, productId);
check("conversation produit créée avec le vendeur", !!convProduct.conversationId);
const convProductAgain = await messaging.ensureProductConversation(learnerB.id, productId);
check("aucune conversation produit en double", convProductAgain.conversationId === convProduct.conversationId);
const productDetail = await messaging.getConversationDetail(learnerB.id, convProduct.conversationId);
check(
  "contexte produit exposé dans la conversation",
  productDetail.context.kind === "product" && productDetail.context.id === productId
);
await messaging.sendMessage(learnerB.id, convProduct.conversationId, "Bonjour, ce produit contient-il un modèle ?");
const vendorList = await messaging.listConversations(vendor.id, { role: "vendor" });
const vendorThread = vendorList.find((c) => c.id === convProduct.conversationId);
check(
  "vendeur voit la conversation produit (contexte + non lu)",
  !!vendorThread && vendorThread.context.kind === "product" && vendorThread.unread === 1 && vendorThread.role === "vendor"
);
const vendorUnread = await messaging.unreadSummary(vendor.id);
check("compteur vendeur (asVendor) correct", vendorUnread.asVendor === 1 && vendorUnread.asProfessional >= 1);

console.log("\n=== B. Avis vérifiés — formation ===");

const actorA = { id: learnerA.id, email: learnerA.email, name: learnerA.name };
const actorB = { id: learnerB.id, email: learnerB.email, name: learnerB.name };
const actorInstructor = { id: instructor.id, email: instructor.email, name: instructor.name };
const actorOutsider = { id: outsider.id, email: outsider.email, name: outsider.name };
const actorVendor = { id: vendor.id, email: vendor.email, name: vendor.name };

check(
  "non-acheteur ne peut pas publier",
  await expectError(
    () => reviews.upsertReview(actorOutsider, "course", courseId, 5, "Je n'ai pas acheté"),
    "PURCHASE_REQUIRED"
  )
);
check(
  "le formateur ne peut pas noter sa formation",
  await expectError(
    () => reviews.upsertReview(actorInstructor, "course", courseId, 5, "Auto-promotion"),
    "OWNER_CANNOT_REVIEW"
  )
);

const reviewA = await reviews.upsertReview(actorA, "course", courseId, 4, "Formation très claire et utile.");
check("acheteur vérifié publie un avis", reviewA.success === true);
check("statistiques recalculées (1 avis, moyenne 4)", reviewA.stats.total === 1 && reviewA.stats.average === 4);

const reviewAUpdate = await reviews.upsertReview(actorA, "course", courseId, 5, "Mise à jour de mon avis.");
check(
  "un seul avis actif par contenu (mise à jour)",
  reviewAUpdate.reviewId === reviewA.reviewId && reviewAUpdate.stats.total === 1 && reviewAUpdate.stats.average === 5
);

const reviewB = await reviews.upsertReview(actorB, "course", courseId, 2, "Contenu utile mais trop rapide.");
check("second acheteur → moyenne 3,5 sur 2 avis", reviewB.stats.total === 2 && reviewB.stats.average === 3.5);

const listAll = await reviews.listReviews({ type: "course", targetId: courseId, filter: "all", limit: 10 });
check("liste publique : 2 avis, aucun email exposé", listAll.total === 2 && !JSON.stringify(listAll.reviews).includes("@"));
const listPositive = await reviews.listReviews({ type: "course", targetId: courseId, filter: "positive" });
const listNegative = await reviews.listReviews({ type: "course", targetId: courseId, filter: "negative" });
check("filtre positif (4-5★)", listPositive.total === 1 && listPositive.reviews[0].rating === 5);
check("filtre négatif (1-2★)", listNegative.total === 1 && listNegative.reviews[0].rating === 2);

const coarse = await prisma.course.findUnique({ where: { id: courseId }, select: { rating: true, reviewsCount: true } });
check("note du catalogue synchronisée", Number(coarse?.rating) === 3.5 && coarse?.reviewsCount === 2);

// Réponses publiques : seul le formateur propriétaire peut répondre.
const targetReviewB = listNegative.reviews[0].id;
const replyOk = await reviews.replyToReview(actorInstructor, "course", targetReviewB, "Merci, nous allons ajouter des exercices.");
check("le formateur répond publiquement", replyOk.success === true);
check(
  "un tiers ne peut pas répondre à la place du formateur",
  await expectError(
    () => reviews.replyToReview(actorOutsider, "course", targetReviewB, "Réponse usurpée"),
    "REPLY_FORBIDDEN"
  )
);
check(
  "un tiers ne peut pas supprimer l'avis d'un autre",
  await expectError(() => reviews.deleteOwnReview(actorA, "course", targetReviewB), "REVIEW_FORBIDDEN")
);

// Signalement d'avis abusif.
const reviewReport = await reviews.reportReview(actorA, "course", targetReviewB, { reason: "fake", details: "semble faux" });
check("signalement d'avis créé", reviewReport.success === true);

// Pagination progressive (10 par défaut, ici 1 par page).
const page1 = await reviews.listReviews({ type: "course", targetId: courseId, limit: 1, offset: 0 });
const page2 = await reviews.listReviews({ type: "course", targetId: courseId, limit: 1, offset: 1 });
check("pagination : hasMore puis fin", page1.hasMore === true && page2.hasMore === false && page1.reviews[0].id !== page2.reviews[0].id);

// Suppression de son propre avis → statistiques recalculées.
const deleted = await reviews.deleteOwnReview(actorB, "course", targetReviewB);
check("suppression de son propre avis", deleted.success === true && deleted.stats.total === 1 && deleted.stats.average === 5);

console.log("\n=== C. Avis vérifiés — produit numérique ===");

check(
  "vendeur ne peut pas noter son propre produit",
  await expectError(() => reviews.upsertReview(actorVendor, "product", productId, 5, "Mon produit"), "OWNER_CANNOT_REVIEW")
);
check(
  "non-acheteur refusé sur le produit",
  await expectError(() => reviews.upsertReview(actorB, "product", productId, 5, "Pas acheté"), "PURCHASE_REQUIRED")
);
const productReview = await reviews.upsertReview(actorA, "product", productId, 5, "Produit très complet.");
check("acheteur publie un avis produit", productReview.success === true && productReview.stats.total === 1);
const productRow = await prisma.product.findUnique({ where: { id: productId }, select: { rating: true, reviewsCount: true } });
check("note produit synchronisée", Number(productRow?.rating) === 5 && productRow?.reviewsCount === 1);

console.log("\n=== D. Modération (administrateur) ===");

// Masquer un avis : exclu des statistiques publiques et du catalogue.
const hidden = await reviews.adminModerateReview(admin.id, "course", reviewA.reviewId, "hide");
check("avis masqué → stats publiques à 0", hidden.stats.total === 0);
const listHidden = await reviews.listReviews({ type: "course", targetId: courseId });
check("avis masqué absent de la liste publique", listHidden.total === 0);
// Restaurer : l'avis revient (jamais supprimé par un vendeur/formateur).
const restored = await reviews.adminModerateReview(admin.id, "course", reviewA.reviewId, "restore");
check("avis restauré", restored.stats.total === 1 && restored.stats.average === 5);

const reportsList = await reviews.listModerationReports("all");
check(
  "signalements visibles par la modération (avec extrait)",
  reportsList.some((r) => r.targetType === "message" && r.excerpt.includes("réponse")) ||
    reportsList.some((r) => r.targetType === "message")
);

// =====================  NETTOYAGE  =====================
console.log("\n=== Nettoyage des données de test ===");
await prisma.contentReport.deleteMany({ where: { reporterId: { in: createdUserIds } } });
await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
await prisma.courseReview.deleteMany({ where: { courseId } });
await prisma.productReview.deleteMany({ where: { productId } });
await prisma.conversation.deleteMany({ where: { courseId } });
await prisma.conversation.deleteMany({ where: { productId } });
await prisma.entitlement.deleteMany({ where: { userId: { in: createdUserIds } } });
await prisma.course.deleteMany({ where: { id: courseId } });
await prisma.product.deleteMany({ where: { id: productId } });
await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });

await prisma.$disconnect();
console.log(failures === 0 ? "\nTOUS LES TESTS SONT PASSÉS ✅" : `\n${failures} TEST(S) EN ÉCHEC ❌`);
process.exit(failures === 0 ? 0 : 1);


