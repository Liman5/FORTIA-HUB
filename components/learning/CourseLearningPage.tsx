"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ClipboardCheck,
  MessageCircle,
  Download,
  FileText,
  Film,
  HelpCircle,
  Loader2,
  LockKeyhole,
  Play,
  RotateCcw,
} from "lucide-react";

import { PurchaseDisputeLink } from "./PurchaseDisputeLink";
import { courseLearnHref } from "@/lib/data/courseLearnLink";
import {
  deleteLessonOffline,
  isLessonOffline,
  loadOfflineVideoUrl,
  saveLessonOffline,
  type LoadedOfflineVideo,
} from "@/lib/services/offlineVideo";
import {requestNativeCapture,type CaptureLease} from "@/lib/services/nativeCapture";
import { activeOfflineOwner, OFFLINE_LEASE_EVENT } from "@/lib/services/offlineSession";
import type { Certificate } from "@/lib/types";
import {
  resolveInitialLesson,
  type LearnCourse,
  type LearnLesson,
  type LearnProgress,
} from "./learningModel";
import { lessonMediaNotice } from "@/lib/data/lessonMediaStatus";
import styles from "./CourseLearning.module.css";

interface MediaResult {
  url: string;
  kind: "audio" | "video" | "pdf" | "youtube";
  offline: boolean;
}
interface Eligibility {
  eligible: boolean;
  reasons: string[];
}
import { Playback, PdfReader } from "./Readers";
import { Assessment } from "./Assessment";
import { ContactInstructorButton } from "@/components/messaging/ContactInstructorButton";

class LessonRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success)
    throw new LessonRequestError(
      result?.error || "Service temporairement indisponible.",
      response.status,
      result?.code,
    );
  return result as T;
}
function json(payload: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}
const mediaPath = (lessonId: string) =>
  "/api/academy/lessons/media/" + encodeURIComponent(lessonId);

type CourseLearningProps={
  accountId:string;
  course:LearnCourse;
  initialLessonId:string;
  progress:LearnProgress;
  nativeCaptureRequired?:boolean;
};

export function CourseLearningPage(props:CourseLearningProps){
  // Native identity is bound by the dynamic server page before hydration;
  // web and PWA readers keep their normal rendering.
  return props.nativeCaptureRequired?<ProtectedAndroidCourse {...props}/>:<CourseLearningContent {...props}/>;
}

function ProtectedAndroidCourse(props:CourseLearningProps){
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    let lease:CaptureLease|undefined;
    setReady(false);setError("");
    void requestNativeCapture(true).then(acquired=>{
      if(!active){acquired.release();return;}
      lease=acquired;setReady(true);
    }).catch(failure=>{if(active)setError(failure instanceof Error?failure.message:"Protection de capture indisponible.");});
    return()=>{active=false;lease?.release();};
  },[attempt]);
  if(ready)return <CourseLearningContent {...props}/>;
  return <div className={styles.page}><header className={styles.masthead}><div className={styles.frame}>
    <a href="/library" className={styles.secondary}>Retour à ma bibliothèque</a>
    <h1>Lecteur protégé</h1><p role={error?"alert":"status"}>{error||"Activation de la protection contre les captures d’écran."}</p>
    {error&&<button className={styles.secondary} type="button" onClick={()=>setAttempt(n=>n+1)}>Réessayer</button>}
  </div></header></div>;
}

