import { z } from "zod";
export const formats = [
  "Unique",
  "Multiple",
  "Vrai ou faux",
  "Courte",
] as const;
export const rule = z.object({
  scope: z.string().trim().min(1).max(240).default("Final"),
  format: z.enum(formats).default("Unique"),
  required: z.boolean().default(true),
  threshold: z.number().int().min(1).max(100).default(70),
  tries: z.number().int().min(0).max(100).default(0),
  minutes: z.number().int().min(0).max(600).default(0),
});
export const pedagogy = z.object({
  language: z.string().max(60).default("Français"),
  // Legacy courses remain recorded by default. Live-only programs never grant a regular course right.
  baseAvailable: z.boolean().optional(),
  offline:z.boolean().optional(),threshold:z.number().min(50).max(100).optional(),priceXof:z.number().int().nonnegative().optional(),rate:z.number().positive().optional(),seconds:z.number().int().nonnegative().optional(),
 subcategory: z.string().max(100).default(""),
  audience: z.string().max(1000).default(""),
  prerequisites: z.string().max(1000).default(""),
  certificate: z.boolean().default(true),
  rules: z.array(rule).max(200).default([]),
});
export type Rule = z.infer<typeof rule>;
export type Pedagogy = z.infer<typeof pedagogy>;
export const defaultRule = rule.parse({});
export function groupRules(ids: string[], config: Pedagogy) {
  const groups = new Map<string, { rule: Rule; ids: string[] }>();
  ids.forEach((id, i) => {
    const r = config.rules[i] || defaultRule;
    if (!groups.has(r.scope)) groups.set(r.scope, { rule: r, ids: [] });
    groups.get(r.scope)!.ids.push(id);
  });
  return [...groups.values()];
}
export function matchesAnswer(
  format: Rule["format"],
  options: { id: string; isCorrect: boolean; optionText: string }[],
  value: string,
) {
  const good = options.filter((o) => o.isCorrect);
  const normalize = (v: string) =>
    v.trim().normalize("NFC").toLocaleLowerCase("fr").replace(/\s+/g, " ");
  if (format === "Courte")
    return good.some((o) => normalize(value) === normalize(o.optionText));
  const ids = value.split(",");
  return ids.length === good.length && good.every((o) => ids.includes(o.id));
}
export function completion(done: number, total: number) {
  return !total ? 0 : done >= total ? 100 : Math.floor((100 * done) / total);
}
