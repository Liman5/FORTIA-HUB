export const CHAT_THEMES = [
  { value: "system", label: "Comme Fortia Hub" },
  { value: "paper", label: "Papier · clair" },
  { value: "ink", label: "Encre · sombre" },
  { value: "sage", label: "Sauge · doux" },
] as const;

export type ChatTheme = (typeof CHAT_THEMES)[number]["value"];

export function parseChatTheme(value: unknown): ChatTheme | undefined {
  return CHAT_THEMES.find((theme) => theme.value === value)?.value;
}

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");
}

export function matchesChatSearch(query: string, ...parts: Array<string | null | undefined>) {
  const subject = normalizeSearch(parts.filter(Boolean).join(" "));
  return normalizeSearch(query.trim()).split(/\s+/).every((word) => subject.includes(word));
}
