"use client";

/** The Android marker controls presentation only; web keeps its existing dialogs. */
export function androidPopupActive() {
  return typeof document !== "undefined" && document.documentElement.dataset.android === "true";
}

export function nativeDialogBack(dialog: HTMLDialogElement, cancel: () => void) {
  const onBack = (event: Event) => {
    if (!androidPopupActive() || event.defaultPrevented || !dialog.open ||
        Array.from(document.querySelectorAll("dialog[open]")).at(-1) !== dialog) return;
    event.preventDefault();
    cancel();
  };
  window.addEventListener("fortia:native-back", onBack, true);
  return () => window.removeEventListener("fortia:native-back", onBack, true);
}

type PopupOptions = {
  title: string;
  message: string;
  tone?: "danger" | "success" | "info";
  confirmLabel?: string;
  cancelLabel?: string;
  exactText?: string;
  acknowledgeOnly?: boolean;
  signal?: AbortSignal;
};

/** Android-only top-layer dialog. Text is assigned as textContent, never markup. */
export function showAndroidPopup(options: PopupOptions): Promise<boolean> {
  return new Promise(resolve => {
    if (options.signal?.aborted) { resolve(false); return; }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = document.createElement("dialog");
    dialog.className = "fortia-android-popup";
    dialog.dataset.tone = options.tone ?? "info";
    dialog.setAttribute("aria-label", options.title);
    const panel = document.createElement("div");
    panel.className = "fortia-android-popup-panel";
    const emblem = document.createElement("span");
    emblem.className = "fortia-android-popup-emblem";
    emblem.setAttribute("aria-hidden", "true");
    emblem.textContent = options.tone === "success" ? "✓" : options.tone === "danger" ? "!" : "i";
    const title = document.createElement("h2");
    title.textContent = options.title.replace(/\s+([?!:;])/g, "\u00a0$1");
    const message = document.createElement("p");
    message.textContent = options.message;
    panel.append(emblem, title, message);
    let input: HTMLInputElement | undefined;
    const actions = document.createElement("div");
    actions.className = "fortia-android-popup-actions";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "fortia-android-popup-primary";
    ok.textContent = options.confirmLabel ?? "Compris";
    if (options.exactText !== undefined) {
      const label = document.createElement("label");
      label.textContent = "Saisissez le titre exact : " + options.exactText;
      input = document.createElement("input");
      input.type = "text";
      input.autocomplete = "off";
      input.autocapitalize = "off";
      input.spellcheck = false;
      label.append(input);
      panel.append(label);
      ok.disabled = true;
      input.addEventListener("input", () => { ok.disabled = input!.value !== options.exactText; });
    }
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "fortia-android-popup-secondary";
    cancel.textContent = options.cancelLabel ?? "Annuler";
    if (!options.acknowledgeOnly) actions.append(cancel);
    actions.append(ok);
    panel.append(actions);
    dialog.append(panel);
    document.body.append(dialog);

    let settled = false;
    let stopBack = () => {};
    function finish(accepted: boolean) {
      if (settled) return;
      settled = true;
      stopBack();
      options.signal?.removeEventListener("abort", abort);
      if (dialog.open) dialog.close();
      dialog.remove();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      resolve(accepted);
    }
    const abort = () => finish(false);
    options.signal?.addEventListener("abort", abort, { once:true });
    cancel.addEventListener("click", () => finish(false));
    ok.addEventListener("click", () => {
      if (ok.disabled || (input && input.value !== options.exactText)) return;
      finish(true);
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); finish(false); });
    dialog.addEventListener("close", () => finish(false));
    try {
      dialog.showModal();
      stopBack = nativeDialogBack(dialog, () => finish(false));
      (options.acknowledgeOnly ? ok : cancel).focus({ preventScroll: true });
    } catch { finish(false); }
  });
}

export async function confirmAndroidPopup(options: PopupOptions) {
  if (androidPopupActive()) return showAndroidPopup(options);
  return window.confirm(options.message) &&
    (options.exactText === undefined || window.prompt("Saisissez le titre exact : " + options.exactText) === options.exactText);
}

export async function alertAndroidPopup(options: PopupOptions) {
  if (androidPopupActive()) await showAndroidPopup({ ...options, acknowledgeOnly: true });
  else window.alert(options.message);
}
