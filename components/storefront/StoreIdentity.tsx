"use client";

import { useRef, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

export function StoreBrand({ src, className }: { src: string; className: string }) {
  if (!src) return null;
  return (
    // Seller-controlled public asset; hidden if missing so the visual fallback remains.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={className} referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />
  );
}

export function StoreShare({ name, path, className }: { name: string; path: string; className: string }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  const linkField = useRef<HTMLInputElement>(null);
  async function share() {
    setCopied(false);
    setFallback("");
    const url = new URL(path, window.location.origin).href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: name, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setFallback(url);
    }
  }

  return (
    <div className={className}>
      <button type="button" onClick={share}>
        {copied ? <Check size={16} aria-hidden="true" /> : <Share2 size={16} aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Lien copié" : "Partager"}</span>
      </button>
      {fallback && (
        <label>
          <Copy size={16} aria-hidden="true" /> Copier le lien
          <input ref={linkField} autoFocus value={fallback} onFocus={() => linkField.current?.select()} readOnly />
        </label>
      )}
    </div>
  );
}
