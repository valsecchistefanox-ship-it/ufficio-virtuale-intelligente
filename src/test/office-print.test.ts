import { afterEach, describe, expect, it, vi } from "vitest";
import { printHtmlDocument } from "@/lib/office/print";

const FRAME_SELECTOR = 'iframe[title="Documento da stampare"]';

afterEach(() => {
  document.querySelectorAll(FRAME_SELECTOR).forEach((frame) => frame.remove());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("printHtmlDocument", () => {
  it("prints inside an isolated frame and cleans it up", () => {
    vi.useFakeTimers();
    const print = vi.fn();
    const focus = vi.fn();
    const addEventListener = vi.fn();

    expect(printHtmlDocument("<html><body>Preventivo</body></html>")).toBe(true);

    const frame = document.querySelector<HTMLIFrameElement>(FRAME_SELECTOR);
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("sandbox")).toBe("allow-same-origin allow-modals");
    expect(frame?.srcdoc).toContain("Preventivo");

    Object.defineProperty(frame, "contentWindow", {
      configurable: true,
      value: { print, focus, addEventListener },
    });

    frame?.dispatchEvent(new Event("load"));

    expect(focus).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledTimes(1);
    expect(addEventListener).toHaveBeenCalledWith("afterprint", expect.any(Function), {
      once: true,
    });

    vi.advanceTimersByTime(60_000);
    expect(document.querySelector(FRAME_SELECTOR)).toBeNull();
  });

  it("reports an error and removes the frame when printing is unavailable", () => {
    const onError = vi.fn();
    expect(printHtmlDocument("<html></html>", { onError })).toBe(true);

    const frame = document.querySelector<HTMLIFrameElement>(FRAME_SELECTOR);
    Object.defineProperty(frame, "contentWindow", {
      configurable: true,
      value: null,
    });
    frame?.dispatchEvent(new Event("load"));

    expect(onError).toHaveBeenCalledWith("Finestra di stampa non disponibile.");
    expect(document.querySelector(FRAME_SELECTOR)).toBeNull();
  });
});
