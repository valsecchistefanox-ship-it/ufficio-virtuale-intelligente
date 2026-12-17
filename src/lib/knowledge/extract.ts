import type { FormatInfo } from "./validation";
import { normalizeExtension } from "./validation";
import { extractDocxText, extractXlsxText, extractZipText } from "./parsers/office";
import { extractTextFromPdfContent, extractPdfText } from "./parsers/pdf";
import {
  decodeTextBytes,
  extractLegacyOfficeStrings,
  htmlToText,
  normalizeText,
  rtfToText,
  svgToText,
  truncateText,
  xmlToText,
} from "./parsers/text";

export interface DocumentTextExtraction {
  text: string;
  method: string;
  needsOcr: boolean;
  warnings: string[];
}

const MAX_EXTRACTED_CHARS = 400_000;

export async function extractDocumentText(
  bytes: Uint8Array,
  format: FormatInfo,
): Promise<DocumentTextExtraction> {
  const ext = normalizeExtension(format.ext);
  let text = "";
  let method = ext;
  const warnings: string[] = [];
  let needsOcr = false;

  if (ext === "pdf") {
    const pdf = await extractPdfText(bytes);
    text = pdf.text;
    method = `pdf_${pdf.method}`;
    needsOcr = pdf.text.length < 20;
    if (needsOcr) {
      warnings.push(
        "Il PDF non contiene un livello di testo estraibile: serve OCR (provider vision configurato).",
      );
    }
  } else if (ext === "docx") {
    text = await extractDocxText(bytes);
    if (!text) warnings.push("Nessun testo trovato nel documento DOCX.");
  } else if (ext === "xlsx") {
    text = await extractXlsxText(bytes);
    if (!text) warnings.push("Nessun valore trovato nel foglio XLSX.");
  } else if (ext === "zip") {
    const zip = await extractZipText(bytes);
    text = zip.text;
  } else if (ext === "doc" || ext === "xls") {
    text = extractLegacyOfficeStrings(bytes);
    method = `${ext}_best_effort`;
    warnings.push(
      "Formato Office legacy: estrazione best-effort del testo; per risultati completi converti in DOCX/XLSX.",
    );
  } else if (ext === "rtf") {
    text = rtfToText(decodeTextBytes(bytes));
  } else if (ext === "html") {
    text = htmlToText(decodeTextBytes(bytes));
  } else if (ext === "svg") {
    text = svgToText(decodeTextBytes(bytes));
  } else if (ext === "xml") {
    text = xmlToText(decodeTextBytes(bytes));
  } else if (ext === "json") {
    const raw = decodeTextBytes(bytes);
    try {
      text = normalizeText(JSON.stringify(JSON.parse(raw), null, 2));
    } catch {
      text = normalizeText(raw);
      warnings.push("JSON non valido: estratto come testo semplice.");
    }
  } else if (ext === "csv" || ext === "txt" || ext === "md") {
    text = normalizeText(decodeTextBytes(bytes));
  } else {
    warnings.push(`Estrazione testuale non applicabile al formato ${format.label}.`);
  }

  const limited = truncateText(normalizeText(text), MAX_EXTRACTED_CHARS);
  return { text: limited, method, needsOcr, warnings };
}

export interface ExtractedMeasure {
  raw: string;
  width?: number;
  height?: number;
  depth?: number;
  unit: string;
}

export interface ExtractedPrice {
  raw: string;
  amount: number;
  currency: string;
}

export interface ExtractedFacts {
  summary: string;
  measures: ExtractedMeasure[];
  prices: ExtractedPrice[];
  productCodes: string[];
  dates: string[];
  emails: string[];
  phones: string[];
  materials: string[];
}

const MATERIAL_KEYWORDS = [
  "pvc",
  "alluminio",
  "legno",
  "vetro",
  "stratificato",
  "temperato",
  "basso emissivo",
  "acciaio",
  "inox",
  "ottone",
  "silicone",
  "anodizzato",
  "verniciato",
  "cerniera",
  "maniglia",
  "serratura",
  "zanzariera",
  "binario",
  "motore",
  "parapetto",
  "box doccia",
  "serramento",
  "finestra",
  "porta",
  "persiana",
  "tapparella",
];

function parseDecimal(value: string): number {
  const cleaned = value.trim();
  if (cleaned.includes(",") && cleaned.includes(".")) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot)
      return Number.parseFloat(cleaned.replaceAll(".", "").replace(",", "."));
    return Number.parseFloat(cleaned.replaceAll(",", ""));
  }
  if (cleaned.includes(",")) {
    const parts = cleaned.split(",");
    if (parts.length > 2) return Number.parseFloat(cleaned.replaceAll(",", ""));
    return Number.parseFloat(cleaned.replace(",", "."));
  }
  if (cleaned.includes(".")) {
    const parts = cleaned.split(".");
    if (parts.length > 2) return Number.parseFloat(cleaned.replaceAll(".", ""));
    if ((parts[1] ?? "").length === 3) return Number.parseFloat(cleaned.replaceAll(".", ""));
    return Number.parseFloat(cleaned);
  }
  return Number.parseFloat(cleaned);
}

