"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Palette } from "lucide-react";
import { CHAT_THEMES, parseChatTheme, type ChatTheme } from "./chatAppearanceModel";
import styles from "./FortiaMessages.module.css";

const storageKey = "fortia_chat_theme_v1";
const changeEvent = "fortia:chat-theme";
let savedInMemory: ChatTheme | undefined;

function getTheme(): ChatTheme {
  try {
    return parseChatTheme(window.localStorage.getItem(storageKey)) ?? savedInMemory ?? "system";
  } catch {
    return savedInMemory ?? "system";
  }
}

function getServerTheme(): ChatTheme { return "system"; }

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== storageKey && event.key !== null) return;
    savedInMemory = undefined;
    notify();
  };
  window.addEventListener(changeEvent, notify);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changeEvent, notify);
    window.removeEventListener("storage", onStorage);
  };
}

function setTheme(theme: ChatTheme) {
  savedInMemory = theme;
  try { window.localStorage.setItem(storageKey, theme); } catch { /* Keep the choice for this session. */ }
  window.dispatchEvent(new Event(changeEvent));
}

export function useChatTheme() {
  return useSyncExternalStore(subscribe, getTheme, getServerTheme);
}

export function ChatAppearance({ choice }: { choice: ChatTheme }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={styles.appearance} ref={root}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        ref={trigger}
        aria-label="Apparence de la messagerie"
        aria-expanded={open}
        title="Apparence de la messagerie"
        className={styles.iconButton}
      >
        <Palette size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.themePicker} role="group" aria-label="Thème de la messagerie">
          <p><strong>Apparence de la messagerie</strong><small>Sans changer le reste de Fortia Hub.</small></p>
          {CHAT_THEMES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              className={styles.themeChoice}
              aria-pressed={choice === value}
              onClick={() => {
                setTheme(value);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <span className={styles.themeSwatch} data-swatch={value} aria-hidden="true" />
              <span>{label}</span>
              {choice === value && <Check size={15} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
