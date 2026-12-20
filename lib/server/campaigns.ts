import "server-only";
import { prisma } from "@/lib/prisma";
import { channels, defaults, settings, status } from "@/lib/data/campaigns";
import { readResponseCache, writeResponseCache } from "./responseCache";
import { normalizeSeasonalCampaign } from "@/lib/data/seasonalCampaign";
import { SEASONAL_CAMPAIGN_KEY } from "./seasonalCampaign";

import { campaignConfigKey, readCampaignConfig } from "./campaignRevision";

export const key = campaignConfigKey;
export const metrics = "campaign-counts:";
export async function readSettings() {
  const [row] = await prisma.$queryRaw<{ value: unknown; revision: string }[]>(readCampaignConfig);
  if (row)
    return {
      config: settings.parse(row.value),
      revision: row.revision,
    };
  const config = defaults();
  // Import explicit CMS choices only. The historical automatic intro is superseded.
  const previous = await prisma.platformConfig.findUnique({
    where: { key: SEASONAL_CAMPAIGN_KEY },
  });
  const old = normalizeSeasonalCampaign(previous?.value);
  if (old.event !== "off") {
    const theme = (
      {
        noel: "Noël",
        halloween: "Halloween",
        "1er-mai": "Fête du Travail",
      } as const
    )[old.event];
    const base = {
      ...config.items[4],
      theme,
      image: old.imageUrl,
      title: old.title || theme,
      description: "",
      href: "/campagne",
      countdown: false,
    };
    if (old.decorateNavbar)
      config.items.push({
        ...base,
        id: "cms-header",
        name: "Décoration CMS",
        channel: channels[2],
        enabled: true,
      });
    if (old.showHomeIntro)
      config.items.push({
        ...base,
        id: "cms-popup",
        name: "Annonce CMS",
        channel: channels[1],
        enabled: old.enabled,
      });
  }
  return { config, revision: "" };
}
export async function published() {
  const cache = readResponseCache(key);
  if (cache) return settings.parse(JSON.parse(cache));
  const { config } = await readSettings();
  const now = Date.now();
  config.items = config.items
    .filter(
      (c) =>
        status(c, now) === "Actif" &&
        (config.launch || c.channel !== channels[0]),
    )
    .map((c) => ({ ...c, name: c.channel }));
  writeResponseCache(key, JSON.stringify(config), 10000);
  return config;
}
