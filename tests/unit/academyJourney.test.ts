import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import {
  computeCourseProgress,
  assertCourseAccess,
  recordQuizAttempt,
  recordLessonProgress,
} from "../../lib/modules/academy/progress";
import { createInstructorCourseRecord, updateCourseRecord } from "../../lib/modules/academy/courses";
import {
  getLearnLessonKind,
  resolveInitialLesson,
} from "../../components/learning/learningModel";
import { matchesAnswer, completion } from "../../lib/data/pedagogy";
function stub(
  t: import("node:test").TestContext,
  target: any,
  key: string,
  handler: (...args: never[]) => unknown,
) {
  const original = target[key];
  target[key] = handler;
  assert.equal(target[key], handler);
  t.after(() => {
    target[key] = original;
  });
}
for (const types of [
  ["video"],
  ["pdf"],
  ["audio"],
  ["video", "pdf", "audio", "article"],
]) {
  test("Création et lecture simulées " + types.join("+"), async (t) => {
    const lessons: any[] = [];
    const tx = {
      course: {
        create: async ({ data }: any) => {
          assert.equal(data.isPublished, false);
          return { id: "c" };
        },
      },
      courseChapter: {
        findMany: async () => [],
        create: async () => ({ id: "m" }),
        deleteMany: async () => {},
      },
      courseLesson: {
        create: async ({ data }: any) => {
          lessons.push(data);
          return { id: String(lessons.length) };
        },
      },
    };
    stub(t, prisma.course, "findUnique", async () => null);
    stub(t, prisma, "$transaction", async (fn: any) => fn(tx));
    const id = await createInstructorCourseRecord({
      instructorId: "i",
      data: {
        title: "Test",
        isPublished: false,
        chapters: [
          {
            title: "Module",
            lessons: types.map((k) => ({
              title: k,
              type: k === "video" ? k : "article",
              content: k === "article" ? "Texte" : k,
              videoUrl: k === "article" ? "" : "media." + k,
            })),
          },
        ],
      },
    });
    assert.equal(id, "c");
    assert.deepEqual(
      lessons.map((l) => getLearnLessonKind(l.type, l.content, l.videoUrl)),
      types,
    );
  });
}
test("Reprise, arrondi et correction exacte", () => {
  assert.equal(
    resolveInitialLesson([{ id: "1" }, { id: "2" }] as any, "", "2", []),
    "2",
  );
  assert.equal(completion(999, 1000), 99);
  const options = ["A", "B", "C"].map((id, i) => ({
    id,
    isCorrect: i < 2,
    optionText: "École",
  }));
  assert.ok(matchesAnswer("Multiple", options, "B,A"));
  assert.ok(!matchesAnswer("Multiple", options, "A,A"));
  assert.ok(matchesAnswer("Courte", options, " école "));
});
test("Refus sans achat et après révocation", async (t) => {
  stub(t, prisma.platformConfig, "findUnique", async () => null);
  stub(t, prisma.course, "findUnique", async () => ({
    id: "c",
    price: 20,
    isPublished: true,
  }));
  let revoked = false;
  stub(t, prisma.entitlement, "findUnique", async () =>
    revoked ? { status: "revoked" } : null,
  );
  stub(t, prisma.courseEnrollment, "findUnique", async () =>
    revoked ? { id: "e" } : null,
  );
  await assert.rejects(assertCourseAccess("u", "c"), /accès/);
  revoked = true;
  await assert.rejects(assertCourseAccess("u", "c"), /accès/);
});
test("Quiz obligatoire, échec, réussite, limite et quiz facultatif", async (t) => {
  const rows: any[] = [];
  let required = true;
  const tx = {
    courseLesson: { count: async () => 1 },
    courseLessonProgress: { count: async () => 1 },
    courseEnrollment: { upsert: async () => {} },
    user: { findUnique: async () => null, update: async () => {} },
    platformConfig: {
      findUnique: async () => ({ value: { rules: [{ required, tries: 2 }] } }),
      createMany: async () => {},
      update: async () => {},
    },
    $queryRaw: async () => [{ value: { until: 0 } }],
    courseQuiz: {
      findMany: async () => [
        {
          id: "q",
          displayOrder: 0,
          options: [
            { id: "a", isCorrect: true },
            { id: "b", isCorrect: false },
          ],
        },
      ],
    },
    courseQuizAttempt: {
      findMany: async () => rows,
      create: async ({ data }: any) => rows.push(data),
    },
  };
  stub(t, prisma.course, "findUnique", async () => ({
    id: "c",
    price: 0,
    isPublished: true,
  }));
  stub(t, prisma.courseEnrollment, "findUnique", async () => null);
  stub(t, prisma.courseLesson, "findFirst", async () => ({
    id: "l",
    type: "video",
    videoUrl: "video",
    content: "",
  }));
  stub(t, prisma, "$transaction", async (fn: any) => fn(tx));
  // This service now reads its pedagogical rules from the server; never call a real database in the unit test.
  stub(t, prisma.platformConfig, "findUnique", async () => ({ value: { rules: [{ required, tries: 2 }] } }));
  await assert.rejects(recordLessonProgress("u", "c", "l", true), /lecture/);
  const progress = async () =>
    (await computeCourseProgress("u", "c", tx as any)).progressPercent;
  assert.equal(await progress(), 99);
  required = false;
  assert.equal(await progress(), 100);
  required = true;
  const submit = (optionId: string) =>
    recordQuizAttempt("u", "c", [{ quizId: "q", optionId }]);
  assert.equal((await submit("b")).passed, false);
  assert.equal(await progress(), 99);
  assert.equal((await submit("a")).passed, true);
  assert.equal(await progress(), 100);
  await assert.rejects(submit("a"), /tentatives/);
});

