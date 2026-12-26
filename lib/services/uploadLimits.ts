// ============================================================
// FORTIA HUB — Limites et formats d'upload (source unique)
// ------------------------------------------------------------
// Ces règles sont partagées par l'interface (validation immédiate,
// affichage des limites) et par les routes serveur (contrôle final).
// Elles évitent les erreurs 413 (corps de requête trop volumineux)
// en orientant chaque fichier vers la bonne voie de téléversement.
// ============================================================

export const MB = 1024 * 1024;

/** Catégories de fichiers acceptées sur la plateforme. */
export type UploadKind = "image" | "kyc" | "document" | "archive" | "video" | "audio";

export interface UploadLimit {
  /** Taille maximale en octets. */
  maxBytes: number;
  /** Libellé lisible (ex. « 10 Mo »). */
  label: string;
  /** Formats lisibles pour l'utilisateur. */
  formats: string;
  /** Attribut `accept` prêt pour un <input type="file">. */
  accept: string;
  /** Nom français de la catégorie. */
  name: string;
}

export const UPLOAD_LIMITS: Record<UploadKind, UploadLimit> = {
  image: {
    maxBytes: 10 * MB,
    label: "10 Mo",
    formats: "JPG, PNG, WEBP, AVIF, GIF",
    accept: "image/jpeg,image/png,image/webp,image/avif,image/gif",
    name: "image",
  },
  kyc: {
    maxBytes: 10 * MB,
    label: "10 Mo",
    formats: "PDF, JPG, PNG, WEBP",
    accept: "application/pdf,image/jpeg,image/png,image/webp",
    name: "document d'identité",
  },
  document: {
    maxBytes: 50 * MB,
    label: "50 Mo",
    formats: "PDF, DOC, DOCX, XLS, XLSX, PPTX, TXT, CSV",
    accept:
      "application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv",
    name: "document",
  },
  archive: {
    maxBytes: 100 * MB,
    label: "100 Mo",
    formats: "ZIP, RAR, 7Z",
    accept:
      "application/zip,application/x-zip-compressed,application/x-rar-compressed,application/vnd.rar,application/x-7z-compressed",
    name: "archive",
  },
  audio: {maxBytes:50*MB,label:"50 Mo",formats:"MP3, WAV",accept:"audio/mpeg,audio/wav",name:"audio"},
  video: {
    maxBytes: 500 * MB,
    label: "500 Mo",
    formats: "MP4, MOV, WEBM",
    accept: "video/mp4,video/quicktime,video/webm",
    name: "vidéo",
  },
};

/** Catégories acceptées par dossier R2 (= nom de bucket logique). */
export const BUCKET_KINDS: Record<string, UploadKind[]> = {
  "store-images": ["image"],
  "product-images": ["image"],
  "blog-images": ["image"],
  "site-media": ["image", "document"],
  "kyc-documents": ["image", "document"],
  "product-files": ["document", "archive", "video"],
  "course-media": ["audio","video", "document", "archive"],
};

/**
 * Dossiers PRIVÉS : les fichiers ne sont jamais exposés publiquement.
 * Pour eux, la voie d'upload classique (via le serveur) est privilégiée :
 * elle ne dépend pas de la règle CORS du bucket privé — cause fréquente
 * d'échec des documents d'identité (KYC).
 */
const PRIVATE_BUCKETS = new Set(["kyc-documents", "product-files", "course-media"]);

/** Ce dossier est-il privé ? */
export function isPrivateBucket(bucket: string): boolean {
  return PRIVATE_BUCKETS.has(String(bucket || ""));
}

/**
 * Plafond PROPRE à un dossier (prime sur celui de la catégorie).
 * Les pièces d'identité restent limitées à 10 Mo, même s'il s'agit d'un
 * document PDF (catégorie « document » limitée à 50 Mo ailleurs).
 */
const FOLDER_MAX_BYTES: Record<string, number> = {
  "kyc-documents": UPLOAD_LIMITS.kyc.maxBytes,
};

/** Formats réellement acceptés quand le dossier est plus restrictif. */
const FOLDER_FORMATS: Record<string, string> = {
  "kyc-documents": "PDF, JPG, PNG, WEBP",
};

/** Extensions autorisées par dossier restrictif (garde-fou côté navigateur). */
const FOLDER_EXTENSIONS: Record<string, string[]> = {
  "kyc-documents": ["pdf", "jpg", "jpeg", "png", "webp", "heic"],
};

/** Extension → type MIME (indispensable pour les fichiers sans type détecté). */
const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  svg: "image/svg+xml",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  ogg: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
};

/** Extension d'un nom de fichier (minuscule, sans point). */
export function fileExtension(fileName: string): string {
  return (fileName.split(".").pop() || "").toLowerCase();
}

/**
 * Type MIME à utiliser pour la présignature R2.
 * Le serveur compare ce type à sa liste blanche : il doit donc être exact.
 */
export function contentTypeFor(file: File): string {
  const declared = (file.type || "").toLowerCase();
  if(declared==="audio/x-wav"&&fileExtension(file.name)==="wav")return "audio/wav";
  if (declared) return declared;
  return EXTENSION_MIME[fileExtension(file.name)] || "application/octet-stream";
}

