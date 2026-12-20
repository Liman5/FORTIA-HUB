import { normalizeSeasonalCampaign } from "@/lib/data/seasonalCampaign";
import styles from "./SeasonalCampaign.module.css";

export function HeaderSeason({ value }: { value: unknown }) {
  const campaign = normalizeSeasonalCampaign(value);
  if (!campaign.decorateNavbar || campaign.event === "off") return null;
  return (
    <div className={styles.effects} data-campaign-theme={campaign.event} aria-hidden="true">
      <i /><i /><i /><i /><i /><i />
    </div>
  );
}