import { checkUploadFile } from "../../lib/services/uploadLimits";
import { markOrderPaid } from "../../lib/modules/payments/orders";
test("Supports audio acceptés dans course-media uniquement avec type compatible", () => {
  for (const [ext, type] of [
    ["mp3", "audio/mpeg"],
    ["wav", "audio/wav"],
  ]) {
    const file = new File(["test"], "lecon." + ext, { type });
    assert.ok(checkUploadFile(file, "course-media").ok);
    assert.ok(!checkUploadFile(file, "kyc-documents").ok);
  }
  assert.ok(
    !checkUploadFile(
      new File(["test"], "data.mp3", { type: "text/html" }),
      "course-media",
    ).ok,
  );
});
test("Commande mixte simulée, annulation puis rejeu sans réactivation ni doublon", async (t) => {
  const order = {
    id: "order",
    buyerUserId: "u",
    totalMinor: 2000,
    status: "Annule",
    currency: "USD",
    platformCommissionUsd: 0,
    items: ["course", "product"].map((itemType) => ({
      itemType,
      resourceId: itemType,
      quantity: 1,
      totalMinor: 1000,
      metadata: {},
    })),
  };
  const rights = new Set<string>();
  let enrolled = 0,
    sales = 0;
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, id: string) => {
      assert.match(sql.join("?"), /marketplace_orders.*FOR UPDATE/);
      assert.equal(id, order.id);
      return [{id}];
    },
    marketplaceOrder: { findUnique: async () => ({status:order.status}), updateMany: async () => ({ count: 1 }) },
    paymentTransaction: {findUnique:async()=>({orderId:order.id,userId:"u",status:"Valide",amountMinor:2000,currency:"USD",provider:"sandbox",gatewayResponse:{fortiaPaymentMode:"sandbox"}})},
    platformConfig: {findUnique:async()=>null},
    product: { update: async () => sales++ },
    courseEnrollment: { upsert: async () => enrolled++ },
    entitlement: {
      findUnique: async () => ({ id: "revoked" }),
      upsert: async ({ create }: any) => {
        assert.ok(!rights.has(create.resourceId));
        rights.add(create.resourceId);
        return create;
      },
    },
    $executeRaw: async () => 0,
  };
  stub(t, prisma.marketplaceOrder, "findUnique", async () => order);
  stub(t, prisma, "$transaction", async (fn: any) => {
    await fn(tx);
    if (order.status !== "Paye") throw Error("stop-before-notifications");
  });
  await assert.rejects(markOrderPaid("order"), /clôturée/);
  assert.equal(rights.size, 0);
  order.status = "En_attente_API";
  await assert.rejects(markOrderPaid("order",{paymentId:"test-payment",provider:"sandbox"}), /stop-before-notifications/);
  assert.equal(rights.size, 2);
  order.status = "Paye";
  await markOrderPaid("order");
  assert.equal(enrolled, 1);
  assert.equal(sales, 1);
});

