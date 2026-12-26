import { prisma } from "@/lib/prisma";
import { pedagogy } from "@/lib/data/pedagogy";
import type { Prisma } from "@prisma/client";
export const policyKey = (id: string) => "academy:policy:" + id;
export async function readPolicy(
  courseId: string,
  db: Prisma.TransactionClient = prisma,
) {
  const row = await db.platformConfig.findUnique({
    where: { key: policyKey(courseId) },
  });
  return pedagogy.parse(row?.value ?? {});
}
export async function writePolicy(
  tx: Prisma.TransactionClient,
  id: string,
  input: unknown,
) {
  if (input === undefined) return;
  const value = pedagogy.parse(input);
  const key = policyKey(id);
  await tx.platformConfig.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
