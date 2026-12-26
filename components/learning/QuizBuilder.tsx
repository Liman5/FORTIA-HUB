"use client";
import { useState } from "react";
import { formats, defaultRule, type Rule } from "@/lib/data/pedagogy";
import w from "../InstructorWorkspace.module.css";
export type Question = {
  id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
  correctAnswers?: number[];
  explanation: string;
  rule: Rule;
};
type Props = {
  items: Question[];
  change: (items: Question[]) => void;
  chapters: { title: string; lessons: { title: string }[] }[];
};
export function QuizBuilder({ items, change, chapters }: Props) {
  const [draft, set] = useState<Question>({
    question: "",
    options: ["", ""],
    correctAnswer: 0,
    correctAnswers: [0],
    rule: defaultRule,
    explanation: "",
  });
  const [editing, select] = useState(-1);
  const { rule, options } = draft;
  const scopes = [
    ...new Set([
      "Final",
      ...chapters.flatMap((c, i) => [
        "Module " + (i + 1) + " · " + c.title,
        ...c.lessons.map(
          (l, j) => "Leçon " + (i + 1) + "." + (j + 1) + " · " + l.title,
        ),
      ]),
      ...items.map((q) => q.rule.scope),
    ]),
  ];
  function patch(v: Partial<Question>) {
    set({ ...draft, ...v });
  }
  function update(v: Partial<Rule>) {
    patch({ rule: { ...rule, ...v } });
  }
  const correct = draft.correctAnswers || [draft.correctAnswer];
  return (
    <section className={w.editorGroup}>
      <h4>Quiz et évaluations</h4>
      {items.map((q, i) => (
        <div className={w.headerRow} key={i}>
          <strong>
            {q.rule.scope} · {q.question}
          </strong>
          <button
            className={w.secondary}
            onClick={() => {
              set(q);
              select(i);
            }}
          >
            Modifier
          </button>
          <button
            disabled={editing >= 0}
            onClick={() => change(items.filter((_, j) => j !== i))}
          >
            Retirer
          </button>
        </div>
      ))}
      <label>
        Évaluation
        <select
          value={rule.scope}
          onChange={(e) =>
            update({
              ...items.find((q) => q.rule.scope === e.target.value)?.rule,
              scope: e.target.value,
              format: rule.format,
            })
          }
        >
          {scopes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          Type
          <select
            value={rule.format}
            onChange={(e) => {
              const format = e.target.value as Rule["format"];
              patch({
                rule: { ...rule, format },
                options:
                  format === "Vrai ou faux"
                    ? ["Vrai", "Faux"]
                    : format === "Courte"
                      ? [""]
                      : ["", ""],
                correctAnswers: [0],
                correctAnswer: 0,
              });
            }}
          >
            {formats.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={rule.required}
            onChange={() => update({ required: !rule.required })}
          />{" "}
          Obligatoire pour l’attestation
        </label>
        {(["threshold", "tries", "minutes"] as const).map((k, i) => (
          <label key={k}>
            {["Seuil (%)", "Tentatives (0 = libre)", "Minutes (0 = libre)"][i]}
            <input
              type="number"
              min={i ? 0 : 1}
              max={i === 2 ? 600 : 100}
              value={rule[k]}
              onChange={(e) => update({ [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <label>
        Question
        <input
          value={draft.question}
          onChange={(e) => patch({ question: e.target.value })}
        />
      </label>
      <p>
        Indiquez les bonnes réponses. La réponse courte se corrige par
        comparaison exacte, sans tenir compte de la casse.
      </p>
      {options.map((o, i) => (
        <div className="flex items-center gap-2" key={i}>
          <input
            aria-label={"Bonne réponse " + (i + 1)}
            type={rule.format === "Multiple" ? "checkbox" : "radio"}
            checked={correct.includes(i)}
            onChange={() => {
              const answers =
                rule.format === "Multiple"
                  ? correct.includes(i)
                    ? correct.filter((n) => n !== i)
                    : [...correct, i]
                  : [i];
              patch({
                correctAnswers: answers,
                correctAnswer: answers[0] ?? -1,
              });
            }}
          />
          <input
            aria-label={"Réponse " + (i + 1)}
            readOnly={rule.format === "Vrai ou faux"}
            value={o}
            onChange={(e) =>
              patch({
                options: options.map((v, j) => (j === i ? e.target.value : v)),
              })
            }
          />
        </div>
      ))}
      {["Unique", "Multiple"].includes(rule.format) && options.length < 8 && (
        <button onClick={() => patch({ options: [...options, ""] })}>
          + Choix
        </button>
      )}
      <label>
        Explication après validation
        <textarea
          value={draft.explanation}
          onChange={(e) => patch({ explanation: e.target.value })}
        />
      </label>
      <button
        className={w.primary}
        disabled={
          !draft.question.trim() ||
          options.some((v) => !v.trim()) ||
          !correct.length
        }
        onClick={() => {
          const next =
            editing < 0
              ? [...items, draft]
              : items.map((v, i) => (i === editing ? draft : v));
          change(
            next.map((v) =>
              v.rule.scope === rule.scope
                ? { ...v, rule: { ...rule, format: v.rule.format } }
                : v,
            ),
          );
          select(-1);
          set({
            question: "",
            options: ["", ""],
            correctAnswer: 0,
            correctAnswers: [0],
            rule: { ...rule, format: "Unique" },
            explanation: "",
          });
        }}
      >
        {editing < 0 ? "Ajouter la question" : "Enregistrer la question"}
      </button>
    </section>
  );
}
