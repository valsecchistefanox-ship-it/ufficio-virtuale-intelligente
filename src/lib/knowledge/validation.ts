import { inspectZipArchive, ZipSafetyError } from "./parsers/zip";
import type { mediaTypes } from "./model";

export type MediaType = (typeof mediaTypes)[number];

export class FileValidationError extends Error {
  constructor(
    message: string,
    readonly code:
      "name" | "type" | "size" | "magic" | "mismatch" | "unsafe_content" | "zip" | "empty" = "type",
  ) {
    super(message);
    this.name = "FileValidationError";
  }
}

export interface FormatInfo {
  ext: string;
  mime: string;
  mediaType: MediaType;
  support: "full" | "best_effort" | "ocr" | "vision" | "audio" | "video" | "zip";
  label: string;
}

export const MAX_FILE_BYTES = {
  document: 25 * 1024 * 1024,
  image: 15 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
  video: 150 * 1024 * 1024,
  frame: 15 * 1024 * 1024,
  zip: 50 * 1024 * 1024,
} as const;

export const MAX_FILES_PER_UPLOAD = 20;

export const FORMATS: Record<string, FormatInfo> = {
  pdf: {
    ext: "pdf",
    mime: "application/pdf",
    mediaType: "document",
    support: "full",
    label: "PDF",
  },
  doc: {
    ext: "doc",
    mime: "application/msword",
    mediaType: "document",
    support: "best_effort",
    label: "Word (DOC)",
  },
  docx: {
    ext: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    mediaType: "document",
    support: "full",
    label: "Word (DOCX)",
  },
  xls: {
    ext: "xls",
    mime: "application/vnd.ms-excel",
    mediaType: "document",
    support: "best_effort",
    label: "Excel (XLS)",
  },
  xlsx: {
    ext: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    mediaType: "document",
    support: "full",
    label: "Excel (XLSX)",
  },
  csv: { ext: "csv", mime: "text/csv", mediaType: "document", support: "full", label: "CSV" },
  txt: { ext: "txt", mime: "text/plain", mediaType: "document", support: "full", label: "Testo" },
  md: {
    ext: "md",
    mime: "text/markdown",
    mediaType: "document",
    support: "full",
    label: "Markdown",
  },
  rtf: {
    ext: "rtf",
    mime: "application/rtf",
    mediaType: "document",
    support: "full",
    label: "RTF",
  },
  json: {
    ext: "json",
    mime: "application/json",
    mediaType: "document",
    support: "full",
    label: "JSON",
  },
  xml: {
    ext: "xml",
    mime: "application/xml",
    mediaType: "document",
    support: "full",
    label: "XML",
  },
  html: {
    ext: "html",
    mime: "text/html",
    mediaType: "document",
    support: "full",
    label: "HTML",
  },
  htm: {
    ext: "htm",
    mime: "text/html",
    mediaType: "document",
    support: "full",
    label: "HTML",
  },
  zip: {
    ext: "zip",
    mime: "application/zip",
    mediaType: "document",
    support: "zip",
    label: "Archivio ZIP",
  },
  jpg: {
    ext: "jpg",
    mime: "image/jpeg",
    mediaType: "image",
    support: "vision",
    label: "Fotografia JPEG",
  },
  jpeg: {
    ext: "jpeg",
    mime: "image/jpeg",
    mediaType: "image",
    support: "vision",
    label: "Fotografia JPEG",
  },
  png: {
    ext: "png",
    mime: "image/png",
    mediaType: "image",
    support: "vision",
    label: "Immagine PNG",
  },
  webp: {
    ext: "webp",
    mime: "image/webp",
    mediaType: "image",
    support: "vision",
    label: "Immagine WEBP",
  },
  heic: {
    ext: "heic",
    mime: "image/heic",
    mediaType: "image",
    support: "vision",
    label: "Immagine HEIC",
  },
  heif: {
    ext: "heif",
    mime: "image/heif",
    mediaType: "image",
    support: "vision",
    label: "Immagine HEIF",
  },
  tif: {
    ext: "tif",
    mime: "image/tiff",
    mediaType: "image",
    support: "vision",
    label: "Immagine TIFF",
  },
  tiff: {
    ext: "tiff",
    mime: "image/tiff",
    mediaType: "image",
    support: "vision",
    label: "Immagine TIFF",
  },
  bmp: {
    ext: "bmp",
    mime: "image/bmp",
    mediaType: "image",
    support: "vision",
    label: "Immagine BMP",
  },
  gif: {
    ext: "gif",
    mime: "image/gif",
    mediaType: "image",
    support: "vision",
    label: "Immagine GIF",
  },
  svg: {
    ext: "svg",
    mime: "image/svg+xml",
    mediaType: "image",
    support: "full",
    label: "SVG (solo contenuto statico)",
  },
  mp3: { ext: "mp3", mime: "audio/mpeg", mediaType: "audio", support: "audio", label: "Audio MP3" },
  wav: { ext: "wav", mime: "audio/wav", mediaType: "audio", support: "audio", label: "Audio WAV" },
  m4a: {
    ext: "m4a",
    mime: "audio/mp4",
    mediaType: "audio",
    support: "audio",
    label: "Audio M4A",
  },
  aac: { ext: "aac", mime: "audio/aac", mediaType: "audio", support: "audio", label: "Audio AAC" },
  ogg: {
    ext: "ogg",
    mime: "audio/ogg",
    mediaType: "audio",
    support: "audio",
    label: "Audio OGG",
  },
  oga: {
    ext: "oga",
    mime: "audio/ogg",
    mediaType: "audio",
    support: "audio",
    label: "Audio OGG",
  },
  flac: {
    ext: "flac",
    mime: "audio/flac",
    mediaType: "audio",
    support: "audio",
    label: "Audio FLAC",
  },
  mp4: {
    ext: "mp4",
    mime: "video/mp4",
    mediaType: "video",
    support: "video",
    label: "Video MP4",
  },
  mov: {
    ext: "mov",
    mime: "video/quicktime",
    mediaType: "video",
    support: "video",
    label: "Video MOV",
  },
  avi: {
    ext: "avi",
    mime: "video/x-msvideo",
    mediaType: "video",
    support: "video",
    label: "Video AVI",
  },
  webm: {
    ext: "webm",
    mime: "video/webm",
    mediaType: "video",
    support: "video",
    label: "Video WEBM",
  },
  mkv: {
    ext: "mkv",
    mime: "video/x-matroska",
    mediaType: "video",
    support: "video",
    label: "Video MKV",
  },
};

