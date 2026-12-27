"use client";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { RotateCcw, RotateCw, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import s from "./CourseLearning.module.css";
type Reader = {
  src: string;
  name: string;
  storage: string;
  finish: (position: number, total: number) => void;
  error: () => void;
};
function get(key: string) {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}
const lastSync=new Map<string,number>();
 function sync(key:string,position:number,watched:number,force=false){
 const [prefix,owner,course,lesson]=key.split(":");if(!lesson||prefix!=="fortia_learn_last")return;
 const at=Date.now();save(key+":at",at);
 if(!navigator.onLine||!force&&at-(lastSync.get(key)||0)<20000)return;
 lastSync.set(key,at);
 void fetch("/api/academy/library",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({state:"position",owner,course,lesson,position,watched}),keepalive:true}).catch(()=>{})
 }
 function save(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* optional */
  }
}
export function Playback({threshold=90,
  src,
  name,
  storage,
  audio,
  cover,
  finish,
  error,
}: Reader & { threshold?:number;audio: boolean; cover: string }) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const [rate, speed] = useState(1);
  const Tag = audio ? "audio" : "video";
  const previous = useRef(0);
  const watched = useRef(get(storage + ":watched"));
  function jump(seconds: number) {
    const el = ref.current;
    if (el)
      el.currentTime = Math.max(
        0,
        Math.min(el.duration || Infinity, el.currentTime + seconds),
      );
  }
  return (
    <div className={s.playback} onContextMenu={(e) => e.preventDefault()}>
      {audio && cover && (
        <img
          src={cover}
          alt=""
          className="h-28 w-28 rounded-xl object-cover mx-auto"
        />
      )}
      <Tag
        ref={(el) => {
          ref.current = el;
        }}
        controls
        playsInline
        controlsList="nodownload"
        preload="metadata"
        src={src}
        aria-label={name}
        onError={error}
        onPause={e=>sync(storage,e.currentTarget.currentTime,watched.current,true)} onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const t = get(storage);
          if (t > 0 && t < el.duration - 1) el.currentTime = t;
          previous.current = el.currentTime;
        }}
        onSeeking={(e) => {
          previous.current = e.currentTarget.currentTime;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget,
            t = el.currentTime,
            d = el.duration;
          if (!Number.isFinite(d) || !d) return;
          const diff = t - previous.current;
          previous.current = t;
          if (!el.seeking && diff > 0 && diff < 3)
            watched.current = Math.min(d, watched.current + diff);
          save(storage,t);sync(storage,t,watched.current,el.ended);
          save(storage + ":watched", watched.current);
          if (watched.current >= d * threshold/100 && t >= d * threshold/100) finish(t, d);
        }}
      />
      <div className={s.controls}>
        <button aria-label="Reculer de 10 secondes" onClick={() => jump(-10)}>
          <RotateCcw size={16} /> 10 s
        </button>
        <select
          aria-label="Vitesse"
          value={rate}
          onChange={(e) => {
            speed(+e.target.value);
            if (ref.current) ref.current.playbackRate = +e.target.value;
          }}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => (
            <option key={v} value={v}>
              {v} ×
            </option>
          ))}
        </select>
        <button aria-label="Avancer de 10 secondes" onClick={() => jump(10)}>
          10 s <RotateCw size={16} />
        </button>
      </div>
    </div>
  );
}
export function PdfReader({ src, name, storage, finish, error }: Reader) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [page, go] = useState(1),
    [zoom, scale] = useState(1);
  const callbacks = useRef({ finish, error });
  useEffect(() => {
    callbacks.current = { finish, error };
  });
  useEffect(() => {
    let dead = false,
      clean: () => void = () => undefined;
    import("pdfjs-dist")
      .then(async (pdf) => {
        if (dead) return;
        pdf.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        const task = pdf.getDocument({ url: src, isEvalSupported: false });
        clean = () => {
          void task.destroy();
        };
        const d = await task.promise;
        if (!dead) {
          go(Math.min(d.numPages, get(storage) || 1));
          setDoc(d);
        }
      })
      .catch(() => {
        if (!dead) callbacks.current.error();
      });
    return () => {
      dead = true;
      clean();
    };
  }, [src, storage]);
  useEffect(() => {
    if (!doc) return;
    let cancelled = false,
      stop = () => {},
      timer: ReturnType<typeof setTimeout>;
    doc
      .getPage(page)
      .then(async (p) => {
        const target = canvas.current;
        if (cancelled || !target) return;
        const w = Math.min(1500, (box.current?.clientWidth || 360) * zoom);
        const view = p.getViewport({
          scale:
            (w * Math.min(2, devicePixelRatio)) /
            p.getViewport({ scale: 1 }).width,
        });
        target.width = view.width;
        target.height = view.height;
        target.style.width = w + "px";
        const render = p.render({ canvas: target, viewport: view });
        stop = () => render.cancel();
        await render.promise;
        if (cancelled) return;
        save(storage,page);sync(storage,page,0,true);
        timer = setTimeout(() => {
          const reached = get(storage + ":pages");
          if (page <= reached + 1)
            save(storage + ":pages", Math.max(page, reached));
          if (page === doc.numPages && get(storage + ":pages") >= page)
            callbacks.current.finish(page, page);
        }, 1500);
      })
      .catch(() => {
        if (!cancelled) callbacks.current.error();
      });
    return () => {
      cancelled = true;
      stop();
      clearTimeout(timer);
    };
  }, [doc, page, zoom, storage]);
  return (
    <div ref={box} className={s.pdf}>
      <div className={s.controls}>
        <button
          aria-label="Page précédente"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          ←
        </button>
        {page} / {doc?.numPages || "…"}
        <button
          aria-label="Page suivante"
          disabled={!doc || page >= doc.numPages}
          onClick={() => go(page + 1)}
        >
          →
        </button>
        <button
          aria-label="Réduire"
          onClick={() => scale(Math.max(0.6, zoom - 0.2))}
        >
          <ZoomOut size={17} />
        </button>
        <button
          aria-label="Agrandir"
          onClick={() => scale(Math.min(3, zoom + 0.2))}
        >
          <ZoomIn size={17} />
        </button>
        <button
          aria-label="Plein écran"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : box.current?.requestFullscreen?.()
          }
        >
          <Maximize size={17} />
        </button>
      </div>
      <div>
        <canvas aria-label={name} ref={canvas} style={{ maxWidth: "none" }} />
      </div>
    </div>
  );
}
