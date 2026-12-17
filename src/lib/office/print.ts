export interface PrintDocumentOptions {
  /** Document that hosts the temporary frame. Defaults to the global document. */
  target?: Document;
  /** Called when the browser cannot prepare or start the print dialog. */
  onError?: (message: string) => void;
  /** Called once the browser has accepted the print dialog request. */
  onSuccess?: () => void;
  /** Safety cleanup delay used when the browser never fires `afterprint`. */
  cleanupDelayMs?: number;
}

/**
 * Prints a self-contained HTML document from an isolated, off-screen frame.
 *
 * Using a frame keeps the caller page untouched, avoids `window.open` popup
 * blockers and never exposes an `opener` reference to the generated document.
 */
export function printHtmlDocument(html: string, options: PrintDocumentOptions = {}): boolean {
  const target = options.target ?? (typeof document === "undefined" ? null : document);
  if (!target?.body) {
    options.onError?.("Impossibile preparare la stampa in questo ambiente.");
    return false;
  }

  const frame = target.createElement("iframe");
  frame.title = "Documento da stampare";
  frame.setAttribute("aria-hidden", "true");
  // The document is generated locally and contains no scripts: keep it
  // same-origin only so the parent can trigger the print dialog.
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  Object.assign(frame.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "1024px",
    height: "768px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    frame.remove();
  };

  frame.addEventListener(
    "load",
    () => {
      try {
        const view = frame.contentWindow;
        if (!view) throw new Error("Finestra di stampa non disponibile.");
        view.addEventListener("afterprint", cleanup, { once: true });
        view.focus();
        view.print();
        const host = target.defaultView;
        if (host) host.setTimeout(cleanup, options.cleanupDelayMs ?? 60_000);
        try {
          options.onSuccess?.();
        } catch (callbackError) {
          console.error("Print success callback failed", callbackError);
        }
      } catch (error) {
        cleanup();
        const message =
          error instanceof Error ? error.message : "La stampa non è partita. Riprova dal browser.";
        options.onError?.(message);
      }
    },
    { once: true },
  );

  try {
    frame.srcdoc = html;
    target.body.appendChild(frame);
  } catch (error) {
    cleanup();
    const message =
      error instanceof Error
        ? error.message
        : "Impossibile preparare la stampa in questo ambiente.";
    options.onError?.(message);
    return false;
  }
  return true;
}