const EXTENSION_ALIASES: Record<string, string> = {
  jpeg: "jpg",
  tif: "tiff",
  htm: "html",
  heif: "heic",
  oga: "ogg",
};

export function extensionOf(fileName: string): string {
  const clean = fileName.split(/[?#]/)[0] ?? "";
  const dot = clean.lastIndexOf(".");
  if (dot < 0 || dot === clean.length - 1) return "";
  return clean
    .slice(dot + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function formatForFileName(fileName: string): FormatInfo | null {
  const ext = extensionOf(fileName);
  if (!ext) return null;
  return FORMATS[ext] ?? FORMATS[EXTENSION_ALIASES[ext] ?? ""] ?? null;
}

export function normalizeExtension(ext: string): string {
  return EXTENSION_ALIASES[ext] ?? ext;
}

/** Sanitizes an untrusted file name for storage/metadata display. */
export function sanitizeFileName(input: string): string {
  const base = (input.split(/[\\/]/).pop() ?? "").normalize("NFKD");
  const withoutControls = Array.from(base)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
  const cleaned = withoutControls
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "")
    .slice(-140);
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  return cleaned;
}

export function maxBytesFor(format: FormatInfo): number {
  if (format.support === "zip") return MAX_FILE_BYTES.zip;
  return MAX_FILE_BYTES[format.mediaType];
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((value, index) => bytes[offset + index] === value);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) return true;
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return true;
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
  let control = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) control += 1;
  }
  return control / sample.length < 0.02;
}

