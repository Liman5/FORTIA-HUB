import type { ExplorerItem } from "@/lib/data/explorer";

export const HOME_FEED_BATCH = 6;
export interface FeedPosition { id: string; createdAt: string }
export type FeedCursor = FeedPosition | null | "done";
export interface HomeFeedPosition { course: FeedCursor; product: FeedCursor }
export interface HomeFeedPage { items: ExplorerItem[]; nextCursor: string | null }

export function decodeHomeFeedCursor(raw: string | null): HomeFeedPosition {
  if (raw === null) return { course: null, product: null };
  if (raw.length > 700) throw new Error("Invalid cursor");
  const value = JSON.parse(raw) as Partial<HomeFeedPosition> | null;
  const valid = (candidate: unknown): candidate is FeedCursor => {
    if (candidate === null || candidate === "done") return true;
    if (!candidate || typeof candidate !== "object") return false;
    const { id, createdAt } = candidate as FeedPosition;
    return typeof id === "string" && id.length > 0 && id.length <= 128 &&
      typeof createdAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt) &&
      Number.isFinite(Date.parse(createdAt)) && new Date(createdAt).toISOString() === createdAt;
  };
  if (!value || !valid(value.course) || !valid(value.product)) throw new Error("Invalid cursor");
  return { course: value.course, product: value.product };
}

export function nextPosition<T extends { id: string; createdAt: Date }>(rows: T[]): FeedCursor {
  if (rows.length <= HOME_FEED_BATCH) return "done";
  const last = rows[HOME_FEED_BATCH - 1];
  return { id: last.id, createdAt: last.createdAt.toISOString() };
}

export function interleaveFeed(courses: ExplorerItem[], products: ExplorerItem[]): ExplorerItem[] {
  const mixed: ExplorerItem[] = [];
  for (let index = 0; index < Math.max(courses.length, products.length); index++) {
    if (courses[index]) mixed.push(courses[index]);
    if (products[index]) mixed.push(products[index]);
  }
  return mixed;
}

export function appendFeedItems(previous: ExplorerItem[], next: ExplorerItem[]): ExplorerItem[] {
  const known = new Set(previous.map((item) => item.key));
  return previous.concat(next.filter((item) => {
    if (known.has(item.key)) return false;
    known.add(item.key);
    return true;
  }));
}
