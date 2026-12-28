import { getPublishedLegalBundle } from "@/lib/server/legal";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json(await getPublishedLegalBundle(),{headers:{"Cache-Control":"no-store"}});
  } catch {
    return Response.json({error:"Documents temporairement indisponibles."},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
