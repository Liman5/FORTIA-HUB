import "server-only";
import { Prisma } from "@prisma/client";

export const campaignConfigKey = "campaigns:v2";

// PostgreSQL keeps microseconds and its trigger sets the persisted timestamp.
// A JavaScript Date loses those digits and cannot be used as a revision token.
export const campaignRevisionPattern = /^-?\d{1,16}\.\d{6}$/;

export const readCampaignConfig = Prisma.sql`
  SELECT value, EXTRACT(EPOCH FROM updated_at)::text AS revision
  FROM platform_config
  WHERE key = ${campaignConfigKey}
`;

export function writeCampaignConfig(value: unknown, revision: string) {
  const json = JSON.stringify(value);
  if (!revision) {
    return Prisma.sql`
      INSERT INTO platform_config (key, value)
      VALUES (${campaignConfigKey}, CAST(${json} AS jsonb))
      ON CONFLICT (key) DO NOTHING
      RETURNING EXTRACT(EPOCH FROM updated_at)::text AS revision
    `;
  }
  return Prisma.sql`
    UPDATE platform_config
    SET value = CAST(${json} AS jsonb)
    WHERE key = ${campaignConfigKey}
      AND EXTRACT(EPOCH FROM updated_at) = CAST(${revision} AS numeric)
    RETURNING EXTRACT(EPOCH FROM updated_at)::text AS revision
  `;
}
