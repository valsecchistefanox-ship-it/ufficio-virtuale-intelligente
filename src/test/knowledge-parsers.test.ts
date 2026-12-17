import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import {
  FileValidationError,
  MAX_FILE_BYTES,
  detectImageDimensions,
  detectMimeFromBytes,
  detectVideoMetadata,
  formatForFileName,
  maxBytesFor,
  sanitizeFileName,
  validateFileBytes,
} from "@/lib/knowledge/validation";
import { inspectZipArchive, readZipEntries, ZipSafetyError } from "@/lib/knowledge/parsers/zip";
import { extractDocxText, extractXlsxText, extractZipText } from "@/lib/knowledge/parsers/office";
import {
  decodeTextBytes,
  htmlToText,
  normalizeText,
  rtfToText,
  svgToText,
  xmlToText,
} from "@/lib/knowledge/parsers/text";
import { extractPdfText, extractTextFromPdfContent } from "@/lib/knowledge/parsers/pdf";
import {
  extractDocumentText,
  extractFacts,
  extractPlainPdfTextForTest,
  matchEntitiesInText,
  normalizeEntityName,
} from "@/lib/knowledge/extract";
import { FORMATS } from "@/lib/knowledge/validation";

const encoder = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

interface ZipInput {
  name: string;
  data: string | Uint8Array;
  method?: number;
  flags?: number;
  declaredUncompressed?: number;
}

/** Minimal ZIP writer used only to exercise the parser safely in tests. */
function buildZip(entries: ZipInput[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;
  for (const entry of entries) {
    const raw = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const method = entry.method ?? 8;
    const compressed =
      method === 8 ? new Uint8Array(deflateRawSync(raw)) : method === 0 ? raw : raw;
    const name = encoder.encode(entry.name);
    const flags = entry.flags ?? 0;
    const uncompressedSize = entry.declaredUncompressed ?? raw.byteLength;

    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(flags),
      u16(method),
      u32(0),
      u32(0),
      u32(compressed.byteLength),
      u32(uncompressedSize),
      u16(name.byteLength),
      u16(0),
      name,
      compressed,
    ]);
    localParts.push(local);

    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(flags),
      u16(method),
      u32(0),
      u32(0),
      u32(compressed.byteLength),
      u32(uncompressedSize),
      u16(name.byteLength),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(localOffset),
      name,
    ]);
    centralParts.push(central);
    localOffset += local.byteLength;
  }
  const centralDirectory = concat(centralParts);
  const eocd = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDirectory.byteLength),
    u32(localOffset),
    u16(0),
  ]);
  return concat([...localParts, centralDirectory, eocd]);
}

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

function jpegBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0, 0, 0]);
  const view = new DataView(bytes.buffer);
  view.setUint16(7, height, false);
  view.setUint16(9, width, false);
  return bytes;
}

