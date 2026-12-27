import type { Certificate } from "@/lib/types";

export type LearnLessonKind = "video" | "article" | "audio" | "pdf" | "quiz";

export interface LearnLesson {
  id: string;
  title: string;
  duration: string;
  kind: LearnLessonKind;
  content: string;
  hasMedia: boolean;
  videoProtected: boolean;
}
export interface LearnChapter {
  id: string;
  title: string;
  lessons: LearnLesson[];
}
export interface LearnQuiz {
  id: string;
  question: string;
  options: Array<{ id: string; label: string }>;
}
export interface LearnQuizResult {
  score: number;
  total: number;
  percent: number;
  passed: boolean;
}
export interface LearnCourse {last?:string;positions?:Record<string,{at:number;position:number;watched:number}>;
  policy: import("@/lib/data/pedagogy").Pedagogy;
  cover: string;
  id: string;
  slug: string;
  title: string;
  category: string;
  instructor: string;
  chapters: LearnChapter[];
  quiz: LearnQuiz[];
}
export interface LearnProgress {
  completedLessonIds: string[];
  bestQuiz: LearnQuizResult | null;
  certificate: Certificate | null;
}

export function getLearnLessonKind(
  type: string,
  content: string,
  reference: string,
): LearnLessonKind {
  if (type === "audio" || (type === "article" && content === "audio"))
    return "audio";
  if (type === "quiz") return "quiz";
  if (
    type === "pdf" ||
    (type === "article" &&
      (content.trim().toLowerCase() === "pdf" ||
        /\.pdf(?:[?#]|$)/i.test(reference)))
  )
    return "pdf";
  return type === "video" ? "video" : "article";
}

export function resolveInitialLesson(
  lessons: LearnLesson[],
  selected: string,
  remembered: string,
  completed: string[],
) {
  return (
    (
      [selected, remembered]
        .filter(Boolean)
        .map((id) => lessons.find((lesson) => lesson.id === id))
        .find(Boolean) ||
      lessons.find((lesson) => !completed.includes(lesson.id)) ||
      lessons[0]
    )?.id || ""
  );
}

export function toSafeYoutubeEmbed(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const path = url.pathname.split("/").filter(Boolean);
    let id = "";
    if (host === "youtu.be" && path.length === 1) id = path[0];
    else if (
      [
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "www.youtube-nocookie.com",
      ].includes(host)
    ) {
      if (path[0] === "watch") id = url.searchParams.get("v") || "";
      if (path[0] === "embed" || path[0] === "shorts") id = path[1] || "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id)
      ? "https://www.youtube-nocookie.com/embed/" + id
      : null;
  } catch {
    return null;
  }
}
