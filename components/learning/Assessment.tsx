"use client";
import { useState, useEffect } from "react";
import { groupRules, defaultRule } from "@/lib/data/pedagogy";
import type { LearnCourse } from "./learningModel";
import s from "./CourseLearning.module.css";
type Result = {
  score: number;
  total: number;
  percent: number;
  passed: boolean;
  count: number;
  allPassed: boolean;
  corrections: { quizId: string; isCorrect: boolean; explanation: string }[];
};
export function Assessment({
  course,
  finished,
}: {
  course: LearnCourse;
  finished: (passed: boolean) => void;
}) {
  const groups = groupRules(
    course.quiz.map((q) => q.id),
    course.policy,
  );
  const [index, select] = useState(0),
    [step, to] = useState(0),
    [started, start] = useState(false),
    [deadline, end] = useState(0),
    [remaining, tick] = useState(0);
  const [answers, set] = useState<Record<string, string>>({}),
    [result, show] = useState<Result>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const { rule, ids } = groups[index];
  const questions = course.quiz.filter((q) => ids.includes(q.id)),
    q = questions[step];
  const format = (course.policy.rules[course.quiz.indexOf(q)] || defaultRule)
    .format;
  const multi = format === "Multiple";
  function reset() {
    start(false);
    end(0);
    show(undefined);
    set({});
    warn("");
    to(0);
  }
  async function submit(begin = false) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const response = await fetch("/api/academy/quizzes/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          scope: rule.scope,
          start: begin,
          answers: begin
            ? []
            : ids.map((quizId) => ({ quizId, optionId: answers[quizId] })),
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success)
        throw Error(json.error || "Évaluation indisponible.");
      if (begin) {
        start(true);
        end(json.data.deadline);
      } else {
        end(0);
        show(json.data);
        finished(json.data.allPassed);
        window.dispatchEvent(new Event("fortia:rights"));
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      tick(Math.ceil((deadline - Date.now()) / 1000));
      if (Date.now() >= deadline) {
        clearInterval(timer);
        end(0);
        void submit(true);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [deadline]);
  return (
    <div className={s.subpanel}>
      {groups.length > 1 && (
        <select
          disabled={busy}
          aria-label="Choisir le quiz"
          value={index}
          onChange={(e) => {
            select(+e.target.value);
            reset();
          }}
        >
          {groups.map((g, i) => (
            <option key={i} value={i}>
              {g.rule.scope}
            </option>
          ))}
        </select>
      )}
      <h2>Quiz · {rule.scope}</h2>
      <p>
        {ids.length} question(s) ·{" "}
        {rule.required ? "Obligatoire" : "Facultatif"} · Seuil {rule.threshold}{" "}
        % {rule.minutes > 0 && " · " + rule.minutes + " min"}{" "}
        {rule.tries > 0 && " · " + rule.tries + " tentative(s)"}
      </p>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {result ? (
        <>
          <p className={result.passed ? s.success : s.error}>
            {result.passed ? "Quiz réussi !" : "À revoir"} · {result.score}/
            {result.total} ({result.percent} %)
          </p>
          {result.corrections.map((c, i) => (
            <p key={c.quizId}>
              {c.isCorrect ? "✓" : "×"} {questions[i]?.question}
              <br />
              {c.explanation}
            </p>
          ))}
          {(!rule.tries || result.count < rule.tries) && (
            <button className={s.secondary} onClick={reset}>
              Recommencer
            </button>
          )}
        </>
      ) : !started ? (
        <button
          disabled={busy}
          className={s.primary}
          onClick={() => submit(true)}
        >
          Commencer le quiz
        </button>
      ) : (
        <>
          <progress
            className="w-full accent-amber-500"
            value={step + 1}
            max={ids.length}
          />
          <p>
            Question {step + 1} sur {ids.length}{" "}
            {deadline > 0 && " · " + Math.max(0, remaining) + " s"}
          </p>
          <fieldset className={s.questions}>
            <legend>{q.question}</legend>
            {format === "Courte" ? (
              <input
                className="w-full border rounded-xl p-3"
                placeholder="Votre réponse"
                value={answers[q.id] || ""}
                onChange={(e) => set({ ...answers, [q.id]: e.target.value })}
              />
            ) : (
              q.options.map((o) => {
                const values = answers[q.id]?.split(",").filter(Boolean) || [],
                  checked = values.includes(o.id);
                return (
                  <label key={o.id}>
                    <input
                      type={multi ? "checkbox" : "radio"}
                      checked={checked}
                      name={q.id}
                      onChange={() =>
                        set({
                          ...answers,
                          [q.id]: multi
                            ? (checked
                                ? values.filter((v) => v !== o.id)
                                : [...values, o.id]
                              ).join(",")
                            : o.id,
                        })
                      }
                    />
                    {o.label}
                  </label>
                );
              })
            )}
          </fieldset>
          <div className={s.actions}>
            <button
              disabled={busy || !step}
              className={s.secondary}
              onClick={() => to(step - 1)}
            >
              ← Précédent
            </button>
            <button
              className={s.primary}
              disabled={busy || !answers[q.id]?.trim()}
              onClick={() => (step + 1 < ids.length ? to(step + 1) : submit())}
            >
              {step + 1 < ids.length ? "Suivant →" : "Valider mes réponses"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
