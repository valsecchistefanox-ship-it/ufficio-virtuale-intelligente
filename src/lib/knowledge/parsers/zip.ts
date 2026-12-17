/** Safe, dependency-free ZIP reader for DOCX/XLSX/ZIP inspection.
 * It validates central-directory metadata before decompressing anything,
 * rejects traversal paths, encrypted entries and ZIP-bomb shapes. */

export class ZipSafetyError extends Error {
  constructor(
    message: string,
    readonly code:
      | "malformed"
      | "too_many_entries"
      | "too_large"
      | "ratio"
      | "traversal"
      | "encrypted"
      | "unsupported_method" = "malformed",
  ) {
    super(message);
    this.name = "ZipSafetyError";
  }
}

export interface ZipEntryInfo {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export const ZIP_LIMITS = {
  maxEntries: 300,
  maxEntryBytes: 30 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  maxCompressionRatio: 120,
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

function isUnsafeZipPath(name: string): boolean {
  if (!name || name.includes("\0")) return true;
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return true;
  const parts = normalized.split("/");
  return parts.some((part) => part === "..");
}

function findEndOfCentralDirectory(view: DataView): number {
  const length = view.byteLength;
  const start = Math.max(0, length - 65_557);
  for (let offset = length - 22; offset >= start; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
  }
  throw new ZipSafetyError("Archivio ZIP non valido: indice centrale mancante.");
}

/** Reads and validates the ZIP central directory without decompressing data. */
export function inspectZipArchive(bytes: Uint8Array): ZipEntryInfo[] {
  if (bytes.byteLength < 22) {
    throw new ZipSafetyError("Archivio ZIP non valido o troncato.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (totalEntries === 0xffff || centralOffset === 0xffffffff) {
    throw new ZipSafetyError("Archivio ZIP64 non supportato.");
  }
  if (totalEntries > ZIP_LIMITS.maxEntries) {
    throw new ZipSafetyError(
      `Archivio con troppi file (${totalEntries}): limite ${ZIP_LIMITS.maxEntries}.`,
      "too_many_entries",
    );
  }
  if (centralOffset + centralSize > bytes.byteLength) {
    throw new ZipSafetyError("Archivio ZIP corrotto: indice centrale fuori limite.");
  }
  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntryInfo[] = [];
  let cursor = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
      throw new ZipSafetyError("Archivio ZIP corrotto: voce indice non valida.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > bytes.byteLength) throw new ZipSafetyError("Archivio ZIP corrotto.");
    const name = decoder.decode(bytes.subarray(nameStart, nameEnd));
    cursor = nameEnd + extraLength + commentLength;

    if (flags & 0x1) {
      throw new ZipSafetyError(
        `Archivio protetto da password non supportato: ${name}`,
        "encrypted",
      );
    }
    if (isUnsafeZipPath(name)) {
      throw new ZipSafetyError(`Percorso non sicuro nell'archivio: ${name}`, "traversal");
    }
    if (method !== 0 && method !== 8) {
      throw new ZipSafetyError(
        `Metodo di compressione ZIP non supportato (${method}) per ${name}.`,
        "unsupported_method",
      );
    }
    if (uncompressedSize > ZIP_LIMITS.maxEntryBytes) {
      throw new ZipSafetyError(`File troppo grande nell'archivio: ${name}`, "too_large");
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > ZIP_LIMITS.maxTotalBytes) {
      throw new ZipSafetyError("Archivio ZIP troppo grande dopo l'estrazione.", "too_large");
    }
    if (
      uncompressedSize > 0 &&
      (compressedSize === 0 ||
        uncompressedSize > compressedSize * ZIP_LIMITS.maxCompressionRatio + 1024 * 1024)
    ) {
      throw new ZipSafetyError(`Possibile ZIP bomb nel file ${name}.`, "ratio");
    }
    if (localHeaderOffset + 30 > bytes.byteLength) {
      throw new ZipSafetyError("Archivio ZIP corrotto: intestazione locale non valida.");
    }
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      isDirectory: name.endsWith("/"),
    });
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new ZipSafetyError("Decompressione ZIP non disponibile in questo runtime.");
  }
  const inputStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
  const source = inputStream.pipeThrough(
    new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<
      Uint8Array,
      Uint8Array
    >,
  );
  const reader = source.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ZipSafetyError(
        "File troppo grande dopo la decompressione: possibile ZIP bomb.",
        "too_large",
      );
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** Extracts one already-validated file from a ZIP archive. */
export async function extractZipEntry(bytes: Uint8Array, entry: ZipEntryInfo): Promise<Uint8Array> {
  if (entry.uncompressedSize > ZIP_LIMITS.maxEntryBytes) {
    throw new ZipSafetyError(`File troppo grande nell'archivio: ${entry.name}`, "too_large");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = entry.localHeaderOffset;
  if (view.getUint32(header, true) !== LOCAL_SIGNATURE) {
    throw new ZipSafetyError("Archivio ZIP corrotto: intestazione locale non valida.");
  }
  const nameLength = view.getUint16(header + 26, true);
  const extraLength = view.getUint16(header + 28, true);
  const dataStart = header + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new ZipSafetyError("Archivio ZIP corrotto: dati troncati.");
  }
  const compressed = bytes.subarray(dataStart, dataEnd);
  if (entry.method === 0) {
    if (compressed.byteLength > ZIP_LIMITS.maxEntryBytes) {
      throw new ZipSafetyError(`File troppo grande nell'archivio: ${entry.name}`, "too_large");
    }
    return compressed.slice();
  }
  const declaredLimit =
    entry.uncompressedSize > 0
      ? Math.min(entry.uncompressedSize, ZIP_LIMITS.maxEntryBytes)
      : ZIP_LIMITS.maxEntryBytes;
  const inflated = await inflateRaw(compressed, declaredLimit);
  if (entry.uncompressedSize > 0 && inflated.byteLength > entry.uncompressedSize) {
    throw new ZipSafetyError(
      `Dimensione non coerente per ${entry.name}: possibile ZIP bomb.`,
      "ratio",
    );
  }
  if (inflated.byteLength > ZIP_LIMITS.maxEntryBytes) {
    throw new ZipSafetyError(
      `File troppo grande dopo la decompressione: ${entry.name}`,
      "too_large",
    );
  }
  return inflated;
}

export async function readZipEntries(
  bytes: Uint8Array,
  filter?: (entry: ZipEntryInfo) => boolean,
): Promise<Map<string, Uint8Array>> {
  const entries = inspectZipArchive(bytes);
  const result = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (filter && !filter(entry)) continue;
    result.set(entry.name, await extractZipEntry(bytes, entry));
  }
  return result;
}