/** Detects the real MIME type from magic bytes / signatures. */
export function detectMimeFromBytes(bytes: Uint8Array, fileName: string): string | null {
  if (bytes.length === 0) return null;
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(bytes, [0x42, 0x4d])) {
    // "BM" is short; require a plausible BMP header size.
    if (bytes.length >= 14) return "image/bmp";
  }
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) {
    return "image/tiff";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    ascii(bytes, 8, 4) === "WAVE"
  ) {
    return "audio/wav";
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    ascii(bytes, 8, 4) === "AVI "
  ) {
    return "video/x-msvideo";
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    const format = formatForFileName(fileName);
    if (format?.mime.includes("wordprocessingml")) return format.mime;
    if (format?.mime.includes("spreadsheetml")) return format.mime;
    return "application/zip";
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const format = formatForFileName(fileName);
    if (format?.ext === "doc") return "application/msword";
    if (format?.ext === "xls") return "application/vnd.ms-excel";
    return "application/x-ole-storage";
  }
  if (startsWith(bytes, [0x4f, 0x67, 0x67, 0x53])) return "audio/ogg";
  if (startsWith(bytes, [0x66, 0x4c, 0x61, 0x43])) return "audio/flac";
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    const format = formatForFileName(fileName);
    return format?.ext === "webm" ? format.mime : "video/x-matroska";
  }
  if (startsWith(bytes, [0x49, 0x44, 0x33])) return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    const format = formatForFileName(fileName);
    if (format?.ext === "aac") return "audio/aac";
    if (format?.ext === "mp3") return "audio/mpeg";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (
      brand.startsWith("heic") ||
      brand.startsWith("heix") ||
      brand.startsWith("hevc") ||
      brand.startsWith("mif1")
    ) {
      return "image/heic";
    }
    if (brand.startsWith("m4a")) return "audio/mp4";
    if (brand.startsWith("qt")) return "video/quicktime";
    return "video/mp4";
  }
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 1024)))
    .trimStart()
    .toLowerCase();
  if (head.startsWith("{\\rtf")) return "application/rtf";
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
    return "image/svg+xml";
  }
  if (head.startsWith("<?xml")) return "application/xml";
  if (head.startsWith("<!doctype html") || head.startsWith("<html")) return "text/html";
  if (looksLikeText(bytes)) {
    const format = formatForFileName(fileName);
    const textual: Record<string, string> = {
      txt: "text/plain",
      csv: "text/csv",
      md: "text/markdown",
      json: "application/json",
      xml: "application/xml",
      html: "text/html",
      htm: "text/html",
    };
    return format ? (textual[format.ext] ?? "text/plain") : "text/plain";
  }
  return null;
}

function mediaTypeOf(mime: string): MediaType | null {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (
    mime === "application/pdf" ||
    mime === "application/zip" ||
    mime === "application/x-ole-storage" ||
    mime.startsWith("text/") ||
    mime.endsWith("xml") ||
    mime.endsWith("word") ||
    mime.includes("wordprocessingml") ||
    mime.includes("spreadsheetml") ||
    mime === "application/rtf" ||
    mime === "application/json"
  ) {
    return "document";
  }
  return null;
}

export interface ValidatedFile {
  format: FormatInfo;
  mime: string;
  mediaType: MediaType;
  fileName: string;
  sanitized: string;
  sizeBytes: number;
  warnings: string[];
}

