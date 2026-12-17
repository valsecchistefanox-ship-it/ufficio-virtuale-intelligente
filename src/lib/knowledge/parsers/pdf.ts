import { normalizeText } from "./text";

export interface PdfExtraction {
  text: string;
  streamsDecoded: number;
  method: "text_layer" | "none";
}

const MAX_STREAM_OUTPUT = 12 * 1024 * 1024;
const MAX_TOTAL_OUTPUT = 32 * 1024 * 1024;

async function inflatePdfStream(data: Uint8Array): Promise<Uint8Array | null> {
  for (const format of ["deflate", "deflate-raw"] as const) {
    try {
      if (typeof DecompressionStream === "undefined") return null;
      const inputStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(data);
          controller.close();
        },
      });
      const stream = inputStream.pipeThrough(
        new DecompressionStream(format) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
      );
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      let aborted = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > MAX_STREAM_OUTPUT) {
          aborted = true;
          await reader.cancel().catch(() => undefined);
          break;
        }
        chunks.push(value);
      }
      if (aborted) continue;
      const result = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return result;
    } catch {
      // Try the next zlib variant.
    }
  }
  return null;
}

function decodePdfLiteral(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i]!;
    if (char !== "\\") {
      out += char;
      continue;
    }
    i += 1;
    const next = raw[i];
    if (next === undefined) break;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "\t";
    else if (next === "b") out += "\b";
    else if (next === "f") out += "\f";
    else if (next === "(" || next === ")" || next === "\\") out += next;
    else if (next === "\n") {
      // line continuation
    } else if (next === "\r") {
      if (raw[i + 1] === "\n") i += 1;
    } else if (/[0-7]/.test(next)) {
      let octal = next;
      for (let j = 0; j < 2; j += 1) {
        const digit = raw[i + 1];
        if (digit && /[0-7]/.test(digit)) {
          octal += digit;
          i += 1;
        } else break;
      }
      out += String.fromCharCode(Number.parseInt(octal, 8));
    } else {
      out += next;
    }
  }
  return out;
}

function decodePdfHex(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "");
  const padded = cleaned.length % 2 === 0 ? cleaned : `${cleaned}0`;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = new Uint8Array(bytes.length - 2);
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      swapped[i - 2] = bytes[i + 1]!;
      swapped[i - 1] = bytes[i]!;
    }
    return new TextDecoder("utf-16le").decode(swapped);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function decodePdfString(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
    return decodePdfLiteral(trimmed.slice(1, -1));
  }
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    return decodePdfHex(trimmed.slice(1, -1));
  }
  return "";
}

function decodePdfStringArray(rawArray: string): string {
  const body = rawArray.trim().replace(/^\[/, "").replace(/\]$/, "");
  let out = "";
  const tokenRe = /\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(body))) {
    const token = match[0];
    if (token.startsWith("(") || token.startsWith("<")) {
      out += decodePdfString(token);
    } else {
      const number = Number.parseFloat(token);
      if (Number.isFinite(number) && number < -180) out += " ";
    }
  }
  return out;
}

/** Extracts text from PDF content streams (uncompressed or FlateDecode). */
export function extractTextFromPdfContent(content: string): string {
  const lines: string[] = [];
  const blockRe = /BT([\s\S]*?)ET/g;
  let block: RegExpExecArray | null;
  const operatorRe =
    /\[((?:\\.|[^\]])*)\]\s*TJ|((?:\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>))\s*(?:Tj|'|")|(T\*|Td|TD|TD|Tm)/g;
  while ((block = blockRe.exec(content))) {
    const segment = block[1] ?? "";
    let line = "";
    let match: RegExpExecArray | null;
    operatorRe.lastIndex = 0;
    while ((match = operatorRe.exec(segment))) {
      if (match[1] !== undefined) {
        line += decodePdfStringArray(`[${match[1]}]`);
      } else if (match[2] !== undefined) {
        line += decodePdfString(match[2]);
      } else if (match[3] !== undefined) {
        if (line.trim()) lines.push(line);
        line = "";
      }
    }
    if (line.trim()) lines.push(line);
  }
  return normalizeText(lines.join("\n"));
}

export async function extractPdfText(bytes: Uint8Array): Promise<PdfExtraction> {
  const latin = new TextDecoder("latin1").decode(bytes);
  const parts: string[] = [];
  let streamsDecoded = 0;
  let total = 0;

  // Direct (uncompressed) content blocks.
  const directText = extractTextFromPdfContent(latin);
  if (directText) parts.push(directText);

  // FlateDecode streams.
  let cursor = 0;
  while (cursor < latin.length && total < MAX_TOTAL_OUTPUT) {
    const streamIndex = latin.indexOf("stream", cursor);
    if (streamIndex < 0) break;
    const endIndex = latin.indexOf("endstream", streamIndex + 6);
    if (endIndex < 0) break;
    cursor = endIndex + 9;
    const dictStart = Math.max(0, latin.lastIndexOf("<<", streamIndex));
    const dict = latin.slice(dictStart, streamIndex);
    if (!/\/FlateDecode\b/.test(dict)) continue;
    if (/\/Length\s+\d+\s+\d+\s+R/.test(dict)) {
      // Indirect length: still try with the raw slice up to endstream.
    }
    let dataStart = streamIndex + 6;
    if (latin[dataStart] === "\r") dataStart += 1;
    if (latin[dataStart] === "\n") dataStart += 1;
    let dataEnd = endIndex;
    while (dataEnd > dataStart && (latin[dataEnd - 1] === "\n" || latin[dataEnd - 1] === "\r")) {
      dataEnd -= 1;
    }
    if (dataEnd - dataStart <= 0 || dataEnd - dataStart > 25 * 1024 * 1024) continue;
    const compressed = new Uint8Array(dataEnd - dataStart);
    for (let i = dataStart; i < dataEnd; i += 1) compressed[i - dataStart] = bytes[i]!;
    const inflated = await inflatePdfStream(compressed);
    if (!inflated) continue;
    streamsDecoded += 1;
    total += inflated.byteLength;
    const decoded = new TextDecoder("latin1").decode(inflated);
    const text = extractTextFromPdfContent(decoded);
    if (text) parts.push(text);
  }

  const text = normalizeText(parts.join("\n\n"));
  return {
    text,
    streamsDecoded,
    method: text.length >= 20 ? "text_layer" : "none",
  };
}
