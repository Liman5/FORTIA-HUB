"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Film, Play, ChevronUp, Trash2, UploadCloud } from "lucide-react";
import { COURSE_PREVIEW_MAX_BYTES, COURSE_PREVIEW_MAX_SECONDS } from "@/lib/data/coursePreviewPolicy";
import styles from "./CoursePreview.module.css";
import { confirmAndroidPopup } from "./ui/AndroidPopup";

function previewEndpoint(courseId: string) {
  return "/api/academy/previews/" + encodeURIComponent(courseId);
}

async function requestPreview(endpoint: string, payload?: Record<string, unknown>) {
  const response = await fetch(endpoint, payload ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  } : { cache: "no-store" });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw Error(result?.error || "La démo est indisponible.");
  return result as { url?: string; uploadUrl?: string; ticket?: string; seconds?: number };
}

export function PublicCoursePreview({ courseId, poster }: { courseId: string; poster?: string }) {
  const endpoint = previewEndpoint(courseId);
  const titleId = useId();
  const playerId = useId();
  const [url, setUrl] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    void requestPreview(endpoint).then(result => {
      if (active) { setUrl(result.url || ""); setFailed(!result.url && version > 0); setPending(false); }
    }).catch(() => { if (active) { if (version > 0) setFailed(true); setPending(false); } });
    return () => { active = false; };
  }, [endpoint, version]);

  function open() {
    setExpanded(true); setFailed(false); setPending(true);
    setVersion(value => value + 1);
  }

  if (!url && !expanded) return null;
  return <section className={styles.publicCard} aria-labelledby={titleId}>
    <div className={styles.previewTop}>
      <div className={styles.previewSymbol} aria-hidden="true"><Film /></div>
      <div className={styles.previewCopy}><h2 id={titleId}>Démo vidéo</h2><p>Découvrez un extrait proposé par le formateur.</p></div>
      <button type="button" className={styles.previewToggle} aria-expanded={expanded} aria-controls={playerId}
        aria-label={expanded ? "Masquer la démo" : "Afficher la démo vidéo"}
        onClick={() => expanded ? setExpanded(false) : open()}>
        {expanded ? <ChevronUp aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
    </div>
    <div id={playerId} hidden={!expanded}>
      {expanded && (pending ? <p role="status" className={styles.previewStatus}>Chargement de la démo…</p> : failed ? <div className={styles.previewStatus} role="alert">La démo est indisponible. <button type="button" className={styles.secondary} onClick={open}>Réessayer</button></div> :
      <video key={url + version} src={url} poster={poster || undefined} controls playsInline preload="none" aria-label="Extrait vidéo du cours" onError={() => setFailed(true)} />)}
    </div>
  </section>;
}