import { getConversationDetail } from "../../lib/modules/messaging/messaging";
import { evaluateCertificateEligibility } from "../../lib/modules/academy/certificates";
test("Conversation de formation privée entre apprenant et formateur", async (t) => {
  const id = "4c6a488e-c9f4-4c84-bc47-d761e6ae3fde";
  stub(t, prisma.user, "update", async () => ({}));
  stub(t, prisma.conversationContext, "findMany", async () => []);
  stub(t, prisma.conversation, "findUnique", async () => ({
    id,
    learnerId: "u",
    instructorId: "i",
    courseId: "c",
    course: { id: "c", title: "Cours" },
    learner: { id: "u", name: "Test" },
    instructor: { id: "i", name: "Prof" },
  }));
  await assert.rejects(
    getConversationDetail("other", id),
    (e: any) => e.status === 403 || e.statusCode === 403,
  );
  for (const user of ["u", "i"])
    assert.ok(await getConversationDetail(user, id));
});
test("Attestation bloquée avant complétion et après désactivation", async (t) => {
  let done = 0,
    certificate = true;
  stub(t, prisma.course, "findUnique", async () => ({
    id: "c",
    price: 0,
    isPublished: true,
  }));
  stub(t, prisma.courseEnrollment, "findUnique", async () => null);
  stub(t, prisma.courseLesson, "count", async () => 1);
  stub(t, prisma.courseLessonProgress, "count", async () => done);
  stub(t, prisma.courseQuiz, "findMany", async () => []);
  stub(t, prisma.courseQuizAttempt, "findMany", async () => []);
  stub(t, prisma.platformConfig, "findUnique", async () => ({
    value: { certificate },
  }));
  stub(t, prisma.certificate, "findFirst", async () => null);
  const eligible = async () =>
    (await evaluateCertificateEligibility("u", "c")).eligible;
  assert.equal(await eligible(), false);
  done = 1;
  assert.equal(await eligible(), true);
  certificate = false;
  assert.equal(await eligible(), false);
});

test("Les leçons déjà accessibles à un apprenant restent dans la formation", async (t) => {
  let deletes = 0;
  const tx = {
    $queryRaw: async () => [],
    platformConfig: { findUnique: async () => null },
    course: { update: async () => ({ id: "c" }) },
    courseChapter: {
      findMany: async () => [{ id: "m", lessons: [{ id: "remove" }, { id: "keep" }] }],
      update: async () => ({ id: "m" }),
      deleteMany: async () => {},
    },
    courseLesson: {
      update: async () => ({ id: "keep" }),
      deleteMany: async () => { deletes++; },
    },
    courseLessonProgress: { count: async () => 0 },
    courseEnrollment: { count: async () => 1 },
    entitlement: { count: async () => 0 },
  };
  await assert.rejects(
    updateCourseRecord("c", {
      chapters: [{ id: "m", title: "Module", lessons: [{ id: "keep", title: "Leçon" }] }],
    }, { isAdmin: false }, tx as any),
    /ne peut être supprimée/,
  );
  assert.equal(deletes, 0);
});