function CourseLearningContent({
  accountId,
  course,
  initialLessonId,
  progress,
}: CourseLearningProps) {
  const lessons = useMemo(
    () => course.chapters.flatMap((chapter) => chapter.lessons),
    [course.chapters],
  );
  const storageKey = "fortia_learn_last:" + accountId + ":" + course.id;
  const [done, setDone] = useState(() => new Set(progress.completedLessonIds));
  const [lessonId, setLessonId] = useState(() =>
    resolveInitialLesson(
      lessons,
      initialLessonId,
      "",
      progress.completedLessonIds,
    ),
  );
  const [tab, setTab] = useState<
    "lesson" | "quiz" | "certificate" | "documents" | "discussion"
  >("lesson");
  const [quizPassed, setPassed] = useState(!!progress.bestQuiz?.passed);
  const [evidence, setEvidence] = useState<{
    position: number;
    total: number;
    elapsed: number;
    id: string;
  }>();
  const opened = useRef(0);
  const [restored, restore] = useState(false);
  function finish(position: number, total: number) {
    if (!evidence || evidence.id !== lessonId)
      setEvidence({
        position,
        total,
        id: lessonId,
        elapsed: Math.max(1, (Date.now() - opened.current) / 1000),
      });
  }
  const [certificate, setCertificate] = useState(progress.certificate);
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState("");
  const [eligibilityRetry, setEligibilityRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [alertText, setAlertText] = useState("");
  const [displayedMedia, setMedia] = useState<
    (MediaResult & { lessonId: string }) | null
  >(null);
  const [mediaError, setMediaError] = useState<ReturnType<
    typeof lessonMediaNotice
  > | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [retryMedia, setRetryMedia] = useState(0);
  const [offlineReady, setOfflineReady] = useState(false);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineError, setOfflineError] = useState("");
  const [offlineCode, setOfflineCode] = useState("");
  const [offlinePercent, setOfflinePercent] = useState<number | null>(null);
  const [offlineVideo, setOfflineVideo] = useState<LoadedOfflineVideo | null>(
    null,
  );
  const [confirmed, setConfirmed] = useState(false);
  const lessonTop = useRef<HTMLElement>(null);
  const selectedLesson = lessons.find((item) => item.id === lessonId);
  const media = displayedMedia?.lessonId === lessonId ? displayedMedia : null;
  const lessonNumber = selectedLesson
    ? lessons.findIndex((item) => item.id === selectedLesson.id)
    : -1;
  const completed = lessons.filter((item) => done.has(item.id)).length;
  const percent = lessons.length
    ? Math.min(
        course.quiz.some(
          (_, i) => course.policy.rules[i]?.required !== false,
        ) && !quizPassed
          ? 99
          : 100,
        Math.floor((100 * completed) / lessons.length),
      )
    : 0;
  const detailsHref = "/course/" + encodeURIComponent(course.slug || course.id);
  useEffect(() => {
    opened.current = Date.now();
    setEvidence(undefined);
    if (!restored || tab !== "lesson" || !selectedLesson) return;
    try {
      localStorage.setItem(storageKey, lessonId);
      localStorage.setItem(storageKey + ":title", selectedLesson.title);
    } catch {
      /* Optional */
    }
    const text = selectedLesson.kind === "article" && selectedLesson.content;
    if (text || media?.kind === "youtube") {
      const timer = setTimeout(
        () =>
          setEvidence({
            position: 1,
            total: 1,
            id: lessonId,
            elapsed: (Date.now() - opened.current) / 1000,
          }),
        text ? Math.min(60000, Math.max(4000, text.length * 25)) : 60000,
      );
      return () => clearTimeout(timer);
    }
  }, [lessonId, tab, media?.kind, restored]);
  const ready =
    evidence?.id === lessonId ||
    (selectedLesson?.kind === "quiz" && quizPassed);
  const [openChapters, setOpenChapters] = useState<Set<string>>(() => {
    const first = course.chapters.find((chapter) =>
      chapter.lessons.some((lesson) => lesson.id === lessonId),
    );
    return new Set(first ? [first.id] : []);
  });

  // A shared lesson URL takes precedence over this device's last viewed lesson.
  useEffect(() => {
    let saved = "";
    try {
      saved = window.localStorage.getItem(storageKey) || "";
    } catch {
      /* Optional preference. */
    }
    try{for(const [id,value] of Object.entries(course.positions||{})){
 const k=storageKey+":"+id;
 if(value.at>Number(localStorage.getItem(k+":at")||0)){localStorage.setItem(k,String(value.position));localStorage.setItem(k+":watched",String(value.watched));localStorage.setItem(k+":at",String(value.at))}
 }
 if(course.last&&(course.positions?.[course.last]?.at||0)>Number(localStorage.getItem(storageKey+":"+saved+":at")||0))saved=course.last
 }catch{}
 const next = resolveInitialLesson(
      lessons,
      initialLessonId,
      saved,
      progress.completedLessonIds,
    );
    restore(true);
    setLessonId(next);
    const chapterId = course.chapters.find((chapter) =>
      chapter.lessons.some((item) => item.id === next),
    )?.id;
    if (chapterId) setOpenChapters((old) => new Set(old).add(chapterId));
  }, [
    course.chapters,
    initialLessonId,
    lessons,
    progress.completedLessonIds,
    storageKey,
  ]);

  function choose(lesson: LearnLesson) {
    setLessonId(lesson.id);
    setTab("lesson");
    setAlertText("");
    const chapterId = course.chapters.find((chapter) =>
      chapter.lessons.some((item) => item.id === lesson.id),
    )?.id;
    if (chapterId) setOpenChapters((old) => new Set(old).add(chapterId));
    try {
      window.localStorage.setItem(storageKey, lesson.id);
    } catch {
      /* Optional preference. */
    }
    window.history.replaceState(
      window.history.state,
      "",
      courseLearnHref(course, lesson.id),
    );
    requestAnimationFrame(() => {
      lessonTop.current?.scrollIntoView({
        block: "start",
        behavior: "instant",
      });
      lessonTop.current?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    setMedia(null);
    setMediaError(null);
    setMediaLoading(false);
    if (!selectedLesson?.hasMedia || tab !== "lesson") return;
    setMediaLoading(true);
    const kind = selectedLesson.kind === "pdf" ? "pdf" : "video";
    const timeout = setTimeout(() => {
      controller.abort();
      setMediaError(lessonMediaNotice(kind, 504));
      setMediaLoading(false);
    }, 14_000);
    api<MediaResult>(mediaPath(selectedLesson.id), {
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted)
          setMedia({ ...response, lessonId: selectedLesson.id });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setMediaError(
            lessonMediaNotice(
              selectedLesson.kind === "pdf" ? "pdf" : "video",
              error instanceof LessonRequestError ? error.status : 503,
              error instanceof LessonRequestError ? error.code : undefined,
            ),
          );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!controller.signal.aborted) setMediaLoading(false);
      });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [selectedLesson, retryMedia, tab]);

  useEffect(() => {
    let active = true;
    setOfflineReady(false);
    setOfflineCode("");
    setOfflineError("");
    setOfflineVideo(null);
    if (selectedLesson&&["audio","video","pdf"].includes(selectedLesson.kind)) {
      isLessonOffline(accountId, course.id, selectedLesson.id)
        .then((exists) => {
          if (active) setOfflineReady(exists);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [accountId, course.id, selectedLesson]);

  useEffect(
    () => () => {
      offlineVideo?.revoke();
    },
    [offlineVideo],
  );
  useEffect(()=>{
    if(!offlineVideo)return;
    const guard=()=>{if(activeOfflineOwner()!==accountId||Date.now()>offlineVideo.expiresAt){offlineVideo.revoke();setOfflineVideo(null);}};
    guard();
    const timer=window.setInterval(guard,1000);
    window.addEventListener("storage",guard);
    window.addEventListener(OFFLINE_LEASE_EVENT,guard);
    return ()=>{window.clearInterval(timer);window.removeEventListener("storage",guard);window.removeEventListener(OFFLINE_LEASE_EVENT,guard);};
  },[offlineVideo,accountId]);

  useEffect(() => {
    if (tab !== "certificate" || certificate) return;
    const controller = new AbortController();
    setEligibility(null);
    setEligibilityError("");
    api<{ data: Eligibility }>(
      "/api/academy/certificates/eligibility?courseId=" +
        encodeURIComponent(course.id),
      { signal: controller.signal },
    )
      .then(({ data }) => {
        if (!controller.signal.aborted) setEligibility(data);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setEligibilityError(error.message);
      });
    return () => controller.abort();
  }, [tab, certificate, course.id, eligibilityRetry]);

  useEffect(() => {
    const sync = async () => {
      if (!navigator.onLine) return;
      for (const item of lessons) {
        const key = storageKey + ":pending:" + item.id;
        try {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          await api(
            "/api/academy/lessons/progress",
            json({
              accountId,
              courseId: course.id,
              lessonId: item.id,
              completed: true,
              evidence: JSON.parse(raw),
            }),
          );
          localStorage.removeItem(key);
          setDone((old) => new Set(old).add(item.id));
          window.dispatchEvent(new Event("fortia:rights"));
        } catch {
          setAlertText(
            "Une validation reste à synchroniser. Vérifiez votre connexion et vos droits.",
          );
        }
      }
    };
    void sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [storageKey, lessons, course.id, accountId]);
  async function changeCompletion() {
    if (
      !selectedLesson ||
      busy ||
      (selectedLesson.kind === "quiz" &&
        !quizPassed &&
        !done.has(selectedLesson.id))
    )
      return;
    const isDone = !done.has(selectedLesson.id);
    const id = selectedLesson.id;
    if (!navigator.onLine && isDone && evidence) {
      try {
        localStorage.setItem(
          storageKey + ":pending:" + id,
          JSON.stringify(evidence),
        );
        setAlertText(
          "Validation enregistrée sur cet appareil. Synchronisation à la reconnexion.",
        );
      } catch {
        setAlertText("Espace local indisponible. Réessayez en ligne.");
      }
      return;
    }
    setBusy(true);
    setAlertText("");
    try {
      await api(
        "/api/academy/lessons/progress",
        json({
          courseId: course.id,
          accountId,
          lessonId: id,
          completed: isDone,
          evidence: isDone ? evidence : undefined,
        }),
      );
      setDone((old) => {
        const next = new Set(old);
        if (isDone) next.add(id);
        else next.delete(id);
        return next;
      });
      window.dispatchEvent(new Event("fortia:rights"));
    } catch (error) {
      setAlertText((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function issueCertificate() {
    if (!eligibility?.eligible || !confirmed || busy) return;
    setBusy(true);
    setAlertText("");
    try {
      const result = await api<{ certificate: Certificate }>(
        "/api/academy/certificates/issue",
        json({ courseId: course.id }),
      );
      if (!result.certificate?.id)
        throw new Error("Aucune attestation n’a été renvoyée.");
      setCertificate(result.certificate);
      window.dispatchEvent(new Event("fortia:rights"));
    } catch (error) {
      setAlertText((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function downloadCertificate() {
    if (!certificate) return;
    setAlertText("");
    try {
      const { generatePDFCertificate } = await import("@/utils/pdfGenerator");
      await generatePDFCertificate(certificate);
    } catch {
      setAlertText("Le téléchargement de l’attestation a échoué.");
    }
  }

  const controller=useRef<AbortController|null>(null);useEffect(()=>()=>controller.current?.abort(),[lessonId]);
 async function downloadOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true);
    setOfflineError("");
    setOfflinePercent(0);controller.current=new AbortController();
    try {
      await saveLessonOffline({
        userId: accountId,
        courseId: course.id,
        lessonId: selectedLesson.id,
        videoUrl: "",title:selectedLesson.title,courseTitle:course.title,courseCover:course.cover,
        videoProtected: selectedLesson.videoProtected,
        code: selectedLesson.videoProtected ? offlineCode.trim() : undefined,
        signal:controller.current.signal,onProgress: setOfflinePercent,
      });
      setOfflineReady(true);
    } catch (error) {
      setOfflineError((error as Error).name==="AbortError"?"Transfert interrompu.":(error as Error).message);
    } finally {
      setOfflineBusy(false);
      setOfflinePercent(null);
    }
  }

  async function playOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true);
    setOfflineError("");
    try {
      const copy = await loadOfflineVideoUrl(
        accountId,
        course.id,
        selectedLesson.id,
        selectedLesson.videoProtected ? offlineCode.trim() : undefined,
      );
      if (!copy) throw new Error("Aucune copie disponible sur cet appareil.");
      setOfflineVideo(copy);
    } catch (error) {
      setOfflineError((error as Error).message);
    } finally {
      setOfflineBusy(false);
    }
  }

  async function removeOffline() {
    if (!selectedLesson || offlineBusy) return;
    setOfflineBusy(true);
    setOfflineError("");
    try {
      await deleteLessonOffline(accountId, course.id, selectedLesson.id);
      setOfflineVideo(null);
      setOfflineReady(false);
      setOfflineCode("");
    } catch {
      setOfflineError("Impossible de retirer cette copie locale.");
    } finally {
      setOfflineBusy(false);
    }
  }

  function openTab(
    next: "lesson" | "quiz" | "certificate" | "documents" | "discussion",
  ) {
    setTab(next);
    setAlertText("");
  }

  const mediaLoadingLabel = "Chargement du support…";
  const tabs = (
    <div
      className={styles.tabs}
      role="group"
      aria-label="Sections de la formation"
    >
      <button aria-pressed={tab === "lesson"} onClick={() => openTab("lesson")}>
        <BookOpen size={17} />
        Contenu
      </button>
      {course.quiz.length > 0 && (
        <button aria-pressed={tab === "quiz"} onClick={() => openTab("quiz")}>
          <HelpCircle size={17} />
          Quiz
        </button>
      )}
      {lessons.some((l) => l.kind === "pdf") && (
        <button
          aria-pressed={tab === "documents"}
          onClick={() => openTab("documents")}
        >
          <FileText size={17} />
          Documents
        </button>
      )}
      <button
        aria-pressed={tab === "discussion"}
        onClick={() => openTab("discussion")}
      >
        <MessageCircle size={17} />
        Discussion
      </button>
      {(course.policy.certificate || certificate) && (
        <button
          aria-pressed={tab === "certificate"}
          onClick={() => openTab("certificate")}
        >
          <Award size={17} />
          Attestation
        </button>
      )}
    </div>
  );

  return (
    <div className={styles.page}>
      <header className={styles.masthead}>
        <div className={styles.frame}>
          <nav className={styles.backLinks} aria-label="Quitter le lecteur">
            <Link href={detailsHref}>
              <ArrowLeft size={17} aria-hidden="true" /> Fiche formation
            </Link>
            <Link href="/library">
              <BookOpen size={17} aria-hidden="true" /> Ma bibliothèque
            </Link>
            <a href="#programme-formation">
              <ChevronDown size={17} aria-hidden="true" /> Programme
            </a>
            <PurchaseDisputeLink courseId={course.id} accountId={accountId}/>
          </nav>

          <h1>{course.title}</h1>
          <p className={styles.byline}>
            {course.chapters.length} modules · {lessons.length} leçons ·{" "}
            {percent} %
          </p>
        </div>
      </header>

      <div className={styles.layout}>
        <section
          className={styles.workspace}
          ref={lessonTop}
          tabIndex={-1}
          aria-label="Espace d’apprentissage"
        >
          {tab !== "lesson" && tabs}
          {alertText && (
            <p className={styles.error} role="alert">
              <CircleAlert size={17} aria-hidden="true" /> {alertText}
            </p>
          )}

          {tab === "lesson" &&
            (selectedLesson ? (
              <>
                {!selectedLesson.hasMedia && tabs}
                {selectedLesson.hasMedia ? (
                  <div
                    className={
                      selectedLesson.kind === "pdf"
                        ? styles.docMedia
                        : styles.media
                    }
                  >
                    {mediaLoading && (
                      <p role="status">
                        <Loader2
                          size={18}
                          className="motion-safe:animate-spin"
                          aria-hidden="true"
                        />{" "}
                        {mediaLoadingLabel}
                      </p>
                    )}
                    {mediaError && !offlineVideo && (
                      <div role="alert" className={styles.mediaError}>
                        <CircleAlert size={22} aria-hidden="true" />
                        <div>
                          <strong>{mediaError.title}</strong>
                          <p>{mediaError.detail}</p>
                        </div>
                        {mediaError.retry && (
                          <button
                            type="button"
                            className={styles.secondary}
                            onClick={() => setRetryMedia((count) => count + 1)}
                          >
                            <RotateCcw size={16} aria-hidden="true" /> Réessayer
                          </button>
                        )}
                      </div>
                    )}
                    {(media?.kind === "video" ||
                      media?.kind === "audio" ||
                      offlineVideo&&selectedLesson.kind!=="pdf") &&
                      (!mediaError||offlineVideo) && (
                        <Playback
                          key={offlineVideo?.url || media?.url}
                          src={offlineVideo?.url || media?.url || ""}
                          name={selectedLesson.title}
                          cover={course.cover}
                          audio={selectedLesson.kind === "audio"} threshold={course.policy.threshold}
                          storage={storageKey + ":" + lessonId}
                          finish={finish}
                          error={() =>
                            setMediaError(lessonMediaNotice("video", 503))
                          }
                        />
                      )}
                    {media?.kind === "youtube" && (
                      <iframe
                        key={media.url}
                        src={media.url}
                        title={selectedLesson.title}
                        allow="fullscreen; encrypted-media; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                      />
                    )}
                    {selectedLesson.kind==="pdf"&&(offlineVideo||media?.kind === "pdf" && !mediaError) && (
                      <PdfReader
                        key={offlineVideo?.url||media?.url}
                        src={offlineVideo?.url||media?.url||""}
                        storage={storageKey + ":" + lessonId}
                        name={selectedLesson.title}
                        finish={finish}
                        error={() =>
                          setMediaError(lessonMediaNotice("pdf", 503))
                        }
                      />
                    )}
                  </div>
                ) : selectedLesson.kind === "article" &&
                  selectedLesson.content ? (
                  <div className={styles.article}>{selectedLesson.content}</div>
                ) : selectedLesson.kind === "quiz" && course.quiz.length > 0 ? (
                  <div className={styles.empty}>
                    <ClipboardCheck size={31} aria-hidden="true" />
                    <p>Cette leçon s’appuie sur le quiz de la formation.</p>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={() => openTab("quiz")}
                    >
                      {quizPassed ? "Revoir le quiz" : "Ouvrir le quiz"}
                    </button>
                  </div>
                ) : (
                  <div className={styles.empty}>
                    <FileText size={30} aria-hidden="true" />
                    <p>
                      {selectedLesson.kind === "video"
                        ? "Vidéo indisponible : le formateur n’a pas encore ajouté de vidéo à cette leçon."
                        : "Le support de cette leçon n’est pas disponible pour le moment."}
                    </p>
                  </div>
                )}

                {selectedLesson.hasMedia && tabs}
                <div className={styles.lessonHeading}>
                  <h2>{selectedLesson.title}</h2>
                  <small>
                    {lessonNumber + 1} / {lessons.length} ·{" "}
                    {selectedLesson.duration}
                  </small>
                </div>
                {["audio","video","pdf"].includes(selectedLesson.kind) &&
                  (media?.offline || offlineReady) && (
                    <details id="offline" ref={node=>{if(node&&location.hash==="#offline"){node.open=true;node.scrollIntoView({block:"nearest"})}}} className={styles.offline}>
                      <summary>
                        <Download size={17} aria-hidden="true" /> Copie hors
                        connexion <ChevronDown size={17} aria-hidden="true" />
                      </summary>
                      <div className={styles.offlineBody}>
                        <p>
                          Le support est enregistré sur cet appareil. Les
                          téléchargements restent soumis aux droits de la
                          formation.
                        </p>
                        {selectedLesson.videoProtected && (
                          <label>
                            Code fourni par le formateur
                            <input
                              type="password"
                              value={offlineCode}
                              onChange={(event) =>
                                setOfflineCode(event.target.value)
                              }
                              autoComplete="off"
                              maxLength={200}
                            />
                          </label>
                        )}
                        {offlineError && (
                          <p role="alert" className={styles.error}>
                            {offlineError}
                          </p>
                        )}
                        {offlineBusy&&<><button onClick={()=>controller.current?.abort()}>Pause</button><button onClick={()=>{controller.current?.abort();setOfflinePercent(null);void deleteLessonOffline(accountId,course.id,selectedLesson.id)}}>Annuler</button></>}{offlinePercent !== null && (
                          <progress
                            value={offlinePercent}
                            max={100}
                            aria-label="Progression du téléchargement"
                          />
                        )}
                        <div className={styles.actions}>
                          {offlineReady ? (
                            <>
                              <button
                                type="button"
                                className={styles.secondary}
                                disabled={offlineBusy}
                                onClick={playOffline}
                              >
                                <Play size={16} aria-hidden="true" /> Lire la
                                copie
                              </button>
                              <button
                                type="button"
                                className={styles.secondary}
                                disabled={offlineBusy}
                                onClick={removeOffline}
                              >
                                Retirer la copie
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className={styles.secondary}
                              disabled={offlineBusy || !media?.offline}
                              onClick={downloadOffline}
                            >
                              <Download size={16} aria-hidden="true" />{" "}
                              Télécharger ou reprendre
                            </button>
                          )}
                        </div>
                      </div>
                    </details>
                  )}

                <div className={styles.lessonActions}>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={lessonNumber < 1 || busy || offlineBusy}
                    onClick={() => choose(lessons[lessonNumber - 1])}
                  >
                    <ArrowLeft size={16} aria-hidden="true" /> Précédente
                  </button>
                  <button
                    type="button"
                    className={styles.completion}
                    data-completed={done.has(selectedLesson.id)}
                    disabled={busy || (!ready && !done.has(selectedLesson.id))}
                    onClick={changeCompletion}
                  >
                    <CheckCircle2 size={17} aria-hidden="true" />{" "}
                    {done.has(selectedLesson.id)
                      ? "Terminée · annuler"
                      : ready
                        ? "Valider"
                        : "Lecture en cours"}
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={
                      lessonNumber >= lessons.length - 1 || busy || offlineBusy
                    }
                    onClick={() => choose(lessons[lessonNumber + 1])}
                  >
                    Suivante <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
                {selectedLesson.kind === "quiz" &&
                  !quizPassed &&
                  !done.has(selectedLesson.id) && (
                    <p className={styles.hint}>
                      Validez le quiz avant de terminer cette leçon.
                    </p>
                  )}
              </>
            ) : (
              <div className={styles.empty}>
                <BookOpen size={34} aria-hidden="true" />
                <h2>Le programme est en préparation</h2>
                <p>Aucune leçon publiée n’est disponible ici pour le moment.</p>
              </div>
            ))}
          {tab === "lesson" && !selectedLesson && tabs}
          {tab === "quiz" && course.quiz.length > 0 && (
            <Assessment course={course} finished={setPassed} />
          )}
          {tab === "documents" && (
            <div className={styles.subpanel}>
              {lessons
                .filter((l) => l.kind === "pdf")
                .map((l) => (
                  <button
                    className={styles.secondary}
                    key={l.id}
                    onClick={() => choose(l)}
                  >
                    <FileText size={18} />
                    {l.title}
                  </button>
                ))}
            </div>
          )}
          {tab === "discussion" && (
            <div className={styles.subpanel}>
              <h2>Discussion privée</h2>
              <p>
                Échangez avec {course.instructor} au sujet de cette formation.
              </p>
              <ContactInstructorButton courseId={course.id} />
            </div>
          )}

          {tab === "certificate" && (
            <div className={styles.subpanel}>
              <p className={styles.eyebrow}>Attestation officielle</p>
              <h2>Votre attestation</h2>
              {certificate ? (
                <>
                  <div className={styles.certificate}>
                    <Award size={32} aria-hidden="true" />
                    <strong>{certificate.courseTitle}</strong>
                    <span>{course.instructor}</span>
                    <span>
                      {certificate.studentName} · {certificate.grade}
                    </span>
                    <small>
                      {certificate.id} · {certificate.issueDate}
                    </small>
                    <Link
                      href={
                        "/verifier?code=" + encodeURIComponent(certificate.id)
                      }
                    >
                      Vérifier l’attestation
                    </Link>
                    <button
                      onClick={async () => {
                        const url =
                          location.origin +
                          "/verifier?code=" +
                          encodeURIComponent(certificate.id);
                        try {
                          if (navigator.share)
                            await navigator.share({ title: course.title, url });
                          else {
                            await navigator.clipboard.writeText(url);
                            alert("Lien copié");
                          }
                        } catch {
                          /* Annulation */
                        }
                      }}
                    >
                      Partager
                    </button>
                  </div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={downloadCertificate}
                    >
                      <Download size={17} aria-hidden="true" /> Télécharger le
                      PDF
                    </button>
                  </div>
                </>
              ) : eligibilityError ? (
                <>
                  <p className={styles.error} role="alert">
                    {eligibilityError}
                  </p>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => setEligibilityRetry((count) => count + 1)}
                  >
                    Réessayer
                  </button>
                </>
              ) : !eligibility ? (
                <p className={styles.hint} role="status">
                  Vérification de votre admissibilité…
                </p>
              ) : !eligibility.eligible ? (
                <div className={styles.locked}>
                  <LockKeyhole size={19} aria-hidden="true" />
                  <div>
                    <strong>Conditions à remplir</strong>
                    <ul>
                      {eligibility.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className={styles.claim}>
                  <p className={styles.success}>
                    <CheckCircle2 size={17} aria-hidden="true" /> Les conditions
                    de réussite sont remplies.
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />{" "}
                    Je confirme avoir suivi la formation personnellement.
                  </label>
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={!confirmed || busy}
                    onClick={issueCertificate}
                  >
                    <Award size={17} aria-hidden="true" />{" "}
                    {busy ? "Vérification…" : "Obtenir mon attestation"}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        <aside
          id="programme-formation"
          className={styles.syllabus}
          aria-label="Programme et progression"
        >
          <div className={styles.progressHeading}>
            <div>
              <p className={styles.eyebrow}>Votre parcours</p>
              <h2>Programme</h2>
            </div>
            <span>{percent} %</span>
          </div>
          <progress
            value={completed}
            max={Math.max(lessons.length, 1)}
            aria-label="Progression de la formation"
          />
          <p className={styles.hint}>
            {completed} leçon{completed === 1 ? "" : "s"} terminée
            {completed === 1 ? "" : "s"} sur {lessons.length}.
          </p>
          <div className={styles.chapters}>
            {course.chapters.map((chapter, index) => {
              const open = openChapters.has(chapter.id);
              return (
                <div key={chapter.id} className={styles.chapter}>
                  <button
                    type="button"
                    className={styles.chapterButton}
                    aria-expanded={open}
                    aria-controls={"lessons-" + chapter.id}
                    onClick={() =>
                      setOpenChapters((old) => {
                        const next = new Set(old);
                        if (open) next.delete(chapter.id);
                        else next.add(chapter.id);
                        return next;
                      })
                    }
                  >
                    <span className={styles.chapterNumber}>{index + 1}</span>
                    <span>{chapter.title}</span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </button>
                  {open && (
                    <ul id={"lessons-" + chapter.id}>
                      {chapter.lessons.map((lesson) => {
                        const Icon = done.has(lesson.id)
                          ? Check
                          : lesson.kind === "video"
                            ? Film
                            : lesson.kind === "quiz"
                              ? HelpCircle
                              : FileText;
                        return (
                          <li key={lesson.id}>
                            <button
                              type="button"
                              aria-current={
                                lesson.id === lessonId ? "step" : undefined
                              }
                              disabled={busy || offlineBusy}
                              onClick={() => choose(lesson)}
                            >
                              <Icon size={16} aria-hidden="true" />
                              <span>
                                {lesson.title}
                                <small className="block">
                                  {lesson.kind === "article"
                                    ? "Texte"
                                    : lesson.kind}{" "}
                                  {lesson.id === lessonId &&
                                  !done.has(lesson.id)
                                    ? "· En cours"
                                    : ""}
                                </small>
                              </span>
                              {done.has(lesson.id) ? (
                                <small>Terminée</small>
                              ) : lesson.duration ? (
                                <small>{lesson.duration}</small>
                              ) : null}
                            </button>
                          </li>
                        );
                      })}
                      {chapter.lessons.length === 0 && (
                        <li className={styles.noLessons}>
                          Aucune leçon dans ce chapitre.
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