export function CourseEditorPreview({ courseId }: { courseId: string | null }) {
  const input = useId();
  const [recordedUrl, setRecordedUrl] = useState("");
  const [picked, setPicked] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState("");
  const [duration, setDuration] = useState<number | null>(null);
  const [phase, setPhase] = useState<"prepare" | "transfer" | "verify" | "remove" | "">("");
  const [feedback, setFeedback] = useState<{ error: boolean; message: string } | null>(null);
  const endpoint = courseId ? previewEndpoint(courseId) : "";
  const removing=useRef(false);
  const lifetime=useRef<AbortController|null>(null);
  useEffect(()=>{const c=new AbortController();lifetime.current=c;return()=>c.abort();},[endpoint]);

  useEffect(() => {
    if (!endpoint) return;
    let active = true;
    void requestPreview(endpoint + "?edit=1").then(result => { if (active) setRecordedUrl(result.url || ""); }).catch(() => {});
    return () => { active = false; };
  }, [endpoint]);

  useEffect(() => {
    if (!picked) return;
    const objectUrl = URL.createObjectURL(picked);
    setLocalUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [picked]);

  function choose(file?: File) {
    if (!file) return;
    setPicked(null); setLocalUrl(""); setDuration(null);
    if (!file.name.toLowerCase().endsWith(".mp4") || file.size < 128 || file.size > COURSE_PREVIEW_MAX_BYTES) {
      setFeedback({ error: true, message: "Choisissez un MP4 de 30 Mo maximum." }); return;
    }
    setPicked(file); setFeedback(null);
  }

  async function publish() {
    if (!picked || !duration || duration > COURSE_PREVIEW_MAX_SECONDS || !courseId || phase) return;
    setPhase("prepare"); setFeedback(null);
    try {
      const { uploadUrl, ticket } = await requestPreview(endpoint, { action: "prepare", size: picked.size });
      if (!uploadUrl || !ticket) throw Error("L’envoi direct n’a pas pu être préparé.");
      setPhase("transfer");
      const upload = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: picked });
      if (!upload.ok) throw Error("L’envoi direct au stockage a échoué. Réessayez.");
      setPhase("verify");
      const result = await requestPreview(endpoint, { action: "verify", ticket });
      if (!result.url) throw Error("La démo n’a pas pu être relue.");
      setRecordedUrl(result.url);
      setPicked(null); setLocalUrl(""); setDuration(null);
      setFeedback({ error: false, message: "Démo enregistrée. Elle est visible lorsque la formation est publiée." });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : "Impossible d’enregistrer la démo." });
    } finally { setPhase(""); }
  }

  async function remove() {
    if (!courseId || phase || removing.current) return;
    removing.current=true;
    if(!await confirmAndroidPopup({title:"Retirer la démo ?",message:"Retirer la démo de cette formation ? Les leçons restent intactes.",tone:"danger",confirmLabel:"Retirer",signal:lifetime.current?.signal})){removing.current=false;return;}
    setPhase("remove"); setFeedback(null);
    try {
      await requestPreview(endpoint, { action: "remove" });
      setRecordedUrl("");
      setFeedback({ error: false, message: "La démo a été retirée." });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : "Impossible de retirer la démo." });
    } finally { removing.current=false;setPhase(""); }
  }

  return <section id="cours-demo" className={styles.editorCard} aria-labelledby={input + "-title"}>
    <div className={styles.heading}><Film aria-hidden="true" />
      <div><h4 id={input + "-title"}>Démo vidéo facultative</h4><p>Importez un extrait public séparé : MP4 (H.264), 30 secondes et 30 Mo maximum. Vos leçons restent privées.</p></div>
    </div>
    {!courseId ? <p className={styles.note}>Enregistrez d’abord la formation, puis revenez à son éditeur pour ajouter un extrait.</p> : <>
      {recordedUrl && <div className={styles.recorded}>
        <p className={styles.note}>Démo actuellement enregistrée</p>
        <video key={recordedUrl} controls playsInline preload="none" src={recordedUrl} aria-label="Démo enregistrée" />
        <button type="button" disabled={!!phase} className={styles.secondary} onClick={remove}><Trash2 aria-hidden="true" /> Retirer la démo</button>
      </div>}
      <label className={styles.pick} htmlFor={input}><UploadCloud aria-hidden="true" />{recordedUrl ? "Choisir une nouvelle démo" : "Choisir un MP4"}</label>
      <input id={input} type="file" disabled={!!phase} accept=".mp4,video/mp4" className={styles.filePreview} onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} />
      {picked && localUrl && <div className={styles.recorded}>
        <p className={styles.note}>{picked.name}{duration !== null ? " · " + duration.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " s" : ""}</p>
        <video key={localUrl} controls playsInline preload="metadata" src={localUrl} aria-label="Aperçu du fichier choisi" onLoadedMetadata={event => {
          const seconds = event.currentTarget.duration;
          if (Number.isFinite(seconds) && seconds > 0) {
            setDuration(seconds);
            if (seconds > COURSE_PREVIEW_MAX_SECONDS) setFeedback({ error: true, message: "L’extrait dépasse 30 secondes. Exportez une version plus courte." });
          } else setFeedback({ error: true, message: "Durée illisible. Réexportez un MP4 H.264." });
        }} onError={() => setFeedback({ error: true, message: "Ce fichier n’a pas pu être lu." })} />
        <button type="button" disabled={!duration || duration > COURSE_PREVIEW_MAX_SECONDS || !!phase} className={styles.primary} onClick={publish}>
          {phase === "prepare" ? "Préparation…" : phase === "transfer" ? "Envoi…" : phase === "verify" ? "Vérification de la durée…" : "Enregistrer cet extrait"}
        </button>
      </div>}
    </>}
    {feedback && <p role={feedback.error ? "alert" : "status"} className={styles.note} data-error={feedback.error}>{feedback.message}</p>}
  </section>;
}
