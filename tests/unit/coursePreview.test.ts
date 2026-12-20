import test from "node:test";
import assert from "node:assert/strict";
import { validateMp4Preview } from "../../lib/server/mp4Preview";
import { canShowPublicPreview, previewMediaKey, previewUploadKey, validPreviewId } from "../../lib/data/coursePreviewPolicy";

function numbers(...values: number[]) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeUInt32BE(value, index * 4));
  return buffer;
}

function box(type: string, ...body: Uint8Array[]) {
  const content = Buffer.concat(body);
  return Buffer.concat([numbers(8 + content.length), Buffer.from(type, "ascii"), content]);
}

function createPreview(options: { count?: number; duration?: number; external?: boolean; brokenOffset?: boolean; fragment?: boolean; codec?: string; editSeconds?: number } = {}) {
  const count = options.count ?? 20;
  const duration = (options.duration ?? count) * 1000;
  const ft = box("ftyp", Buffer.from("isom"), numbers(0), Buffer.from("isomavc1"));
  const mdat = box("mdat", Buffer.alloc(count * 6, 1));
  const mvhd = box("mvhd", numbers(0, 0, 0, 1000, duration));
  const tkhd = box("tkhd", numbers(0, 0, 0, 1, 0, duration));
  const mdhd = box("mdhd", numbers(0, 0, 0, 1000, duration));
  const hdlr = box("hdlr", numbers(0, 0), Buffer.from("vide"));
  const dinf = box("dinf", box("dref", numbers(0, 1), box("url ", numbers(options.external ? 0 : 1))));
  const table = box("stbl",
    box("stsd", numbers(0, 1), box(options.codec ?? "avc1", numbers(0, 1))),
    box("stts", numbers(0, 1, count, 1000)),
    box("stsz", numbers(0, 6, count)),
    box("stco", numbers(0, 1, options.brokenOffset ? 0 : ft.length + 8)),
    box("stsc", numbers(0, 1, 1, count, 1)),
  );
  const mdia = box("mdia", mdhd, hdlr, box("minf", dinf, table));
  return Buffer.concat([ft, mdat, box("moov", mvhd, box("trak", tkhd, mdia, ...(options.editSeconds ? [box("edts", box("elst", numbers(0, 1, options.editSeconds * 1000, 0, 0x10000)))] : []))), ...(options.fragment ? [box("moof")] : [])]);
}

test("accepts a bounded self-contained H.264 MP4 and the exact 30-second limit", () => {
  assert.equal(validateMp4Preview(createPreview()).seconds, 20);
  assert.equal(validateMp4Preview(createPreview({ count: 30 })).seconds, 30);
});

test("rejects a long video even with forged shorter container/track metadata", () => {
  assert.throws(() => validateMp4Preview(createPreview({ count: 31, duration: 15 })), /30 secondes/);
  assert.throws(() => validateMp4Preview(createPreview({ editSeconds: 31 })), /30 secondes/);
});

test("rejects fragment, external reference, invalid offset, unsupported codec and truncated data", () => {
  for (const options of [{ fragment: true }, { external: true }, { brokenOffset: true }, { codec: "vp08" }]) {
    assert.throws(() => validateMp4Preview(createPreview(options)), /MP4/);
  }
  const valid = createPreview();
  assert.throws(() => validateMp4Preview(valid.subarray(0, valid.length - 1)), /MP4/);
  assert.throws(() => validateMp4Preview(Buffer.alloc(20 * 1024 * 1024 + 1)), /MP4/);
});

test("public access is only for published, non-suspended courses; path cannot reference a lesson", () => {
  const id = "50adead0-dd3b-4550-b0db-4f4903bec920";
  assert.equal(validPreviewId(id), true);
  assert.equal(validPreviewId("../course-media"), false);
  assert.equal(canShowPublicPreview({ isPublished: true, moderationStatus: "ok" }), true);
  assert.equal(canShowPublicPreview({ isPublished: false, moderationStatus: "ok" }), false);
  assert.equal(canShowPublicPreview({ isPublished: true, moderationStatus: "suspended" }), false);
  assert.equal(canShowPublicPreview({ isPublished: true, moderationStatus: "ok", center: { status: "pending" } }), false);
  assert.equal(previewMediaKey(id), "course-previews/" + id + "/preview.mp4");
  assert.notEqual(previewMediaKey(id), previewUploadKey(id, id));
});
