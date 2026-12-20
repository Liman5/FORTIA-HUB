"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Award, BookOpen, Check, CheckCircle2, ChevronDown, CircleAlert, ClipboardCheck, Download, FileText, Film, HelpCircle, Loader2, LockKeyhole, Play, RotateCcw } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { courseLearnHref } from "@/lib/data/courseLearnLink";
import { deleteLessonOffline, isLessonOffline, loadOfflineVideoUrl, saveLessonOffline, type LoadedOfflineVideo } from "@/lib/services/offlineVideo";
import type { Certificate } from "@/lib/types";
import { resolveInitialLesson, type LearnCourse, type LearnLesson, type LearnProgress, type LearnQuizResult } from "./learningModel";
import { lessonMediaNotice } from "@/lib/data/lessonMediaStatus";
import styles from "./CourseLearning.module.css";

interface MediaResult { url: string; kind: "video" | "pdf" | "youtube"; offline: boolean; }
interface Eligibility { eligible: boolean; reasons: string[]; }
interface Correction { quizId: string; correctOptionIndex: number; explanation: string; isCorrect: boolean; }
interface QuizAttempt extends LearnQuizResult { corrections: Correction[]; }

class LessonRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new LessonRequestError(result?.error || "Service temporairement indisponible.", response.status, result?.code);
  return result as T;
}
function json(payload: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
}
const mediaPath = (lessonId: string) => "/api/academy/lessons/media/" + encodeURIComponent(lessonId);

