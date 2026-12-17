/** Text/document parsing helpers. Everything here treats uploaded content as
 * untrusted data: no markup is rendered and no script is ever executed. */

export function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = new Uint8Array(bytes.length - 2);
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      swapped[i - 2] = bytes[i + 1]!;
      swapped[i - 1] = bytes[i]!;
    }
    return new TextDecoder("utf-16le").decode(swapped);
  }
  const start =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const body = bytes.subarray(start);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1252").decode(body);
  }
}

export function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Converts HTML to readable text without executing or embedding active content. */
export function htmlToText(html: string): string {
  const withoutActive = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withBreaks = withoutActive
    .replace(/<\s*(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)\s*\/?>/gi, "\n")
    .replace(/<\s*(?:td|th)\b[^>]*>/gi, "\t")
    .replace(/<[^>]+>/g, " ");
  return normalizeText(decodeXmlEntities(withBreaks));
}

/** Strips generic XML tags while keeping text and basic structure. */
export function xmlToText(xml: string): string {
  const withoutActive = xml
    .replace(/<\?[\s\S]*?\?>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ");
  return normalizeText(decodeXmlEntities(withoutActive));
}

/** Safe SVG text extraction: only text/title/desc nodes, never attributes or markup. */
export function svgToText(svg: string): string {
  const texts: string[] = [];
  const re = /<(?:text|tspan|title|desc)\b[^>]*>([\s\S]*?)<\/(?:text|tspan|title|desc)>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(svg)) && texts.length < 5000) {
    const value = normalizeText(decodeXmlEntities((match[1] ?? "").replace(/<[^>]+>/g, " ")));
    if (value) texts.push(value);
  }
  return texts.join("\n");
}

export function rtfToText(rtf: string): string {
  let text = rtf
    .replace(/\\par[d]?\b/g, "\n")
    .replace(/\\tab\b/g, "\t")
    .replace(/\\line\b/g, "\n")
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => {
      const value = Number.parseInt(code, 10);
      return value >= 0 && value <= 0xffff ? String.fromCharCode(value) : " ";
    })
    .replace(/\\[a-zA-Z]+-?\d* ?/g, " ")
    .replace(/[{}]/g, "");
  text = text.replace(/\r/g, "\n");
  return normalizeText(text);
}

export function normalizeText(value: string): string {
  return (
    value
      .replace(/\r\n?/g, "\n")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

export function truncateText(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 20)).trimEnd()}\n…[testo troncato]`;
}

/** Best-effort extraction of readable strings from legacy binary Office files. */
export function extractLegacyOfficeStrings(bytes: Uint8Array): string {
  const latin = new TextDecoder("latin1").decode(bytes);
  const asciiRuns = latin.match(/[\x20-\x7e]{4,}/g) ?? [];
  const utf16Runs: string[] = [];
  for (let offset = 0; offset + 1 < Math.min(bytes.length, 4 * 1024 * 1024); offset += 1) {
    const code = bytes[offset]! | (bytes[offset + 1]! << 8);
    if (code >= 0x20 && code < 0x7f) {
      let cursor = offset;
      let run = "";
      while (cursor + 1 < bytes.length) {
        const next = bytes[cursor]! | (bytes[cursor + 1]! << 8);
        if (next < 0x20 || next >= 0x7f) break;
        run += String.fromCharCode(next);
        cursor += 2;
      }
      if (run.length >= 4) {
        utf16Runs.push(run);
        offset = cursor - 1;
      }
    }
  }
  const asciiFiltered = asciiRuns
    .filter((run) => /[a-zA-ZÀ-ÿ]{3}/.test(run) && !/^[\W_]+$/.test(run))
    .slice(0, 4000);
  const utf16Filtered = utf16Runs.filter((run) => /[a-zA-ZÀ-ÿ]{3}/.test(run)).slice(0, 4000);
  return normalizeText([...new Set([...utf16Filtered, ...asciiFiltered])].join("\n"));
}
