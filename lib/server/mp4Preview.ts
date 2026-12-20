import { COURSE_PREVIEW_MAX_BYTES, COURSE_PREVIEW_MAX_SECONDS } from "../data/coursePreviewPolicy";

type Box = { type: string; from: number; end: number };
const failure = () => new Error("Exportez un MP4 H.264 valide, non fragmenté, de 30 secondes maximum.");

export function validateMp4Preview(data: Uint8Array): { seconds: number } {
  if (data.byteLength < 128 || data.byteLength > COURSE_PREVIEW_MAX_BYTES) throw failure();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let inspected = 0;
  const u32 = (box: Box, offset: number) => {
    if (offset < 0 || box.from + offset + 4 > box.end) throw failure();
    return view.getUint32(box.from + offset);
  };
  const u64 = (box: Box, offset: number) => {
    if (offset < 0 || box.from + offset + 8 > box.end) throw failure();
    return view.getBigUint64(box.from + offset);
  };
  const tag = (box: Box, offset: number) => {
    u32(box, offset);
    return String.fromCharCode(...data.subarray(box.from + offset, box.from + offset + 4));
  };
  function boxes(from: number, end: number): Box[] {
    const result: Box[] = [];
    while (from < end) {
      if (from + 8 > end || ++inspected > 4096) throw failure();
      let size = view.getUint32(from);
      const type = String.fromCharCode(...data.subarray(from + 4, from + 8));
      let header = 8;
      if (size === 1) {
        header = 16;
        if (from + header > end) throw failure();
        const length = view.getBigUint64(from + 8);
        if (length > BigInt(end - from)) throw failure();
        size = Number(length);
      } else if (size === 0) size = end - from;
      if (size < header || size > end - from) throw failure();
      result.push({ type, from: from + header, end: from + size });
      from += size;
    }
    return result;
  }
  const children = (box: Box, skip = 0) => boxes(box.from + skip, box.end);
  function only(list: Box[], type: string, optional = false) {
    const found = list.filter(item => item.type === type);
    if (found.length > 1 || (!optional && found.length !== 1)) throw failure();
    return found[0];
  }
  function version(box: Box) {
    const value = u32(box, 0) >>> 24;
    if (value !== 0 && value !== 1) throw failure();
    return value;
  }
  function timing(box: Box, trackMovie = false): { scale: number; units: bigint } {
    const v = version(box), offset = v === 1 ? 20 : 12;
    const durationOffset = offset + (trackMovie ? 8 : 4);
    return {
      scale: trackMovie ? 0 : u32(box, offset),
      units: v === 1 ? u64(box, durationOffset) : BigInt(u32(box, durationOffset)),
    };
  }
  function seconds(units: bigint, scale: number) {
    if (!scale || units < 0n || units > BigInt(scale) * BigInt(COURSE_PREVIEW_MAX_SECONDS)) throw failure();
    return Number(units) / scale;
  }
  function entryCount(box: Box, stride: number, start = 8) {
    const count = u32(box, start - 4);
    if (count > 60_000 || box.from + start + count * stride !== box.end) throw failure();
    return count;
  }

  const root = boxes(0, data.byteLength);
  const ftyp = only(root, "ftyp");
  const movie = only(root, "moov");
  const media = root.filter(box => box.type === "mdat");
  // Never play QuickTime files, fragmented MP4, or external references.
  if (root[0] !== ftyp || tag(ftyp, 0) === "qt  " || media.length !== 1 ||
      media[0].from >= media[0].end || root.some(box => box.type === "moof")) throw failure();
  const movieBoxes = children(movie);
  if (movieBoxes.some(box => box.type === "mvex")) throw failure();
  const mvhd = timing(only(movieBoxes, "mvhd"));
  let duration = seconds(mvhd.units, mvhd.scale);
  let videos = 0;
  const tracks = movieBoxes.filter(box => box.type === "trak");
  if (!tracks.length || tracks.length > 4) throw failure();
  for (const track of tracks) {
    const entries = children(track);
    duration = Math.max(duration, seconds(timing(only(entries, "tkhd"), true).units, mvhd.scale));
    const edits = only(entries, "edts", true);
    if (edits) {
      const elst = only(children(edits), "elst");
      const v = version(elst), stride = v === 1 ? 20 : 12;
      const count = entryCount(elst, stride);
      let editDuration = 0n;
      for (let i = 0; i < count; i++) {
        const from = 8 + i * stride;
        editDuration += v === 1 ? u64(elst, from) : BigInt(u32(elst, from));
        // Rate 1.0 only; other rates can obscure the actual playback timeline.
        if (u32(elst, from + stride - 4) !== 0x10000) throw failure();
      }
      if (!count || editDuration <= 0n) throw failure();
      duration = Math.max(duration, seconds(editDuration, mvhd.scale));
    }
    const mdia = children(only(entries, "mdia"));
    const type = tag(only(mdia, "hdlr"), 8);
    if (type !== "vide" && type !== "soun") throw failure();
    if (type === "vide") videos++;
    const time = timing(only(mdia, "mdhd"));
    duration = Math.max(duration, seconds(time.units, time.scale));
    const minf = children(only(mdia, "minf"));
    const dref = only(children(only(minf, "dinf")), "dref");
    const refs = children(dref, 8);
    if (u32(dref, 4) !== 1 || refs.length !== 1 || refs[0].type !== "url " || u32(refs[0], 0) !== 1 ||
      refs[0].end !== refs[0].from + 4) throw failure();
    const table = children(only(minf, "stbl"));
    const stsd = only(table, "stsd");
    const descriptions = children(stsd, 8);
    if (u32(stsd, 4) !== 1 || descriptions.length !== 1 ||
      !(type === "vide" ? ["avc1", "avc3"] : ["mp4a"]).includes(descriptions[0].type) ||
      (u32(descriptions[0], 4) & 0xffff) !== 1) throw failure();

    const stts = only(table, "stts");
    let totalSamples = 0, ticks = 0n;
    const timingRuns: { count: number; step: number }[] = [];
    for (let j = 0, size = entryCount(stts, 8); j < size; j++) {
      const count = u32(stts, 8 + j * 8), step = u32(stts, 12 + j * 8);
      totalSamples += count;
      if (!count || !step || totalSamples > 60_000) throw failure();
      ticks += BigInt(count) * BigInt(step);
      timingRuns.push({ count, step });
    }
    if (!totalSamples) throw failure();
    duration = Math.max(duration, seconds(ticks, time.scale));

    const ctts = only(table, "ctts", true);
    if (ctts) {
      const encoding = version(ctts);
      let index = 0, runIndex = 0, used = 0, dts = 0, first = Infinity, last = -Infinity;
      for (let j = 0, size = entryCount(ctts, 8); j < size; j++) {
        const count = u32(ctts, 8 + j * 8), raw = u32(ctts, 12 + j * 8);
        const offset = encoding === 1 && raw > 0x7fffffff ? raw - 0x100000000 : raw;
        if (!count || index + count > totalSamples) throw failure();
        for (let k = 0; k < count; k++) {
          const run = timingRuns[runIndex];
          if (!run) throw failure();
          first = Math.min(first, dts + offset);
          last = Math.max(last, dts + offset + run.step);
          dts += run.step; index++;
          if (++used === run.count) { runIndex++; used = 0; }
        }
      }
      if (index !== totalSamples) throw failure();
      duration = Math.max(duration, seconds(BigInt(edits ? last - first : last - Math.min(0, first)), time.scale));
    }

    const stsz = only(table, "stsz");
    const defaultSize = u32(stsz, 4), samples = u32(stsz, 8);
    if (samples !== totalSamples || stsz.from + 12 + (defaultSize ? 0 : samples * 4) !== stsz.end) throw failure();
    const offsets32 = only(table, "stco", true), offsets64 = only(table, "co64", true);
    if (!!offsets32 === !!offsets64) throw failure();
    const offsets = offsets64 || offsets32, stride = offsets64 ? 8 : 4;
    const countChunks = entryCount(offsets, stride);
    const stsc = only(table, "stsc"), countRules = entryCount(stsc, 12);
    if (!countChunks || !countRules || u32(stsc, 8) !== 1) throw failure();
    let sample = 0, activeRule = 0, previousEnd = 0;
    for (let j = 0; j < countChunks; j++) {
      if (activeRule + 1 < countRules && u32(stsc, 20 + activeRule * 12) <= j + 1) {
        if (u32(stsc, 20 + activeRule * 12) !== j + 1) throw failure();
        activeRule++;
      }
      const chunkOffset = offsets64 ? u64(offsets, 8 + j * stride) : BigInt(u32(offsets, 8 + j * stride));
      if (chunkOffset < BigInt(media[0].from) || chunkOffset >= BigInt(media[0].end) ||
        Number(chunkOffset) < previousEnd || u32(stsc, 16 + activeRule * 12) !== 1) throw failure();
      let chunkEnd = Number(chunkOffset);
      const perChunk = u32(stsc, 12 + activeRule * 12);
      if (!perChunk || sample + perChunk > totalSamples) throw failure();
      for (let k = 0; k < perChunk; k++, sample++) {
        const weight = defaultSize || u32(stsz, 12 + sample * 4);
        if (!weight || weight > media[0].end - chunkEnd) throw failure();
        chunkEnd += weight;
      }
      previousEnd = chunkEnd;
    }
    if (sample !== totalSamples || activeRule !== countRules - 1) throw failure();
  }
  if (videos !== 1 || duration <= 0) throw failure();
  return { seconds: duration };
}
