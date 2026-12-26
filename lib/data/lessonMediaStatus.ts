const INTERNAL_FOLDERS = new Set([
  "course-media", "course-previews", "course-preview-staging", "product-files", "kyc-documents", "certificates",
]);

export function isDirectExternalSupport(url: URL, kind: "video" | "audio" | "pdf", folder?: string) {
  if (url.protocol !== "https:" || url.username || url.password ||
      url.hostname.endsWith(".r2.cloudflarestorage.com") || (folder && INTERNAL_FOLDERS.has(folder))) return false;
  const signed = [...url.searchParams.keys()].some((param) => param.toLowerCase().startsWith("x-amz-"));
  if (signed) return false;
  return kind==="audio"?/\.(mp3|wav)$/i.test(url.pathname):kind === "pdf" ? /\.pdf$/i.test(url.pathname) : /\.(?:mp4|m4v|webm|mov|ogv)$/i.test(url.pathname);
}

export function lessonMediaNotice(kind: "video" | "audio" | "pdf", status: number, code?: string) {
  const name = kind==="audio"?"Audio":kind === "pdf" ? "Support PDF" : "Vidéo";
  if (status === 404 || code === "LESSON_MEDIA_MISSING") {
    return { title: name + " indisponible", detail: "Le fichier n’est pas encore disponible pour cette leçon.", retry: false };
  }
  if (status === 401 || status === 403) {
    return { title: "Accès au support indisponible", detail: status === 401
      ? "Reconnectez-vous pour reprendre cette leçon."
      : "Si vous avez déjà acheté cette formation, contactez l’assistance pour vérifier vos droits.", retry: false };
  }
  return { title: name + " temporairement indisponible", detail: "Le service ne répond pas pour le moment. Vous pouvez réessayer ou ouvrir une autre leçon.", retry: true };
}

export async function boundedLessonMedia<T>(operation: () => Promise<T>, timeoutError: () => Error, delay = 10_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(timeoutError()), delay); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Older uploads used the owner's training-center ID. Resolve only the DB-bound
 * lesson, never an arbitrary storage key provided by the learner. */
export function lessonMediaMatchesCourse(entityId: string, scope: {
  courseId: string;
  centerId?: string | null;
  instructorId?: string | null;
  centerOwnerId?: string | null;
}) {
  if (!entityId) return false;
  if (entityId === scope.courseId) return true;
  return !!(scope.centerId && scope.centerId === entityId && scope.instructorId
    && scope.centerOwnerId && scope.instructorId === scope.centerOwnerId);
}
