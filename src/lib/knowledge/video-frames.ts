export interface VideoProbe {
  durationSeconds: number;
  width: number;
  height: number;
}

export interface VideoFrameSample {
  timestampSeconds: number;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  dataBase64: string;
  width: number;
  height: number;
}

const METADATA_TIMEOUT_MS = 20_000;

function waitForEvent(target: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timeout durante la lettura del video nel browser."));
    }, timeoutMs);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(
        new Error(
          "Il browser non riesce a decodificare questo video (codec non supportato). Il file resta archiviato; carica un MP4/WebM compatibile o fotogrammi separati.",
        ),
      );
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, onOk);
      target.removeEventListener("error", onError);
    };
    target.addEventListener(event, onOk, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

async function loadVideo(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await waitForEvent(video, "loadedmetadata", METADATA_TIMEOUT_MS);
    if (!Number.isFinite(video.videoWidth) || video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new Error("Dimensioni video non rilevabili dal browser.");
    }
    return { video, url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/** Reads duration and dimensions in the browser; throws a clear error when codec is unsupported. */
export async function probeVideoFile(file: File): Promise<VideoProbe> {
  const { video, url } = await loadVideo(file);
  try {
    return {
      durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
      width: video.videoWidth,
      height: video.videoHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timeout durante il campionamento del fotogramma."));
    }, METADATA_TIMEOUT_MS);
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Impossibile estrarre il fotogramma dal video."));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = time;
  });
}

/** Samples up to `count` JPEG frames via canvas, scaled to a safe size. */
export async function extractVideoFrames(
  file: File,
  count = 3,
): Promise<{ frames: VideoFrameSample[]; probe: VideoProbe; warning: string | null }> {
  const { video, url } = await loadVideo(file);
  const probe: VideoProbe = {
    durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
    width: video.videoWidth,
    height: video.videoHeight,
  };
  const frames: VideoFrameSample[] = [];
  let warning: string | null = null;
  try {
    const safeCount = Math.max(1, Math.min(Math.round(count), 5));
    const duration = probe.durationSeconds;
    const timestamps =
      duration > 0.2
        ? Array.from({ length: safeCount }, (_, index) => {
            const fraction = safeCount === 1 ? 0.5 : 0.12 + (index / (safeCount - 1)) * 0.76;
            return Math.max(0, Math.min(duration - 0.05, duration * fraction));
          })
        : [0];
    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / probe.width);
    const width = Math.max(1, Math.round(probe.width * scale));
    const height = Math.max(1, Math.round(probe.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas non disponibile in questo browser.");
    for (const timestamp of timestamps) {
      try {
        await seekVideo(video, timestamp);
        context.drawImage(video, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        const comma = dataUrl.indexOf(",");
        if (comma < 0) continue;
        const dataBase64 = dataUrl.slice(comma + 1);
        if (dataBase64.length < 50) continue;
        frames.push({
          timestampSeconds: Math.round(timestamp * 100) / 100,
          mimeType: "image/jpeg",
          dataBase64,
          width,
          height,
        });
      } catch (error) {
        warning = error instanceof Error ? error.message : "Fotogramma non estratto.";
      }
    }
    if (!frames.length && !warning) {
      warning = "Nessun fotogramma estratto dal video nel browser.";
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  return { frames, probe, warning };
}