/** Validates extension, declared MIME, magic bytes, content safety and ZIP structure. */
export function validateFileBytes(input: {
  bytes: Uint8Array;
  fileName: string;
  declaredMime?: string;
}): ValidatedFile {
  const { bytes } = input;
  if (bytes.byteLength === 0) {
    throw new FileValidationError("Il file è vuoto.", "empty");
  }
  const sanitized = sanitizeFileName(input.fileName);
  const format = formatForFileName(input.fileName);
  if (!format) {
    throw new FileValidationError(
      "Formato non supportato. Carica documenti, immagini, audio o video tra i formati supportati.",
      "type",
    );
  }
  if (bytes.byteLength > maxBytesFor(format)) {
    throw new FileValidationError(
      `File troppo grande per ${format.label}: limite ${Math.round(maxBytesFor(format) / (1024 * 1024))} MB.`,
      "size",
    );
  }
  const declared = (input.declaredMime ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  const detected = detectMimeFromBytes(bytes, input.fileName);
  if (!detected) {
    throw new FileValidationError(
      `Il contenuto del file non corrisponde a un formato supportato (${format.label}).`,
      "magic",
    );
  }
  const detectedType = mediaTypeOf(detected);
  if (detectedType && detectedType !== format.mediaType) {
    throw new FileValidationError(
      `Il contenuto reale (${detected}) non corrisponde all'estensione ${format.ext}.`,
      "mismatch",
    );
  }

  // STRICT magic validation for binary families.
  const strictGroups: Record<string, string[]> = {
    pdf: ["application/pdf"],
    docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    zip: ["application/zip"],
    doc: ["application/msword"],
    xls: ["application/vnd.ms-excel"],
    png: ["image/png"],
    jpg: ["image/jpeg"],
    jpeg: ["image/jpeg"],
    gif: ["image/gif"],
    bmp: ["image/bmp"],
    tif: ["image/tiff"],
    tiff: ["image/tiff"],
    webp: ["image/webp"],
    heic: ["image/heic"],
    heif: ["image/heic"],
    svg: ["image/svg+xml"],
    mp3: ["audio/mpeg"],
    wav: ["audio/wav"],
    m4a: ["audio/mp4"],
    aac: ["audio/aac"],
    ogg: ["audio/ogg"],
    oga: ["audio/ogg"],
    flac: ["audio/flac"],
    mp4: ["video/mp4"],
    mov: ["video/quicktime"],
    avi: ["video/x-msvideo"],
    webm: ["video/webm", "audio/webm"],
    mkv: ["video/x-matroska"],
  };
  const normalizedExt = normalizeExtension(format.ext);
  const expected = strictGroups[normalizedExt];
  if (expected && !expected.includes(detected)) {
    // WebM may be declared as audio or video; accept EBML family for both.
    throw new FileValidationError(
      `Il contenuto reale (${detected}) non è valido per un file .${format.ext}.`,
      "magic",
    );
  }
  if (format.mediaType === "document" && format.support !== "zip" && !looksLikeText(bytes)) {
    // PDF/DOCX/XLSX/DOC/XLS binary documents are already checked above; text docs must be text.
    if (
      !["application/pdf", "application/msword", "application/vnd.ms-excel"].includes(format.mime)
    ) {
      if (!format.mime.includes("wordprocessingml") && !format.mime.includes("spreadsheetml")) {
        throw new FileValidationError("Il documento non contiene testo leggibile valido.", "magic");
      }
    }
  }
  const warnings: string[] = [];
  if (declared && declared !== "application/octet-stream" && declared !== detected) {
    // Browsers often send generic aliases (e.g. audio/x-m4a, image/jpg); only warn.
    warnings.push(`Tipo dichiarato ${declared}, rilevato ${detected}.`);
  }

  if (format.support === "zip") {
    try {
      inspectZipArchive(bytes);
    } catch (error) {
      if (error instanceof ZipSafetyError) {
        throw new FileValidationError(error.message, "zip");
      }
      throw error;
    }
  }
  if (format.ext === "svg") {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (
      /<\s*(?:script|foreignObject|iframe|embed|object|use|image)\b/i.test(text) ||
      /\son[a-z]+\s*=/i.test(text) ||
      /\b(?:href|xlink:href)\s*=\s*["'](?!#)/i.test(text) ||
      /javascript\s*:|data\s*:\s*text\/html|@import\b/i.test(text)
    ) {
      throw new FileValidationError(
        "SVG non sicuro: contiene script, link esterni o contenuti attivi non consentiti.",
        "unsafe_content",
      );
    }
  }
  if (["docx", "xlsx", "zip"].includes(format.ext)) {
    try {
      inspectZipArchive(bytes);
    } catch (error) {
      if (error instanceof ZipSafetyError) {
        throw new FileValidationError(error.message, "zip");
      }
      throw error;
    }
  }
  return {
    format,
    mime: detected,
    mediaType: format.mediaType,
    fileName: input.fileName,
    sanitized,
    sizeBytes: bytes.byteLength,
    warnings,
  };
}

/** Extracts metadata for formats whose bytes are not parsed by the document parser. */
export function detectImageDimensions(
  bytes: Uint8Array,
  mime: string,
): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mime === "image/png" && bytes.byteLength >= 24) {
      return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
    }
    if (mime === "image/gif" && bytes.byteLength >= 10) {
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if (mime === "image/bmp" && bytes.byteLength >= 26) {
      return {
        width: Math.abs(view.getInt32(18, true)),
        height: Math.abs(view.getInt32(22, true)),
      };
    }
    if (mime === "image/webp" && bytes.byteLength >= 30) {
      const chunk = String.fromCharCode(...bytes.subarray(12, 16));
      if (chunk === "VP8X") {
        const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
        const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
        return { width, height };
      }
      if (chunk === "VP8 " && bytes.byteLength >= 30) {
        return {
          width: view.getUint16(26, true) & 0x3fff,
          height: view.getUint16(28, true) & 0x3fff,
        };
      }
      if (chunk === "VP8L" && bytes.byteLength >= 25) {
        const b0 = bytes[21]!;
        const b1 = bytes[22]!;
        const b2 = bytes[23]!;
        const b3 = bytes[24]!;
        return {
          width: 1 + (((b1 & 0x3f) << 8) | b0),
          height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        };
      }
    }
    if (mime === "image/jpeg") {
      let offset = 2;
      while (offset + 9 < bytes.byteLength) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1]!;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          const height = view.getUint16(offset + 5, false);
          const width = view.getUint16(offset + 7, false);
          return { width, height };
        }
        const length = view.getUint16(offset + 2, false);
        if (length < 2) break;
        offset += 2 + length;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Minimal container metadata for MP4/MOV (duration, dimensions when present). */
export function detectVideoMetadata(bytes: Uint8Array): {
  durationSeconds?: number;
  width?: number;
  height?: number;
} {
  const result: { durationSeconds?: number; width?: number; height?: number } = {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const limit = Math.min(bytes.byteLength - 8, 512 * 1024);
    for (let offset = 4; offset < limit; offset += 1) {
      if (
        bytes[offset] === 0x6d &&
        bytes[offset + 1] === 0x76 &&
        bytes[offset + 2] === 0x68 &&
        bytes[offset + 3] === 0x64
      ) {
        // mvhd box: version(1) flags(3), then timescale/duration depending on version.
        const version = bytes[offset + 4];
        if (version === 0) {
          const timescale = view.getUint32(offset + 8 + 8, false);
          const duration = view.getUint32(offset + 8 + 12, false);
          if (timescale > 0 && duration > 0) result.durationSeconds = duration / timescale;
        } else {
          const timescale = view.getUint32(offset + 8 + 16, false);
          const duration = Number(view.getBigUint64(offset + 8 + 20, false));
          if (timescale > 0 && duration > 0) result.durationSeconds = duration / timescale;
        }
        break;
      }
    }
    for (let offset = 4; offset < limit; offset += 1) {
      if (
        bytes[offset] === 0x74 &&
        bytes[offset + 1] === 0x6b &&
        bytes[offset + 2] === 0x68 &&
        bytes[offset + 3] === 0x64
      ) {
        // tkhd: width/height fixed 16.16 at the end of the box (offset + 76 / 80 from box type).
        const base = offset + 4;
        const widthOffset = bytes[offset - 4] === 0x00 ? base + 72 : base + 84;
        if (widthOffset + 8 <= bytes.byteLength - 4) {
          const version = bytes[offset + 4];
          const widthPos = version === 1 ? offset + 4 + 4 + 84 : offset + 4 + 4 + 72;
          const heightPos = widthPos + 4;
          if (heightPos + 4 <= bytes.byteLength) {
            const width = view.getUint32(widthPos, false) / 65536;
            const height = view.getUint32(heightPos, false) / 65536;
            if (width > 0 && height > 0) {
              result.width = Math.round(width);
              result.height = Math.round(height);
              break;
            }
          }
        }
      }
    }
  } catch {
    return result;
  }
  return result;
}
