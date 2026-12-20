
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { channels, defaults, eligible, headerDecoration, type Settings } from "../../lib/data/campaigns";
import { campaignConfigKey, campaignRevisionPattern, readCampaignConfig, writeCampaignConfig } from "../../lib/server/campaignRevision";

test("header targets survive consecutive saves with the actual PostgreSQL trigger and stale writes fail", async () => {
  const db = new PGlite();
  try {
    const migration = readFileSync("prisma/migrations/00000000000001_baseline_triggers/migration.sql", "utf8");
    const trigger = migration.match(/CREATE OR REPLACE FUNCTION public\.set_updated_at\(\)[\s\S]*?\$function\$;/)?.[0];
    assert.ok(trigger);
    await db.exec(`
      CREATE TABLE platform_config (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz(6) DEFAULT CURRENT_TIMESTAMP);
      ${trigger}
      CREATE TRIGGER trg_platform_config_updated_at BEFORE UPDATE ON platform_config FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    `);
    type Row = { value?: Settings; revision: string };
    const run = async (sql: typeof readCampaignConfig) => (await db.query<Row>(sql.text, sql.values)).rows;
    const config = defaults();
    const base = { ...config.items[0], id: "holiday", channel: channels[2], theme: "Noël" as const };
    config.items = [base];
    const [initial] = await run(writeCampaignConfig(config, ""));
    assert.match(initial.revision, campaignRevisionPattern);
    assert.equal((await run(writeCampaignConfig(config, ""))).length, 0);
    await db.query(
      `DELETE FROM platform_config WHERE key=$1`,
      [campaignConfigKey],
    );
    await db.query(
      `INSERT INTO platform_config (key, value, updated_at) VALUES ($1, CAST($2 AS jsonb), '2026-12-20 20:56:47.406687+00')`,
      [campaignConfigKey, JSON.stringify(config)],
    );
    const [prior] = await run(readCampaignConfig);
    assert.equal(prior.revision, "1797800207.406687");
    const first = { ...config, items: [{ ...base, pages: ["/", "/academy", "/marketplace", "/services"] }] };
    const [one] = await run(writeCampaignConfig(first, prior.revision));
    assert.ok(one && one.revision !== prior.revision);
    assert.equal((await run(writeCampaignConfig(config, prior.revision))).length, 0);
    const second = { ...first, items: [{ ...first.items[0], pages: [...first.items[0].pages, "/library"] }] };
    const [two] = await run(writeCampaignConfig(second, one.revision));
    const [saved] = await run(readCampaignConfig);
    assert.equal(two.revision, saved.revision);
    assert.deepEqual(saved.value, second);
    for (const route of second.items[0].pages) {
      assert.equal(headerDecoration(eligible(saved.value!, route, [], Date.now()))?.id, base.id);
    }
    assert.equal(headerDecoration(eligible(saved.value!, "/member", [], Date.now())), undefined);
  } finally {
    await db.close();
  }
});