export function CourseLearningPage({
  accountId, course, initialLessonId, progress,
}: {
  accountId: string;
  course: LearnCourse;
  initialLessonId: string;
  progress: LearnProgress;
}) {
  const { refreshPlatformData } = useAppStore();
  const lessons = useMemo(() => course.chapters.flatMap((chapter) => chapter.lessons), [course.chapters]);
  const storageKey = "fortia_learn_last:" + accountId + ":" + course.id;
  const [done, setDone] = useState(() => new Set(progress.completedLessonIds));
  const [lessonId, setLessonId] = useState(() => resolveInitialLesson(lessons, initialLessonId, "", progress.completedLessonIds));
  const [tab, setTab] = useState<"lesson" | "quiz" | "certificate">("lesson");
  const [bestQuiz, setBestQuiz] = useState(progress.bestQuiz);
  const [certificate, setCertificate] = useState(progress.certificate);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState("");
  const [eligibilityRetry, setEligibilityRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [alertText, setAlertText] = useState("");
  const [displayedMedia, setMedia] = useState<(MediaResult & { lessonId: string }) | null>(null);
  const [mediaError, setMediaError] = useState<ReturnType<typeof lessonMediaNotice> | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [retryMedia, setRetryMedia] = useState(0);
  const [offlineReady, setOfflineReady] = useState(false);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineError, setOfflineError] = useState("");
  const [offlineCode, setOfflineCode] = useState("");
  const [offlinePercent, setOfflinePercent] = useState<number | null>(null);
  const [offlineVideo, setOfflineVideo] = useState<LoadedOfflineVideo | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [quizIndex, setQuizIndex] = useState(0);
  const [attempt, setAttempt] = useState<QuizAttempt | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const lessonTop = useRef<HTMLElement>(null);
  const selectedLesson = lessons.find((item) => item.id === lessonId);
  const media = displayedMedia?.lessonId === lessonId ? displayedMedia : null;
  const lessonNumber = selectedLesson ? lessons.findIndex((item) => item.id === selectedLesson.id) : -1;
  const completed = lessons.filter((item) => done.has(item.id)).length;
  const percent = lessons.length ? Math.round(100 * completed / lessons.length) : 0;
  const detailsHref = "/course/" + encodeURIComponent(course.slug || course.id);
  const quizPassed = Boolean(bestQuiz?.passed && bestQuiz.total >= course.quiz.length);
  const [openChapters, setOpenChapters] = useState<Set<string>>(() => {
    const first = course.chapters.find((chapter) => chapter.lessons.some((lesson) => lesson.id === lessonId));
    return new Set(first ? [first.id] : []);
  });

  // A shared lesson URL takes precedence over this device's last viewed lesson.
  useEffect(() => {
    let saved = "";
    try { saved = window.localStorage.getItem(storageKey) || ""; } catch { /* Optional preference. */ }
    const next = resolveInitialLesson(lessons, initialLessonId, saved, progress.completedLessonIds);
    setLessonId(next);
    const chapterId = course.chapters.find((chapter) => chapter.lessons.some((item) => item.id === next))?.id;
    if (chapterId) setOpenChapters((old) => new Set(old).add(chapterId));
  }, [course.chapters, initialLessonId, lessons, progress.completedLessonIds, storageKey]);

  function choose(lesson: LearnLesson) {
    setLessonId(lesson.id);
    setTab("lesson");
    setAlertText("");
    const chapterId = course.chapters.find((chapter) => chapter.lessons.some((item) => item.id === lesson.id))?.id;
    if (chapterId) setOpenChapters((old) => new Set(old).add(chapterId));
    try { window.localStorage.setItem(storageKey, lesson.id); } catch { /* Optional preference. */ }
    window.history.replaceState(window.history.state, "", courseLearnHref(course, lesson.id));
    requestAnimationFrame(() => {
      lessonTop.current?.scrollIntoView({ block: "start", behavior: "instant" });
      lessonTop.current?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    setMedia(null); setMediaError(null); setMediaLoading(false);
    if (!selectedLesson?.hasMedia || tab !== "lesson") return;
    setMediaLoading(true);
    const kind = selectedLesson.kind === "pdf" ? "pdf" : "video";
    const timeout = setTimeout(() => {
      controller.abort();
      setMediaError(lessonMediaNotice(kind, 504));
      setMediaLoading(false);
    }, 14_000);
    api<MediaResult>(mediaPath(selectedLesson.id), { signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) setMedia({ ...response, lessonId: selectedLesson.id }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setMediaError(lessonMediaNotice(selectedLesson.kind === "pdf" ? "pdf" : "video", error instanceof LessonRequestError ? error.status : 503, error instanceof LessonRequestError ? error.code : undefined)); })
      .finally(() => { clearTimeout(timeout); if (!controller.signal.aborted) setMediaLoading(false); });
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [selectedLesson, retryMedia, tab]);

  useEffect(() => {
    let active = true;
    setOfflineReady(false); setOfflineCode(""); setOfflineError(""); setOfflineVideo(null);
    if (selectedLesson?.kind === "video") {
      isLessonOffline(accountId, course.id, selectedLesson.id)
        .then((exists) => { if (active) setOfflineReady(exists); })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [accountId, course.id, selectedLesson]);

  useEffect(() => () => { offlineVideo?.revoke(); }, [offlineVideo]);

  useEffect(() => {
    if (tab !== "certificate" || certificate) return;
    const controller = new AbortController();
    setEligibility(null); setEligibilityError("");
    api<{ data: Eligibility }>("/api/academy/certificates/eligibility?courseId=" + encodeURIComponent(course.id), { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setEligibility(data); })
      .catch((error: Error) => { if (!controller.signal.aborted) setEligibilityError(error.message); });
    return () => controller.abort();
  }, [tab, certificate, course.id, eligibilityRetry]);

  async function changeCompletion() {
    if (!selectedLesson || busy || (selectedLesson.kind === "quiz" && !quizPassed && !done.has(selectedLesson.id))) return;
    const isDone = !done.has(selectedLesson.id);
    const id = selectedLesson.id;
    setBusy(true); setAlertText("");
    try {
      await api("/api/academy/lessons/progress", json({ courseId: course.id, lessonId: id, completed: isDone }));
      setDone((old) => { const next = new Set(old); if (isDone) next.add(id); else next.delete(id); return next; });
      void refreshPlatformData().catch(() => {});
    } catch (error) {
      setAlertText((error as Error).message);
    } finally { setBusy(false); }
  }

  async function gradeQuiz() {
    if (busy || course.quiz.some((question) => !answers[question.id])) return;
    setBusy(true); setAlertText("");
    try {
      const { data } = await api<{ data: QuizAttempt }>("/api/academy/quizzes/attempt", json({
        courseId: course.id,
        answers: course.quiz.map((item) => ({ quizId: item.id, optionId: answers[item.id] })),
      }));
      setAttempt(data);
      setBestQuiz((previous) => !previous || data.percent >= previous.percent ? data : previous);
    } catch (error) { setAlertText((error as Error).message); }
    finally { setBusy(false); }
  }

  async function issueCertificate() {
    if (!eligibility?.eligible || !confirmed || busy) return;
    setBusy(true); setAlertText("");
    try {
      const result = await api<{ certificate: Certificate }>("/api/academy/certificates/issue", json({ courseId: course.id }));
      if (!result.certificate?.id) throw new Error("Aucune attestation n’a été renvoyée.");
      setCertificate(result.certificate);
      void refreshPlatformData().catch(() => {});
    } catch (error) { setAlertText((error as Error).message); }
    finally { setBusy(false); }
  }

  async function downloadCertificate() {
    if (!certificate) return;
    setAlertText("");
    try {
      const { generatePDFCertificate } = await import("@/utils/pdfGenerator");
      await generatePDFCertificate(certificate);
    } catch { setAlertText("Le téléchargement de l’attestation a échoué."); }
  }

  async function downloadOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true); setOfflineError(""); setOfflinePercent(0);
    try {
      const result = await api<MediaResult>(mediaPath(selectedLesson.id), json({ code: selectedLesson.videoProtected ? offlineCode.trim() : undefined }));
      if (!result.offline || result.kind !== "video") throw new Error("Cette vidéo ne peut pas être téléchargée.");
      await saveLessonOffline({
        userId: accountId, courseId: course.id, lessonId: selectedLesson.id, videoUrl: result.url,
        videoProtected: selectedLesson.videoProtected,
        code: selectedLesson.videoProtected ? offlineCode.trim() : undefined,
        onProgress: setOfflinePercent,
      });
      setOfflineReady(true);
    } catch (error) { setOfflineError((error as Error).message); }
    finally { setOfflineBusy(false); setOfflinePercent(null); }
  }

  async function playOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true); setOfflineError("");
    try {
      const copy = await loadOfflineVideoUrl(accountId, course.id, selectedLesson.id, selectedLesson.videoProtected ? offlineCode.trim() : undefined);
      if (!copy) throw new Error("Aucune copie disponible sur cet appareil.");
      setOfflineVideo(copy);
    } catch (error) { setOfflineError((error as Error).message); }
    finally { setOfflineBusy(false); }
  }

  async function removeOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true); setOfflineError("");
    try {
      await deleteLessonOffline(accountId, course.id, selectedLesson.id);
      setOfflineVideo(null); setOfflineReady(false); setOfflineCode("");
    } catch { setOfflineError("Impossible de retirer cette copie locale."); }
    finally { setOfflineBusy(false); }
  }

  function openTab(next: "lesson" | "quiz" | "certificate") {
    setTab(next); setAlertText("");
  }

  const mediaLoadingLabel = "Chargement du support…";
  const question = course.quiz[quizIndex];

  return (
    <div className={styles.page}>
      <header className={styles.masthead}>
        <div className={styles.frame}>
          <nav className={styles.backLinks} aria-label="Quitter le lecteur">
            <Link href={detailsHref}><ArrowLeft size={17} aria-hidden="true" /> Fiche formation</Link>
            <Link href="/library"><BookOpen size={17} aria-hidden="true" /> Ma bibliothèque</Link>
            <a href="#programme-formation"><ChevronDown size={17} aria-hidden="true" /> Programme</a>
          </nav>
          <p className={styles.eyebrow}>{course.category || "Académie Fortia Hub"}</p>
          <h1>{course.title}</h1>
          {course.instructor && !course.instructor.includes("@") && <p className={styles.byline}>Avec {course.instructor}</p>}
        </div>
      </header>

      <div className={styles.layout}>
        <section className={styles.workspace} ref={lessonTop} tabIndex={-1} aria-label="Espace d’apprentissage">
          <div className={styles.tabs} role="group" aria-label="Sections de la formation">
            <button type="button" aria-pressed={tab === "lesson"} onClick={() => openTab("lesson")}><Play size={16} aria-hidden="true" /> Leçon</button>
            {course.quiz.length > 0 && <button type="button" aria-pressed={tab === "quiz"} onClick={() => openTab("quiz")}><ClipboardCheck size={16} aria-hidden="true" /> Quiz</button>}
            <button type="button" aria-pressed={tab === "certificate"} onClick={() => openTab("certificate")}><Award size={17} aria-hidden="true" /> Attestation</button>
          </div>
          {alertText && <p className={styles.error} role="alert"><CircleAlert size={17} aria-hidden="true" /> {alertText}</p>}

          {tab === "lesson" && (selectedLesson ? (
            <>
              <div className={styles.lessonHeading}>
                <span className={styles.eyebrow}>Leçon {lessonNumber + 1} sur {lessons.length}{selectedLesson.duration ? " · " + selectedLesson.duration : ""}</span>
                <h2>{selectedLesson.title}</h2>
              </div>

              {selectedLesson.hasMedia ? (
                <div className={selectedLesson.kind === "pdf" ? styles.docMedia : styles.media}>
                  {mediaLoading && <p role="status"><Loader2 size={18} className="motion-safe:animate-spin" aria-hidden="true" /> {mediaLoadingLabel}</p>}
                  {mediaError && !offlineVideo && <div role="alert" className={styles.mediaError}>
                    <CircleAlert size={22} aria-hidden="true" />
                    <div><strong>{mediaError.title}</strong><p>{mediaError.detail}</p></div>
                    {mediaError.retry && <button type="button" className={styles.secondary} onClick={() => setRetryMedia((count) => count + 1)}><RotateCcw size={16} aria-hidden="true" /> Réessayer</button>}
                  </div>}
                  {(offlineVideo || media?.kind === "video") && !(!offlineVideo && mediaError) && (
                    <video key={offlineVideo?.url || media?.url} controls playsInline preload="metadata" controlsList="nodownload" src={offlineVideo?.url || media?.url} aria-label={selectedLesson.title} onError={() => { if (offlineVideo) { setOfflineVideo(null); setOfflineError("La copie locale ne peut pas être lue."); } setMediaError(lessonMediaNotice("video", 503)); }} />
                  )}
                  {media?.kind === "youtube" && <iframe key={media.url} src={media.url} title={selectedLesson.title} allow="fullscreen; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
                  {media?.kind === "pdf" && <>
                    <iframe key={media.url} src={media.url} title={"Support PDF : " + selectedLesson.title} sandbox="" referrerPolicy="no-referrer" />
                    <a className={styles.secondary} href={media.url} target="_blank" rel="noopener noreferrer"><FileText size={16} aria-hidden="true" /> Ouvrir le PDF dans un autre onglet</a>
                  </>}
                </div>
              ) : selectedLesson.kind === "article" && selectedLesson.content ? (
                <div className={styles.article}>{selectedLesson.content}</div>
              ) : selectedLesson.kind === "quiz" && course.quiz.length > 0 ? (
                <div className={styles.empty}>
                  <ClipboardCheck size={31} aria-hidden="true" />
                  <p>Cette leçon s’appuie sur le quiz de la formation.</p>
                  <button type="button" className={styles.primary} onClick={() => openTab("quiz")}>{quizPassed ? "Revoir le quiz" : "Ouvrir le quiz"}</button>
                </div>
              ) : (
                <div className={styles.empty}><FileText size={30} aria-hidden="true" /><p>{selectedLesson.kind === "video" ? "Vidéo indisponible : le formateur n’a pas encore ajouté de vidéo à cette leçon." : "Le support de cette leçon n’est pas disponible pour le moment."}</p></div>
              )}

              {selectedLesson.kind === "video" && (media?.offline || offlineReady) && (
                <details className={styles.offline}>
                  <summary><Download size={17} aria-hidden="true" /> Copie hors connexion <ChevronDown size={17} aria-hidden="true" /></summary>
                  <div className={styles.offlineBody}>
                    <p>La vidéo est enregistrée sur cet appareil. Les téléchargements restent soumis aux droits de la formation.</p>
                    {selectedLesson.videoProtected && <label>Code fourni par le formateur
                      <input type="password" value={offlineCode} onChange={(event) => setOfflineCode(event.target.value)} autoComplete="off" maxLength={200} />
                    </label>}
                    {offlineError && <p role="alert" className={styles.error}>{offlineError}</p>}
                    {offlinePercent !== null && <progress value={offlinePercent} max={100} aria-label="Progression du téléchargement" />}
                    <div className={styles.actions}>
                      {offlineReady ? <>
                        <button type="button" className={styles.secondary} disabled={offlineBusy} onClick={playOffline}><Play size={16} aria-hidden="true" /> Lire la copie</button>
                        <button type="button" className={styles.secondary} disabled={offlineBusy} onClick={removeOffline}>Retirer la copie</button>
                      </> : <button type="button" className={styles.secondary} disabled={offlineBusy || !media?.offline} onClick={downloadOffline}><Download size={16} aria-hidden="true" /> Enregistrer la vidéo</button>}
                    </div>
                  </div>
                </details>
              )}

              <div className={styles.lessonActions}>
                <button type="button" className={styles.secondary} disabled={lessonNumber < 1 || busy || offlineBusy} onClick={() => choose(lessons[lessonNumber - 1])}><ArrowLeft size={16} aria-hidden="true" /> Précédente</button>
                <button type="button" className={styles.completion} data-completed={done.has(selectedLesson.id)} disabled={busy || (selectedLesson.kind === "quiz" && !quizPassed && !done.has(selectedLesson.id))} onClick={changeCompletion}>
                  <CheckCircle2 size={17} aria-hidden="true" /> {done.has(selectedLesson.id) ? "Terminée · annuler" : "Marquer terminée"}
                </button>
                <button type="button" className={styles.secondary} disabled={lessonNumber >= lessons.length - 1 || busy || offlineBusy} onClick={() => choose(lessons[lessonNumber + 1])}>Suivante <ArrowRight size={16} aria-hidden="true" /></button>
              </div>
              {selectedLesson.kind === "quiz" && !quizPassed && !done.has(selectedLesson.id) && <p className={styles.hint}>Validez le quiz avant de terminer cette leçon.</p>}
            </>
          ) : (
            <div className={styles.empty}><BookOpen size={34} aria-hidden="true" /><h2>Le programme est en préparation</h2><p>Aucune leçon publiée n’est disponible ici pour le moment.</p></div>
          ))}

          {tab === "quiz" && question && (
            <div className={styles.subpanel}>
              <p className={styles.eyebrow}>Évaluation · {course.quiz.length} question{course.quiz.length > 1 ? "s" : ""}</p>
              <h2>Quiz de la formation</h2>
              {bestQuiz && <p className={styles.hint}>Meilleur résultat enregistré : {bestQuiz.score}/{bestQuiz.total} ({bestQuiz.percent} %){quizPassed ? " · validé" : ""}.</p>}
              {attempt ? <div role="status">
                <p className={attempt.passed ? styles.success : styles.error}>{attempt.passed ? "Quiz validé" : "Quiz non validé"} : {attempt.score}/{attempt.total} ({attempt.percent} %). {!attempt.passed && "Il faut atteindre 70 %."}</p>
                <div className={styles.corrections}>
                  {course.quiz.map((item) => {
                    const correction = attempt.corrections.find((row) => row.quizId === item.id);
                    if (!correction) return null;
                    return <details key={item.id}><summary>{item.question}</summary>
                      <p>{correction.isCorrect ? "Réponse correcte." : "Bonne réponse : " + (item.options[correction.correctOptionIndex]?.label ?? "")}</p>
                      {correction.explanation && <p>{correction.explanation}</p>}
                    </details>;
                  })}
                </div>
                <div className={styles.actions}>
                  <button type="button" className={styles.secondary} onClick={() => { setAttempt(null); setAnswers({}); setQuizIndex(0); }}><RotateCcw size={16} aria-hidden="true" /> Refaire le quiz</button>
                  {attempt.passed && <button type="button" className={styles.primary} onClick={() => openTab("lesson")}>Retour à la leçon</button>}
                </div>
              </div> : <>
                <fieldset className={styles.questions}>
                  <legend><small>Question {quizIndex + 1} sur {course.quiz.length}</small>{question.question}</legend>
                  {question.options.map((option) => <label key={option.id}>
                    <input type="radio" name={"quiz-" + question.id} value={option.id} checked={answers[question.id] === option.id} onChange={() => setAnswers((old) => ({ ...old, [question.id]: option.id }))} />
                    {option.label}
                  </label>)}
                </fieldset>
                <div className={styles.actions}>
                  <button className={styles.secondary} type="button" onClick={() => setQuizIndex((i) => i - 1)} disabled={quizIndex === 0 || busy}><ArrowLeft size={16} aria-hidden="true" /> Précédente</button>
                  {quizIndex < course.quiz.length - 1
                    ? <button className={styles.primary} type="button" onClick={() => setQuizIndex((i) => i + 1)} disabled={!answers[question.id]}>Suivante <ArrowRight size={16} aria-hidden="true" /></button>
                    : <button className={styles.primary} type="button" onClick={gradeQuiz} disabled={busy || course.quiz.some((item) => !answers[item.id])}>{busy ? "Vérification…" : "Valider mes réponses"}</button>}
                </div>
              </>}
            </div>
          )}

          {tab === "certificate" && (
            <div className={styles.subpanel}>
              <p className={styles.eyebrow}>Attestation officielle</p>
              <h2>Votre attestation</h2>
              {certificate ? <>
                <div className={styles.certificate}>
                  <Award size={32} aria-hidden="true" />
                  <strong>{certificate.courseTitle}</strong>
                  <span>{certificate.studentName} · {certificate.grade}</span>
                  <small>{certificate.id} · {certificate.issueDate}</small>
                </div>
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={downloadCertificate}><Download size={17} aria-hidden="true" /> Télécharger le PDF</button></div>
              </> : eligibilityError ? (
                <><p className={styles.error} role="alert">{eligibilityError}</p><button type="button" className={styles.secondary} onClick={() => setEligibilityRetry((count) => count + 1)}>Réessayer</button></>
              ) : !eligibility ? (
                <p className={styles.hint} role="status">Vérification de votre admissibilité…</p>
              ) : !eligibility.eligible ? (
                <div className={styles.locked}><LockKeyhole size={19} aria-hidden="true" /><div><strong>Conditions à remplir</strong><ul>{eligibility.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div></div>
              ) : (
                <div className={styles.claim}>
                  <p className={styles.success}><CheckCircle2 size={17} aria-hidden="true" /> Les conditions de réussite sont remplies.</p>
                  <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> Je confirme avoir suivi la formation personnellement.</label>
                  <button type="button" className={styles.primary} disabled={!confirmed || busy} onClick={issueCertificate}><Award size={17} aria-hidden="true" /> {busy ? "Vérification…" : "Obtenir mon attestation"}</button>
                </div>
              )}
            </div>
          )}
        </section>

        <aside id="programme-formation" className={styles.syllabus} aria-label="Programme et progression">
          <div className={styles.progressHeading}>
            <div><p className={styles.eyebrow}>Votre parcours</p><h2>Programme</h2></div>
            <span>{percent} %</span>
          </div>
          <progress value={completed} max={Math.max(lessons.length, 1)} aria-label="Progression de la formation" />
          <p className={styles.hint}>{completed} leçon{completed === 1 ? "" : "s"} terminée{completed === 1 ? "" : "s"} sur {lessons.length}.</p>
          <div className={styles.chapters}>
            {course.chapters.map((chapter, index) => {
              const open = openChapters.has(chapter.id);
              return (
                <div key={chapter.id} className={styles.chapter}>
                  <button type="button" className={styles.chapterButton} aria-expanded={open} aria-controls={"lessons-" + chapter.id} onClick={() => setOpenChapters((old) => { const next = new Set(old); if (open) next.delete(chapter.id); else next.add(chapter.id); return next; })}>
                    <span className={styles.chapterNumber}>{index + 1}</span>
                    <span>{chapter.title}</span><ChevronDown size={17} aria-hidden="true" />
                  </button>
                  {open && <ul id={"lessons-" + chapter.id}>
                    {chapter.lessons.map((lesson) => {
                      const Icon = done.has(lesson.id) ? Check : lesson.kind === "video" ? Film : lesson.kind === "quiz" ? HelpCircle : FileText;
                      return <li key={lesson.id}>
                        <button type="button" aria-current={lesson.id === lessonId ? "step" : undefined} disabled={busy || offlineBusy} onClick={() => choose(lesson)}>
                          <Icon size={16} aria-hidden="true" />
                          <span>{lesson.title}</span>
                          {done.has(lesson.id) ? <small>Terminée</small> : lesson.duration ? <small>{lesson.duration}</small> : null}
                        </button>
                      </li>;
                    })}
                    {chapter.lessons.length === 0 && <li className={styles.noLessons}>Aucune leçon dans ce chapitre.</li>}
                  </ul>}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