describe("file validation & safety", () => {
  it("maps supported formats and rejects unsupported extensions", () => {
    expect(formatForFileName("Preventivo.PDF")?.mime).toBe("application/pdf");
    expect(formatForFileName("foto.jpeg")?.ext).toBe("jpeg");
    expect(formatForFileName("video.mp4")?.mediaType).toBe("video");
    expect(formatForFileName("script.exe")).toBeNull();
    expect(formatForFileName("senzaestensione")).toBeNull();
    expect(maxBytesFor(FORMATS["mp4"]!)).toBe(150 * 1024 * 1024);
    expect(maxBytesFor(FORMATS["zip"]!)).toBe(50 * 1024 * 1024);
    expect(MAX_FILE_BYTES.image).toBe(15 * 1024 * 1024);
  });

  it("sanitizes traversal, controls and oversized names", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("..\\..\\cartella\\foto 1.jpg")).toBe("foto_1.jpg");
    expect(sanitizeFileName("bad\u0000name\u007f.txt")).toBe("badname.txt");
    expect(sanitizeFileName("...")).toBe("file");
    expect(sanitizeFileName(`${"a".repeat(400)}.txt`).length).toBeLessThanOrEqual(140);
  });

  it("validates real content against extension and reports MIME mismatch warnings", () => {
    const text = encoder.encode("Preventivo cliente Rossi: finestra 1200 x 1500 mm");
    const valid = validateFileBytes({
      bytes: text,
      fileName: "preventivo.txt",
      declaredMime: "text/plain",
    });
    expect(valid.mime).toBe("text/plain");
    expect(valid.warnings).toEqual([]);

    const withAlias = validateFileBytes({
      bytes: text,
      fileName: "preventivo.csv",
      declaredMime: "application/vnd.ms-excel",
    });
    expect(withAlias.warnings[0]).toContain("Tipo dichiarato");

    expect(() =>
      validateFileBytes({
        bytes: encoder.encode("not a pdf at all"),
        fileName: "finto.pdf",
        declaredMime: "application/pdf",
      }),
    ).toThrowError(FileValidationError);

    expect(() =>
      validateFileBytes({
        bytes: pngBytes(10, 10),
        fileName: "mascherato.pdf",
        declaredMime: "application/pdf",
      }),
    ).toThrowError(/estension|contenuto/i);

    expect(() =>
      validateFileBytes({ bytes: new Uint8Array(), fileName: "vuoto.txt" }),
    ).toThrowError(/vuoto/i);
    expect(() => validateFileBytes({ bytes: text, fileName: "virus.exe" })).toThrowError(
      /Formato non supportato/i,
    );
  });

  it("detects image dimensions from headers and MP4 metadata", () => {
    expect(detectMimeFromBytes(pngBytes(640, 480), "x.png")).toBe("image/png");
    expect(detectMimeFromBytes(jpegBytes(800, 600), "x.jpg")).toBe("image/jpeg");
    expect(detectImageDimensions(pngBytes(640, 480), "image/png")).toEqual({
      width: 640,
      height: 480,
    });
    expect(detectImageDimensions(jpegBytes(800, 600), "image/jpeg")).toEqual({
      width: 800,
      height: 600,
    });
    expect(detectImageDimensions(new Uint8Array([1, 2, 3]), "image/jpeg")).toBeNull();

    const mp4 = new Uint8Array(80);
    const view = new DataView(mp4.buffer);
    mp4.set([0x6d, 0x76, 0x68, 0x64], 4); // "mvhd" tag
    view.setUint32(20, 1000, false);
    view.setUint32(24, 5000, false);
    expect(detectVideoMetadata(mp4).durationSeconds).toBeCloseTo(5, 5);
  });

  it("rejects active SVG content but accepts static SVG text", () => {
    const safe = encoder.encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><text>Misure 120 cm</text></svg>',
    );
    expect(
      validateFileBytes({ bytes: safe, fileName: "disegno.svg", declaredMime: "image/svg+xml" })
        .mime,
    ).toBe("image/svg+xml");
    expect(svgToText(new TextDecoder().decode(safe))).toBe("Misure 120 cm");

    for (const payload of [
      '<svg onload="alert(1)"><text>x</text></svg>',
      "<svg><script>alert(1)</script></svg>",
      '<svg><a href="https://evil.example">x</a></svg>',
      '<svg><use href="#x"/></svg>',
      "<svg><foreignObject><p>x</p></foreignObject></svg>",
    ]) {
      expect(() =>
        validateFileBytes({
          bytes: encoder.encode(payload),
          fileName: "evil.svg",
          declaredMime: "image/svg+xml",
        }),
      ).toThrowError(/SVG non sicuro/);
    }
  });
});

describe("ZIP safety and document parsing", () => {
  it("accepts a clean zip and extracts selected text entries", async () => {
    const zip = buildZip([
      { name: "note.txt", data: "Ciao dal file di testo" },
      { name: "sub/preventivo.csv", data: "voce;importo\nfinestra;850" },
      { name: "binario.dat", data: new Uint8Array([0, 1, 2, 3]) },
    ]);
    const entries = inspectZipArchive(zip);
    expect(entries.map((entry) => entry.name)).toContain("note.txt");
    const files = await readZipEntries(zip);
    expect(new TextDecoder().decode(files.get("note.txt"))).toBe("Ciao dal file di testo");
    const summary = await extractZipText(zip);
    expect(summary.text).toContain("Contenuto archivio ZIP (3 file)");
    expect(summary.text).toContain("Ciao dal file di testo");
    expect(summary.text).toContain("finestra;850");
  });

  it("rejects path traversal, encryption, unsupported methods and ZIP bombs", () => {
    expect(() => inspectZipArchive(buildZip([{ name: "../evil.txt", data: "x" }]))).toThrowError(
      ZipSafetyError,
    );
    expect(() => inspectZipArchive(buildZip([{ name: "/abs.txt", data: "x" }]))).toThrowError(
      /non sicuro/,
    );
    expect(() =>
      inspectZipArchive(buildZip([{ name: "secret.txt", data: "x", flags: 0x1 }])),
    ).toThrowError(/password/);
    expect(() =>
      inspectZipArchive(buildZip([{ name: "weird.txt", data: "x", method: 12 }])),
    ).toThrowError(/Metodo di compressione/);
    // Declares 10 MB uncompressed with 4 bytes compressed: ratio check trips.
    const bomb = buildZip([
      { name: "bomb.txt", data: "aaaa", method: 8, declaredUncompressed: 10 * 1024 * 1024 },
    ]);
    expect(() => inspectZipArchive(bomb)).toThrowError(/ZIP bomb|troppo grande/i);
    expect(() => inspectZipArchive(new Uint8Array([1, 2, 3]))).toThrowError(ZipSafetyError);
  });

  it("extracts DOCX and XLSX text from safe ZIP containers", async () => {
    const docx = buildZip([
      {
        name: "word/document.xml",
        data: '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Preventivo finestra</w:t></w:r></w:p><w:p><w:r><w:t>Misure 1200 x 1500 mm &amp; PVC</w:t></w:r></w:p></w:body></w:document>',
      },
    ]);
    const docxText = await extractDocxText(docx);
    expect(docxText).toContain("Preventivo finestra");
    expect(docxText).toContain("Misure 1200 x 1500 mm & PVC");

    const xlsx = buildZip([
      {
        name: "xl/sharedStrings.xml",
        data: "<sst><si><t>Cliente</t></si><si><t>Rossi</t></si></sst>",
      },
      {
        name: "xl/workbook.xml",
        data: '<workbook><sheets><sheet name="Preventivi"/></sheets></workbook>',
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c><v>850</v></c></row></sheetData></worksheet>',
      },
    ]);
    const xlsxText = await extractXlsxText(xlsx);
    expect(xlsxText).toContain("[Preventivi]");
    expect(xlsxText).toContain("Cliente Rossi");
    expect(xlsxText).toContain("850");

    const infoFormat = formatForFileName("preventivo.docx")!;
    const extracted = await extractDocumentText(docx, infoFormat);
    expect(extracted.text).toContain("Preventivo finestra");
    expect(extracted.method).toBe("docx");
  });
});