/** Catégorie d'un fichier, ou `null` si le format n'est pas géré. */
export function detectUploadKind(file: File): UploadKind | null {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";

  const ext = fileExtension(file.name);
  const mime = EXTENSION_MIME[ext] || "";
  if (mime.startsWith("audio/")&&(!type||type===mime||type==="audio/x-wav"&&ext==="wav")) return "audio";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (["zip", "rar", "7z"].includes(ext)) return "archive";
  if (
    mime === "application/pdf" ||
    mime.startsWith("application/vnd.") ||
    mime === "application/msword" ||
    mime.startsWith("text/")
  ) {
    return "document";
  }
  return null;
}

/** Formate une taille en octets (« 1,4 Mo »). */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 Ko";
  const units = ["octets", "Ko", "Mo", "Go"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value.toFixed(index === 0 ? 0 : 1).replace(".", ",")} ${units[index]}`;
}

export interface UploadCheck {
  ok: boolean;
  kind?: UploadKind;
  /** Taille maximale autorisée pour ce fichier dans ce dossier. */
  maxBytes?: number;
  /** Message prêt à afficher en cas de refus. */
  error?: string;
}

/**
 * Valide un fichier AVANT tout envoi réseau : format, catégorie autorisée
 * pour le dossier et taille maximale. Le message d'erreur indique toujours
 * la limite exacte, ce qui évite les 413 opaques.
 */
export function checkUploadFile(file: File, bucket?: string): UploadCheck {
  const kinds =
    (bucket && BUCKET_KINDS[bucket]) || (["image", "document", "archive", "video"] as UploadKind[]);
  const acceptedFormats =
    (bucket && FOLDER_FORMATS[bucket]) || kinds.map((k) => UPLOAD_LIMITS[k].formats).join(" · ");

  if (!file || file.size <= 0) {
    return { ok: false, error: "Le fichier est vide : sélectionnez un fichier valide." };
  }

  // Extension autorisée pour ce dossier ? (ex. KYC : pdf/jpg/png/webp/heic)
  const allowedExtensions = bucket ? FOLDER_EXTENSIONS[bucket] : undefined;
  const extension = fileExtension(file.name);
  if (allowedExtensions && !allowedExtensions.includes(extension)) {
    return {
      ok: false,
      error: `Format « .${extension || "inconnu"} » non accepté ici. Formats acceptés : ${acceptedFormats}.`,
    };
  }

  const kind = detectUploadKind(file);
  if (!kind) {
    const ext = extension || "inconnu";
    return {
      ok: false,
      error: `Format « .${ext} » non pris en charge ici. Formats acceptés : ${acceptedFormats}.`,
    };
  }

  if (!kinds.includes(kind)) {
    return {
      ok: false,
      kind,
      error: `Un fichier ${UPLOAD_LIMITS[kind].name} n'est pas accepté dans cet espace. Formats acceptés : ${acceptedFormats}.`,
    };
  }

  // Plafond : le plus contraignant entre la catégorie et le dossier.
  const limit = UPLOAD_LIMITS[kind];
  const folderMax = bucket ? FOLDER_MAX_BYTES[bucket] : undefined;
  const maxBytes = folderMax ? Math.min(limit.maxBytes, folderMax) : limit.maxBytes;

  if (file.size > maxBytes) {
    return {
      ok: false,
      kind,
      maxBytes,
      error: `« ${file.name} » pèse ${formatBytes(file.size)} : la limite est de ${formatBytes(maxBytes)} pour ${limit.name === "image" ? "une image" : `un ${limit.name}`}.`,
    };
  }

  return { ok: true, kind, maxBytes };
}

/** Résumé lisible des limites d'un dossier (« JPG… · 10 Mo max »). */
export function uploadHintForBucket(bucket: string): string {
  const folderMax = FOLDER_MAX_BYTES[bucket];
  const folderFormats = FOLDER_FORMATS[bucket];
  if (folderMax && folderFormats) {
    return `${folderFormats} · ${formatBytes(folderMax)} max`;
  }

  const kinds = BUCKET_KINDS[bucket] || [];
  if (kinds.length === 0) return "";
  if (kinds.length === 1) {
    const limit = UPLOAD_LIMITS[kinds[0]];
    return `${limit.formats} · ${limit.label} max`;
  }
  return kinds.map((k) => `${UPLOAD_LIMITS[k].formats} (${UPLOAD_LIMITS[k].label})`).join(" · ");
}

/** Attribut `accept` pour un dossier donné. */
export function acceptForBucket(bucket: string): string {
  if (bucket === "kyc-documents") {
    return "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";
  }

  const kinds = BUCKET_KINDS[bucket] || [];
  if (kinds.length === 0) {
    return Array.from(
      new Set(Object.values(UPLOAD_LIMITS).flatMap((l) => l.accept.split(",")))
    ).join(",");
  }
  return Array.from(new Set(kinds.flatMap((k) => UPLOAD_LIMITS[k].accept.split(",")))).join(",");
}
