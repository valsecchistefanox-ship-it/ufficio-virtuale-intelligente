import { extractZipEntry, inspectZipArchive } from "./zip";
import { decodeTextBytes, decodeXmlEntities, normalizeText, truncateText } from "./text";

export function docxXmlToText(xml: string): string {
  const withStructure = xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    .replace(/<w:cr\b[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, " ")
    .replace(/<[^>]+>/g, "");
  return normalizeText(decodeXmlEntities(withStructure));
}

function extractSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let si: RegExpExecArray | null;
  while ((si = siRe.exec(xml)) && strings.length < 20000) {
    const inner = si[1] ?? "";
    const parts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(inner))) {
      parts.push(decodeXmlEntities(t[1] ?? ""));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function extractSheetNames(workbookXml: string): string[] {
  const names: string[] = [];
  const re = /<sheet\b[^>]*\bname="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(workbookXml)) && names.length < 200) {
    names.push(decodeXmlEntities(match[1] ?? ""));
  }
  return names;
}

function parseWorksheet(xml: string, shared: string[], sheetName: string): string {
  const lines: string[] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(xml)) && lines.length < 5000) {
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cell: RegExpExecArray | null;
    while ((cell = cellRe.exec(row[1] ?? "")) && cells.length < 200) {
      const attrs = cell[1] ?? "";
      const inner = cell[2] ?? "";
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? "";
      let value = "";
      if (type === "inlineStr") {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let t: RegExpExecArray | null;
        while ((t = tRe.exec(inner))) value += decodeXmlEntities(t[1] ?? "");
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "";
        if (type === "s") {
          const index = Number.parseInt(v, 10);
          value = Number.isFinite(index) ? (shared[index] ?? "") : "";
        } else {
          value = decodeXmlEntities(v);
        }
      }
      cells.push(value.replace(/\s+/g, " ").trim());
    }
    if (cells.some((cell) => cell.length > 0)) lines.push(cells.join("\t"));
  }
  return lines.length ? `[${sheetName}]\n${lines.join("\n")}` : "";
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const entries = inspectZipArchive(bytes);
  const documentEntry = entries.find((entry) => entry.name === "word/document.xml");
  if (!documentEntry) return "";
  const xmlBytes = await extractZipEntry(bytes, documentEntry);
  return docxXmlToText(decodeTextBytes(xmlBytes));
}

export async function extractXlsxText(bytes: Uint8Array): Promise<string> {
  const entries = inspectZipArchive(bytes);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const sharedEntry = byName.get("xl/sharedStrings.xml");
  const shared = sharedEntry
    ? extractSharedStrings(decodeTextBytes(await extractZipEntry(bytes, sharedEntry)))
    : [];
  const workbookEntry = byName.get("xl/workbook.xml");
  const sheetNames = workbookEntry
    ? extractSheetNames(decodeTextBytes(await extractZipEntry(bytes, workbookEntry)))
    : [];
  const sheets = entries
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name))
    .sort((a, b) => {
      const na = Number.parseInt(a.name.match(/sheet(\d+)\.xml$/)?.[1] ?? "0", 10);
      const nb = Number.parseInt(b.name.match(/sheet(\d+)\.xml$/)?.[1] ?? "0", 10);
      return na - nb;
    })
    .slice(0, 25);
  const parts: string[] = [];
  for (let index = 0; index < sheets.length; index += 1) {
    const entry = sheets[index]!;
    const xml = decodeTextBytes(await extractZipEntry(bytes, entry));
    const name = sheetNames[index] ?? `Foglio ${index + 1}`;
    const parsed = parseWorksheet(xml, shared, name);
    if (parsed) parts.push(parsed);
  }
  return normalizeText(parts.join("\n\n"));
}

export async function extractZipText(
  bytes: Uint8Array,
): Promise<{ text: string; summary: string }> {
  const entries = inspectZipArchive(bytes);
  const files = entries.filter((entry) => !entry.isDirectory);
  const summary = files
    .slice(0, 80)
    .map((entry) => `${entry.name} (${Math.max(1, Math.round(entry.uncompressedSize / 1024))} KB)`)
    .join("\n");
  const parts: string[] = [];
  const textExtensions = new Set([
    "txt",
    "csv",
    "json",
    "xml",
    "html",
    "htm",
    "md",
    "rtf",
    "svg",
    "log",
    "yaml",
    "yml",
  ]);
  let extracted = 0;
  let totalChars = 0;
  for (const entry of files) {
    if (extracted >= 25 || totalChars >= 150_000) break;
    const lower = entry.name.toLowerCase();
    const ext = lower.split(".").pop() ?? "";
    if (lower.includes("/") && lower.startsWith("__macosx")) continue;
    if (!textExtensions.has(ext)) continue;
    const data = await extractZipEntry(bytes, entry);
    if (data.byteLength > 2 * 1024 * 1024) continue;
    const text = normalizeText(decodeTextBytes(data));
    if (!text) continue;
    const limited = truncateText(text, 20_000);
    parts.push(`=== ${entry.name} ===\n${limited}`);
    totalChars += limited.length;
    extracted += 1;
  }
  return {
    text: normalizeText(
      [`Contenuto archivio ZIP (${files.length} file):`, summary, "", ...parts].join("\n"),
    ),
    summary,
  };
}
