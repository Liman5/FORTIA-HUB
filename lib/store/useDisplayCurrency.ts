"use client";

import { useSyncExternalStore } from "react";
import { resolveMoneyConfig, type DisplayCurrency, type MoneyConfig } from "@/lib/data/currency";

const KEY = "fortia_display_currency";
const EVENT = "fortia:display-currency";
let fallback: DisplayCurrency = "XOF";
let storageUnavailable = false;
export function normalizeDisplayCurrency(value: unknown): DisplayCurrency {
  return value === "USD" ? "USD" : "XOF";
}
function read(): DisplayCurrency {
  if (typeof window === "undefined") return "XOF";
  if (storageUnavailable) return fallback;
  try { return normalizeDisplayCurrency(window.localStorage.getItem(KEY)); }
  catch { return fallback; }
}
function server(): DisplayCurrency { return "XOF"; }
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) {
      fallback = normalizeDisplayCurrency(event.newValue);
      storageUnavailable = false;
      notify();
    }
  };
  window.addEventListener(EVENT, notify);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(EVENT, notify);
    window.removeEventListener("storage", storage);
  };
}
function change(currency: DisplayCurrency) {
  const next = normalizeDisplayCurrency(currency);
  fallback = next;
  try { window.localStorage.setItem(KEY, next); storageUnavailable = false; }
  catch { storageUnavailable = true; }
  window.dispatchEvent(new Event(EVENT));
}
export function useDisplayCurrency() {
  const currency = useSyncExternalStore(subscribe, read, server);
  return { currency, setCurrency: change };
}
export function useDisplayMoneyConfig(siteContent?: Parameters<typeof resolveMoneyConfig>[0]): MoneyConfig {
  const { currency } = useDisplayCurrency();
  return { ...resolveMoneyConfig(siteContent), displayCurrency: currency };
}
