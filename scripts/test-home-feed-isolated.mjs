// Real handler + Prisma + local ephemeral PGlite; never uses production credentials.
import assert from "node:assert/strict";
import net from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { assertIsolatedTestEnvironment } from "./guard-test-environment.mjs";
const listener = net.createServer();
await new Promise((resolve, reject) => listener.listen(0, "127.0.0.1", resolve).once("error", reject));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const db = await PGlite.create();
const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port, maxConnections: 1 });
let prisma;
try {
  await socket.start();
  delete process.env.DATABASE_POOL_URL;
  Object.assign(process.env, { NODE_ENV: "test", DATABASE_POOL_MAX: "1",
    FORTIA_TEST_DB_CONFIRM: "isolated-test", DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:" + port + "/fortia_test_home?sslmode=disable" });
  assertIsolatedTestEnvironment({ http: false });
  await db.exec(`
    CREATE TYPE course_level AS ENUM ('Debutant','Intermediaire','Avance','Expert','Tous_niveaux');
    CREATE TYPE product_type AS ENUM ('ebook','canva_template','ai_prompts','whitepaper','business_plan','contract','pitch_deck','premium_pack','course','service','software','template');
    CREATE TABLE users (id text PRIMARY KEY, is_active boolean, account_status text);
    INSERT INTO users VALUES ('active-user',true,'active'),('blocked-user',false,'blocked');
    CREATE TYPE store_status AS ENUM ('active','pending','suspended');
    CREATE TABLE stores (id text PRIMARY KEY, status store_status, vendor_id text);
    INSERT INTO stores VALUES ('active-store','active','active-user'),('blocked-store','suspended','active-user'),('blocked-owner-store','active','blocked-user');
    CREATE TABLE training_centers (id text PRIMARY KEY, status text);
    INSERT INTO training_centers VALUES ('active-center','active'),('blocked-center','suspended');
    CREATE TABLE course_categories (id text PRIMARY KEY, code text, label text);
    INSERT INTO course_categories VALUES ('category','web','Web');
    CREATE TABLE courses (
      id text PRIMARY KEY, title text NOT NULL, slug text NOT NULL, image text DEFAULT '', description text DEFAULT '',
      category_id text, center_id text, instructor_id text, category_label text DEFAULT 'Web', instructor_name text DEFAULT 'Teacher',
      price numeric DEFAULT 12.50, rating numeric DEFAULT 4.2, reviews_count int DEFAULT 2,
      duration_hours int DEFAULT 1, level course_level DEFAULT 'Debutant',
      is_published boolean DEFAULT true, moderation_status text DEFAULT 'ok', moderation_reason text DEFAULT 'SECRET',
      created_at timestamp(3) NOT NULL DEFAULT '2026-12-01T12:00:00Z');
    CREATE TABLE products (
      id text PRIMARY KEY, title text NOT NULL, slug text NOT NULL, image text DEFAULT '', banner_image text DEFAULT '',
      description text DEFAULT '', store_id text, vendor_id text, price numeric DEFAULT 2.25, original_price numeric DEFAULT 5.00,
      rating numeric DEFAULT 3.5, reviews_count int DEFAULT 1, type product_type DEFAULT 'ebook',
      type_label text DEFAULT 'Guide', file_format text DEFAULT 'PDF', file_size text DEFAULT '5 MB', store_name text DEFAULT 'Store',
      is_published boolean DEFAULT true, is_approved boolean DEFAULT true, moderation_status text DEFAULT 'ok',
      download_url text DEFAULT 'SECRET', moderation_reason text DEFAULT 'SECRET',
      created_at timestamp(3) NOT NULL DEFAULT '2026-12-01T12:00:00Z');
    INSERT INTO courses(id,title,slug,category_id) SELECT 'c-'||lpad(i::text,2,'0'), 'Course '||i, 'course-'||i, 'category' FROM generate_series(1,19) i;
    INSERT INTO products(id,title,slug) SELECT 'p-'||lpad(i::text,2,'0'), 'Product '||i, 'product-'||i FROM generate_series(1,29) i;
    UPDATE courses SET center_id='active-center', instructor_id='active-user' WHERE id='c-01';
    UPDATE products SET store_id='active-store',vendor_id='active-user' WHERE id='p-01';
    INSERT INTO courses(id,title,slug,center_id,instructor_id) VALUES ('c-blocked-center','Blocked center','blocked-center','blocked-center','active-user'),('c-blocked-user','Blocked user','blocked-user','active-center','blocked-user');
    INSERT INTO products(id,title,slug,store_id,vendor_id) VALUES ('p-blocked-store','Blocked store','blocked-store','blocked-store','active-user'),('p-blocked-owner','Blocked owner','blocked-owner','blocked-owner-store',null),('p-blocked-user','Blocked user','blocked-user','active-store','blocked-user');
    INSERT INTO courses(id,title,slug,is_published,moderation_status) VALUES ('c-draft','Draft','draft',false,'ok'),('c-suspended','Suspended','suspended',true,'suspended');
    INSERT INTO products(id,title,slug,is_published,is_approved,moderation_status,type) VALUES
      ('p-draft','Draft','draft',false,true,'ok','ebook'),('p-denied','Denied','denied',true,false,'ok','ebook'),
      ('p-suspended','Suspended','suspended',true,true,'suspended','ebook'),
      ('p-course','Duplicate course','course',true,true,'ok','course'),('p-service','Service','service',true,true,'ok','service');
  `);
  ({ prisma } = await import("../lib/prisma.ts"));
  const { GET } = await import("../app/api/catalog/home-feed/route.ts");
  const { NextRequest } = await import("next/server");
  const { appendFeedItems, decodeHomeFeedCursor } = await import("../lib/data/homeFeed.ts");
  const page = async (cursor = null, headers = {}) => {
    const url = new URL("http://127.0.0.1/api/catalog/home-feed");
    if (cursor !== null) url.searchParams.set("cursor", cursor);
    const response = await GET(new NextRequest(url, { headers }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(!JSON.stringify(body).includes("SECRET"));
    assert.ok(body.items.length <= 12);
    return body;
  };
  const first = await page();
  assert.equal(first.items.length, 12);
  assert.deepEqual(first, await page(null, { Cookie: "fh_session=fake", Authorization: "Bearer fake" }));
  assert.equal(first.items[0].kind, "course");
  assert.equal(first.items[1].kind, "product");
  assert.equal(first.items[0].price, 12.5);
  assert.equal(first.items[1].originalPrice, 5);
  assert.equal(first.items[0].categorySlug, "web");
  assert.equal(first.items[1].categorySlug, "guide");
  assert.equal(first.items[0].description, "");
  assert.equal(first.items[0].id, "c-19");
  assert.equal(first.items[1].id, "p-29");
  // A newly inserted, newer published course cannot shift subsequent keyset pages.
  await db.exec("INSERT INTO courses(id,title,slug,created_at) VALUES ('c-new','New','new','2026-12-31T00:00:00Z')");
  let items = first.items;
  let cursor = first.nextCursor;
  let pages = 1;
  while (cursor !== null) {
    assert.ok(pages++ < 8);
    const next = await page(cursor);
    items = items.concat(next.items);
    cursor = next.nextCursor;
  }
  assert.equal(items.length, 48);
  assert.equal(new Set(items.map(item=>item.key)).size, 48);
  assert.equal(items.filter(item=>item.kind==="course").length, 19);
  assert.equal(items.filter(item=>item.kind==="product").length, 29);
  assert.ok(items.every(item => /^([cp])-\d{2}$/.test(item.id)));
  assert.equal(appendFeedItems(items, first.items).length, 48);
  assert.equal(appendFeedItems([], first.items.concat(first.items)).length, 12);
  assert.throws(()=>decodeHomeFeedCursor(JSON.stringify({ course: { id: "x", createdAt: "2026-02-31T00:00:00.000Z" }, product: null })));
  const bad = await GET(new NextRequest("http://127.0.0.1/api/catalog/home-feed?cursor=bad"));
  assert.equal(bad.status, 400);
  console.log("Home catalogue: 48 public records on " + pages + " stable pages; private records excluded, mixed cards, signed-in isolation, cursor validation and deduplication PASS.");
} finally {
  await prisma?.$disconnect();
  await socket.stop().catch(()=>{});
  await db.close().catch(()=>{});
}