describe("text, PDF and fact extraction", () => {
  it("decodes encodings and converts HTML/XML/RTF safely", () => {
    expect(decodeTextBytes(encoder.encode("\uFEFFCiao"))).toBe("Ciao");
    expect(decodeTextBytes(new Uint8Array([0xff, 0xfe, 0x43, 0x00, 0x69, 0x00]))).toBe("Ci");
    expect(decodeTextBytes(new Uint8Array([0x63, 0x61, 0x66, 0xe8]))).toBe("cafè");
    expect(
      htmlToText(
        "<html><head><style>.x{color:red}</style><script>alert(1)</script></head><body><p>Ciao &amp; benvenuti</p><script>evil()</script></body></html>",
      ),
    ).toBe("Ciao & benvenuti");
    expect(xmlToText("<root><item>Misure &lt; 200</item></root>")).toContain("Misure < 200");
    expect(rtfToText("{\\rtf1\\ansi Ciao\\par Finestra 120x150}")).toContain("Ciao");
  });

  it("extracts text from direct and Flate-compressed PDF content", async () => {
    expect(extractTextFromPdfContent("BT /F1 12 Tf (Ciao mondo) Tj ET")).toBe("Ciao mondo");
    expect(extractPlainPdfTextForTest("BT [(Preventivo) -10 (Rossi)] TJ ET")).toContain(
      "Preventivo",
    );
    const { deflateSync } = await import("node:zlib");
    const stream = new Uint8Array(deflateSync(Buffer.from("BT (Finestra PVC 1200 mm) Tj ET")));
    const header = encoder.encode("%PDF-1.4\n1 0 obj << /Filter /FlateDecode >>\nstream\n");
    const footer = encoder.encode("\nendstream\nendobj\n%%EOF");
    const pdf = concat([header, stream, footer]);
    const extracted = await extractPdfText(pdf);
    expect(extracted.text).toContain("Finestra PVC 1200 mm");
    expect(extracted.method).toBe("text_layer");

    const scanned = encoder.encode("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF");
    const scannedResult = await extractPdfText(scanned);
    expect(scannedResult.method).toBe("none");
    expect(scannedResult.text).toBe("");
  });

  it("extracts only real facts present in the text, never invents data", () => {
    const text = normalizeText(
      "Cliente Rossi Costruzioni. Finestra 1200 x 1500 mm in PVC, prezzo € 850,00. Codice FIN-2026. Data 2026-12-17. Email mario.rossi@example.com, tel +39 333 123 4567.",
    );
    const facts = extractFacts(text);
    expect(
      facts.measures.some((measure) => measure.width === 1200 && measure.height === 1500),
    ).toBe(true);
    expect(facts.prices.some((price) => price.amount === 850)).toBe(true);
    expect(facts.productCodes).toContain("FIN-2026");
    expect(facts.dates).toContain("2026-12-17");
    expect(facts.emails).toContain("mario.rossi@example.com");
    expect(facts.materials).toContain("pvc");
    expect(facts.phones.length).toBeGreaterThan(0);

    const empty = extractFacts("");
    expect(empty.measures).toEqual([]);
    expect(empty.prices).toEqual([]);
    expect(empty.summary).toBe("");
  });

  it("matches clients and jobs by normalized exact names", () => {
    expect(normalizeEntityName("  Caffè   Rossi! ")).toBe("caffe rossi");
    const matched = matchEntitiesInText(
      "Preventivo per CAFFE ROSSI relativo a Ristrutturazione bagno.",
      [
        { id: "client-a", name: "Caffè Rossi" },
        { id: "client-b", name: "Bianchi" },
      ],
      [{ id: "job-a", title: "Ristrutturazione bagno" }],
    );
    expect(matched.clientIds).toEqual(["client-a"]);
    expect(matched.jobIds).toEqual(["job-a"]);
  });
});
