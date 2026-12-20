import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { metrics, published } from "@/lib/server/campaigns";
import { enforceRateLimit } from "@/lib/server/rateLimits";

export async function GET() {
  try {
    return Response.json(await published(), {
      headers: { "Cache-Control": "public,max-age=10" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
export async function POST(req: Request) {
  if (
    req.headers.get("x-fortia") !== "campaigns" ||
    Number(req.headers.get("content-length")) > 512
  )
    return new Response(null, { status: 400 });
  const parsed = z
    .object({
      id: z.string().max(64),
      token: z.uuid(),
      type: z.enum(["view", "click", "close"]),
    })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { id, token, type } = parsed.data;
  try {
    await enforceRateLimit("campaignEvent", req);
  } catch {
    return new Response(null, { status: 429 });
  }
  if (!(await published()).items.some((c) => c.id === id))
    return new Response(null, { status: 404 });
  const key = metrics + id;
  // Atomic, bounded replay protection. No user identifier is stored.
  await prisma.$transaction(async (tx) => {
    await tx.platformConfig.createMany({
      data: [{ key, value: { view: 0, click: 0, close: 0, recent: [] } }],
      skipDuplicates: true,
    });
    const [row] = await tx.$queryRaw<
      {
        value: { view: number; click: number; close: number; recent: string[] };
      }[]
    >`SELECT value FROM platform_config WHERE key = ${key} FOR UPDATE`;
    const stats = row.value;
    const event = token + (type === "view" ? "v" : "end");
    if (stats.recent.includes(event)) return;
    stats[type]++;
    stats.recent = [event, ...stats.recent.slice(0, 255)];
    await tx.platformConfig.update({ where: { key }, data: { value: stats } });
  });
  return new Response(null, { status: 204 });
}