/** Deterministic fact extraction from document text. Never invents data. */
export function extractFacts(text: string): ExtractedFacts {
  const source = text.slice(0, 250_000);
  const normalized = normalizeText(source);
  const summary = truncateText(normalized.replace(/\s+/g, " "), 360);
  const measures: ExtractedMeasure[] = [];
  const seenMeasures = new Set<string>();
  const measureRe =
    /(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*(?:x|×|\*)\s*(\d+(?:[.,]\d+)?)(?:\s*(?:x|×|\*)\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)?/gi;
  let match: RegExpExecArray | null;
  while ((match = measureRe.exec(source)) && measures.length < 40) {
    const raw = match[0].replace(/\s+/g, " ").trim();
    const key = raw.toLowerCase();
    if (seenMeasures.has(key)) continue;
    const width = parseDecimal(match[1] ?? "");
    const height = parseDecimal(match[2] ?? "");
    const depth = match[3] ? parseDecimal(match[3]) : undefined;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) continue;
    if (Math.max(width, height) > 100_000) continue;
    seenMeasures.add(key);
    measures.push({
      raw,
      width,
      height,
      ...(depth !== undefined && Number.isFinite(depth) ? { depth } : {}),
      unit: match[4]?.toLowerCase() ?? "",
    });
  }
  // Single measurements with explicit mm/cm unit.
  const singleRe = /(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/gi;
  while ((match = singleRe.exec(source)) && measures.length < 60) {
    const raw = match[0].replace(/\s+/g, " ").trim();
    const key = `single:${raw.toLowerCase()}`;
    if (seenMeasures.has(key)) continue;
    const value = parseDecimal(match[1] ?? "");
    if (!Number.isFinite(value) || value <= 0 || value > 100_000) continue;
    seenMeasures.add(key);
    measures.push({ raw, unit: (match[2] ?? "").toLowerCase() });
  }

  const prices: ExtractedPrice[] = [];
  const seenPrices = new Set<string>();
  const priceNumber = "\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
  // Supports both "€ 850,00" and "850,00 €" / "850 EUR" without double-counting.
  const priceRe = new RegExp(`(?:€\\s*(${priceNumber})|(${priceNumber})\\s*(?:€|EUR\\b))`, "gi");
  while ((match = priceRe.exec(source)) && prices.length < 30) {
    const raw = match[0].replace(/\s+/g, " ").trim();
    const amount = parseDecimal(match[1] ?? match[2] ?? "");
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) continue;
    if (seenPrices.has(`${amount}`)) continue;
    seenPrices.add(`${amount}`);
    prices.push({ raw, amount, currency: "EUR" });
  }

  const productCodes: string[] = [];
  const seenCodes = new Set<string>();
  const codeRe = /\b(?:[A-Z]{2,}[A-Z0-9]*(?:[-_/][A-Z0-9]{1,}){1,}|[A-Z]{2,}\d{2,}[A-Z0-9-]*)\b/g;
  while ((match = codeRe.exec(source)) && productCodes.length < 30) {
    const code = match[0];
    if (code.length < 4 || code.length > 40) continue;
    if (["HTTP", "HTTPS", "WWW", "EMAIL", "PEC", "IBAN"].includes(code)) continue;
    if (seenCodes.has(code)) continue;
    seenCodes.add(code);
    productCodes.push(code);
  }

  const dates: string[] = [];
  const seenDates = new Set<string>();
  const isoRe = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
  while ((match = isoRe.exec(source)) && dates.length < 20) {
    const iso = match[0];
    if (!seenDates.has(iso)) {
      seenDates.add(iso);
      dates.push(iso);
    }
  }
  const itDateRe = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g;
  while ((match = itDateRe.exec(source)) && dates.length < 30) {
    const day = (match[1] ?? "").padStart(2, "0");
    const month = (match[2] ?? "").padStart(2, "0");
    const iso = `${match[3]}-${month}-${day}`;
    if (!seenDates.has(iso)) {
      seenDates.add(iso);
      dates.push(iso);
    }
  }

  const emails = Array.from(
    new Set(
      (source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])
        .map((value) => value.toLowerCase())
        .slice(0, 15),
    ),
  );
  const phones = Array.from(
    new Set(
      (
        source.match(
          /(?:\+39[\s.-]?)?(?:0\d{1,3}[\s./-]?\d{5,8}|3\d{2}[\s.-]?\d{3}[\s.-]?\d{4})\b/g,
        ) ?? []
      )
        .map((value) => value.replace(/\s+/g, " ").trim())
        .slice(0, 15),
    ),
  );
  const lower = source.toLowerCase();
  const materials = MATERIAL_KEYWORDS.filter((keyword) => lower.includes(keyword)).slice(0, 25);

  return { summary, measures, prices, productCodes, dates, emails, phones, materials };
}

export function normalizeEntityName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Finds client/job names mentioned in text. Only exact normalized name matches. */
export function matchEntitiesInText(
  text: string,
  clients: Array<{ id: string; name: string }>,
  jobs: Array<{ id: string; title: string }>,
): { clientIds: string[]; jobIds: string[] } {
  const haystack = ` ${normalizeEntityName(text)} `;
  const clientIds = clients
    .filter((client) => {
      const key = normalizeEntityName(client.name);
      return key.length >= 3 && haystack.includes(` ${key} `);
    })
    .map((client) => client.id);
  const jobIds = jobs
    .filter((job) => {
      const key = normalizeEntityName(job.title);
      return key.length >= 4 && haystack.includes(` ${key} `);
    })
    .map((job) => job.id);
  return { clientIds, jobIds };
}

/** Used by tests and processor when a PDF was parsed via direct helper. */
export function extractPlainPdfTextForTest(content: string): string {
  return extractTextFromPdfContent(content);
}
