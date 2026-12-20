import "server-only";

import { prisma } from "@/lib/prisma";
import { initialSeasonalCampaign, normalizeSeasonalCampaign, type SeasonalCampaign } from "@/lib/data/seasonalCampaign";

/** Dedicated public record. Other platform settings must never be queried or returned here. */
export const SEASONAL_CAMPAIGN_KEY = "public:seasonal-campaign";

export async function readSeasonalCampaign(): Promise<SeasonalCampaign> {
  try {
    const row = await prisma.platformConfig.findUnique({
      where: { key: SEASONAL_CAMPAIGN_KEY },
      select: { value: true },
    });
    return row === null ? initialSeasonalCampaign() : normalizeSeasonalCampaign(row.value);
  } catch {
    // A data error is not equivalent to an absent row: fail closed.
    return normalizeSeasonalCampaign(null);
  }
}

export async function writeSeasonalCampaign(value: SeasonalCampaign): Promise<SeasonalCampaign> {
  const campaign = normalizeSeasonalCampaign(value);
  await prisma.platformConfig.upsert({
    where: { key: SEASONAL_CAMPAIGN_KEY },
    create: { key: SEASONAL_CAMPAIGN_KEY, value: { ...campaign }, description: "Campagne publique Fortia Hub" },
    update: { value: { ...campaign } },
  });
  return campaign;
}
