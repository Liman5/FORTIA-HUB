"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Briefcase, Copy, GraduationCap, RotateCcw, Send, ShoppingBag, Sparkles } from "lucide-react";

type Line = { role: "user" | "assistant"; text: string };
const presets = [
  { title: "Choisir une formation", prompt: "Quelles formations recommandes-tu pour débuter ?" },
  { title: "Trouver une ressource", prompt: "Comment trouver un produit numérique dans la boutique ?" },
  { title: "Demander un devis", prompt: "Comment demander un devis pour une prestation ?" },
];
const links = [
  { label: "Formations", tab: "courses", icon: GraduationCap },
  { label: "Boutique", tab: "shop", icon: ShoppingBag },
  { label: "Services", tab: "services", icon: Briefcase },
  { label: "Certificats", tab: "verifier", icon: BookOpen },
];

export function AiAssistantWidget({ setActiveTab }: { setActiveTab?: (tab: string) => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [pendingPrompt, setPendingPrompt] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const busy = Boolean(pendingPrompt);

  useEffect(() => () => { request.current?.abort(); }, []);
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [lines, busy, error]);

  async function send() {
    const prompt = draft.trim();
    if (!prompt || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setCopyStatus("");
    setDraft("");
    setPendingPrompt(prompt);
    try {
      const response = await fetch("/api/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || typeof data.text !== "string" || !data.text.trim()) {
        throw new Error(typeof data.error === "string" ? data.error : "La réponse n’est pas disponible.");
      }
      setLines((previous) => [...previous, { role: "user", text: prompt }, { role: "assistant", text: data.text }]);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error && !(cause instanceof TypeError) && !(cause instanceof SyntaxError) ? cause.message : "Connexion interrompue. Votre question est conservée.");
      setDraft((current) => current || prompt);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setPendingPrompt("");
      }
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-3 py-4 sm:px-6 sm:py-8" aria-labelledby="fortia-ai-title">
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm [--ai-text:#0d2949] dark:border-slate-700 dark:bg-slate-900 dark:[--ai-text:#f0f5ff]">
        <header className="flex flex-wrap items-center justify-between gap-3 bg-[#0b2443] px-4 py-4 text-white sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#ebbf64] text-[#0b2443]"><Sparkles size={21} aria-hidden="true" /></span>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#ebbf64]">Conseiller numérique</p>
              <h1 id="fortia-ai-title" className="text-xl font-black">Fortia AI</h1>
            </div>
          </div>
          {lines.length > 0 && <button type="button" disabled={busy} onClick={() => { setLines([]); setDraft(""); setError(""); setCopyStatus(""); input.current?.focus(); }} className="flex min-h-11 items-center gap-2 rounded-xl border border-white/30 px-3 text-xs font-bold disabled:opacity-50"><RotateCcw size={14} aria-hidden="true" /> Effacer le fil</button>}
        </header>
        <div ref={viewport} role="log" aria-label="Réponses de Fortia AI" aria-live="polite" className="min-h-48 max-h-[50dvh] overflow-y-auto bg-slate-50 px-3 py-5 sm:px-6 dark:bg-slate-950">
          {!lines.length && <div className="mx-auto max-w-xl text-[var(--ai-text)]">
            <h2 className="text-lg font-extrabold">Comment puis-je vous aider ?</h2>
            <p className="mt-1 text-sm leading-6">Trouvez une formation, une ressource ou le bon service. Chaque question est traitée indépendamment.</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              {presets.map((item) => <button type="button" key={item.title} disabled={busy} onClick={() => { setDraft(item.prompt); setError(""); input.current?.focus(); }} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 text-left text-xs font-bold dark:border-slate-700 dark:bg-slate-900">{item.title}<ArrowUpRight size={14} aria-hidden="true" /></button>)}
            </div>
          </div>}
          {lines.map((line, i) => <article key={i} className={`mb-3 max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[78%] ${line.role === "user" ? "ml-auto bg-[#0b2443] text-white" : "mr-auto border border-slate-200 bg-white text-[var(--ai-text)] dark:border-slate-700 dark:bg-slate-900"}`}>
            <p className="mb-1 text-xs font-extrabold">{line.role === "user" ? "Vous" : "Fortia AI"}</p>
            <p className="whitespace-pre-wrap break-words" style={{ overflowWrap: "anywhere" }}>{line.role === "assistant" ? line.text.split(/(\*\*[^*]+\*\*)/u).map((part, index) => part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part) : line.text}</p>
            {line.role === "assistant" && <button type="button" aria-label="Copier la réponse" onClick={async () => { try { await navigator.clipboard.writeText(line.text); setCopyStatus("Réponse copiée."); } catch { setCopyStatus("Copie indisponible."); } }} className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 px-2 text-xs font-bold dark:border-slate-700"><Copy size={14} aria-hidden="true" /> Copier</button>}
          </article>)}
          {busy && <div className="mb-3 ml-auto max-w-[90%] break-words rounded-2xl bg-[#0b2443] px-4 py-3 text-sm text-white sm:max-w-[78%]">
            <p className="mb-1 text-xs font-extrabold">Vous</p>
            <p className="whitespace-pre-wrap" style={{ overflowWrap: "anywhere" }}>{pendingPrompt}</p>
          </div>}
          {busy && <p className="py-3 text-sm font-semibold text-[var(--ai-text)]" role="status">Fortia AI prépare la réponse…</p>}
        </div>
        {copyStatus && <p role="status" className="px-4 pt-2 text-xs text-[var(--ai-text)]">{copyStatus}</p>}
        {error && <p role="alert" className="mx-3 mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>}
        <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="border-t border-slate-200 p-3 dark:border-slate-700 sm:p-4">
          <div className="flex items-end gap-2">
            <textarea ref={input} rows={2} maxLength={2000} value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Votre question" placeholder="Posez votre question…" className="min-w-0 flex-1 resize-y rounded-xl border border-slate-300 bg-transparent px-3 py-2 text-sm text-[var(--ai-text)] dark:border-slate-600" />
            <button type="submit" aria-label="Envoyer la question" disabled={busy || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#ebbf64] text-[#0b2443] disabled:opacity-50"><Send size={18} aria-hidden="true" /></button>
          </div>
          <p className="mt-2 text-xs text-[var(--ai-text)]">Ne partagez pas de mot de passe ni de code de paiement.</p>
        </form>
        {setActiveTab && <nav aria-label="Explorer Fortia Hub" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 px-4 py-2 dark:border-slate-700">
          {links.map(({ label, tab, icon: Icon }) => <button key={tab} type="button" onClick={() => setActiveTab(tab)} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-[var(--ai-text)] hover:underline"><Icon size={14} aria-hidden="true" />{label}</button>)}
        </nav>}
      </section>
    </main>
  );
}

