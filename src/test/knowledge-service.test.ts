import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { KNOWLEDGE_BUCKET, KNOWLEDGE_SETUP_HINT } from "@/lib/knowledge/model";
import {
  createSignedDownloadUrl,
  createUpload,
  deleteDocument,
  forgetMemory,
  getKnowledgeOverview,
  processDocument,
  resolveMemoryStatus,
  saveMemory,
  searchKnowledge,
  updateDocumentLinks,
  uploadVideoFrame,
} from "@/lib/knowledge/service.server";
import { FileValidationError } from "@/lib/knowledge/validation";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_A = "33333333-3333-4333-8333-333333333333";
const JOB_A = "44444444-4444-4444-8444-444444444444";
const originalKey = process.env["LOVABLE_API_KEY"];

afterEach(() => {
  if (originalKey === undefined) delete process.env["LOVABLE_API_KEY"];
  else process.env["LOVABLE_API_KEY"] = originalKey;
});

type Row = Record<string, unknown>;
type QueryResult = { data: unknown; error: unknown; count?: number | null };

function applyDefaults(table: string, input: Row): Row {
  const now = new Date().toISOString();
  const row: Row = { ...input };
  row["id"] ??= crypto.randomUUID();
  row["created_at"] ??= now;
  if (["knowledge_memories", "knowledge_documents", "knowledge_jobs"].includes(table)) {
    row["updated_at"] ??= now;
  }
  if (table === "knowledge_memories") {
    row["scope"] ??= "workspace";
    row["assistant_id"] ??= null;
    row["memory_type"] ??= "semantic";
    row["source_type"] ??= "user_declared";
    row["source_ref"] ??= {};
    row["confidence"] ??= 0.85;
    row["status"] ??= "active";
    row["fingerprint"] ??= "";
    row["version"] ??= 1;
    row["supersedes_id"] ??= null;
    row["conflict_group"] ??= null;
    row["client_id"] ??= null;
    row["job_id"] ??= null;
    row["source_document_id"] ??= null;
    row["deleted_at"] ??= null;
  } else if (table === "knowledge_documents") {
    row["detected_mime"] ??= null;
    row["sha256"] ??= null;
    row["status"] ??= "pending_upload";
    row["processing_stage"] ??= "upload";
    row["progress"] ??= 0;
    row["error_message"] ??= null;
    row["extracted_text"] ??= null;
    row["extracted_metadata"] ??= {};
    row["client_id"] ??= null;
    row["job_id"] ??= null;
    row["assistant_id"] ??= null;
    row["analysis_mode"] ??= "manual";
    row["parent_document_id"] ??= null;
    row["frame_timestamp_seconds"] ??= null;
    row["embedding_status"] ??= "pending";
    row["indexed_at"] ??= null;
    row["attempts"] ??= 0;
    row["deleted_at"] ??= null;
  } else if (table === "knowledge_jobs") {
    row["document_id"] ??= null;
    row["status"] ??= "queued";
    row["progress"] ??= 0;
    row["attempts"] ??= 0;
    row["max_attempts"] ??= 3;
    row["payload"] ??= {};
    row["result"] ??= {};
    row["error_message"] ??= null;
    row["next_attempt_at"] ??= null;
    row["started_at"] ??= null;
    row["completed_at"] ??= null;
  } else if (table === "knowledge_chunks") {
    row["token_count"] ??= 1;
    row["metadata"] ??= {};
    row["embedding"] ??= null;
    row["embedding_model"] ??= null;
  } else if (table === "knowledge_analyses") {
    row["result"] ??= {};
    row["text_content"] ??= null;
    row["error_message"] ??= null;
  } else if (table === "knowledge_transcriptions") {
    row["language"] ??= null;
    row["segments"] ??= [];
  } else if (table === "knowledge_entity_links") {
    row["relation"] ??= "related";
  } else if (table === "knowledge_audit") {
    row["entity_id"] ??= null;
    row["detail"] ??= {};
  } else if (table === "knowledge_memory_versions") {
    row["changed_by"] ??= "user";
    row["reason"] ??= "";
  }
  return row;
}

class FakeQuery implements PromiseLike<QueryResult> {
  private action: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: unknown;
  private filters: Array<(row: Row) => boolean> = [];
  private orders: Array<{ column: string; ascending: boolean }> = [];
  private maxRows: number | null = null;
  private singleMode: "single" | "maybe" | null = null;
  private returning = false;
  private selectOptions: { count?: string; head?: boolean } = {};
  private upsertOptions: { onConflict?: string; ignoreDuplicates?: boolean } = {};

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_columns = "*", options?: { count?: string; head?: boolean }) {
    this.returning = true;
    if (this.action === "select") this.selectOptions = options ?? {};
    return this;
  }
  insert(rows: unknown) {
    this.action = "insert";
    this.payload = rows;
    return this;
  }
  update(patch: unknown) {
    this.action = "update";
    this.payload = patch;
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }
  upsert(rows: unknown, options?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.action = "upsert";
    this.payload = rows;
    this.upsertOptions = options ?? {};
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }
  is(column: string, value: unknown) {
    if (value === null)
      this.filters.push((row) => row[column] === null || row[column] === undefined);
    else this.filters.push((row) => row[column] === value);
    return this;
  }
  in(column: string, values: unknown[]) {
    const allowed = new Set(values);
    this.filters.push((row) => allowed.has(row[column]));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending !== false });
    return this;
  }
  limit(count: number) {
    this.maxRows = count;
    return this;
  }
  maybeSingle(): Promise<QueryResult> {
    this.singleMode = "maybe";
    return this.execute();
  }
  single(): Promise<QueryResult> {
    this.singleMode = "single";
    return this.execute();
  }
  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private matches(row: Row): boolean {
    return this.filters.every((filter) => filter(row));
  }

  private sort(rows: Row[]): Row[] {
    if (!this.orders.length) return rows;
    return [...rows].sort((a, b) => {
      for (const { column, ascending } of this.orders) {
        const av = String(a[column] ?? "");
        const bv = String(b[column] ?? "");
        const cmp = av.localeCompare(bv);
        if (cmp !== 0) return ascending ? cmp : -cmp;
      }
      return 0;
    });
  }

  private finalizeRows(rows: Row[], isSelect: boolean): QueryResult {
    let data: unknown = rows;
    if (this.singleMode === "single") {
      if (rows.length !== 1) {
        if (isSelect && rows.length === 0) {
          return { data: null, error: { code: "PGRST116", message: "Nessuna riga trovata." } };
        }
        if (isSelect)
          return { data: null, error: { code: "PGRST116", message: "Più di una riga." } };
      }
      data = rows[0] ?? null;
    } else if (this.singleMode === "maybe") {
      data = rows[0] ?? null;
    }
    return { data, error: null };
  }

  private async execute(): Promise<QueryResult> {
    if (this.db.missingTables.has(this.table)) {
      return {
        data: null,
        error: {
          code: "42P01",
          message: `relation "public.${this.table}" does not exist`,
        },
      };
    }
    const table = this.db.tableRows(this.table);
    if (this.action === "select") {
      const filtered = table.filter((row) => this.matches(row));
      const sorted = this.sort(filtered);
      const limited = this.maxRows !== null ? sorted.slice(0, this.maxRows) : sorted;
      if (this.selectOptions.head) {
        return {
          data: null,
          error: null,
          count: this.selectOptions.count === "exact" ? filtered.length : null,
        };
      }
      return this.finalizeRows(
        limited.map((row) => ({ ...row })),
        true,
      );
    }
    if (this.action === "insert") {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      const inserted = incoming.map((row) => applyDefaults(this.table, row));
      table.push(...inserted);
      if (!this.returning) return { data: null, error: null };
      return this.finalizeRows(
        inserted.map((row) => ({ ...row })),
        false,
      );
    }
    if (this.action === "upsert") {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      const conflictCols = this.upsertOptions.onConflict?.split(",").map((col) => col.trim());
      const affected: Row[] = [];
      for (const raw of incoming) {
        const row = applyDefaults(this.table, raw);
        const existingIndex = conflictCols
          ? table.findIndex((existing) =>
              conflictCols.every((column) => existing[column] === row[column]),
            )
          : -1;
        if (existingIndex >= 0) {
          if (this.upsertOptions.ignoreDuplicates) continue;
          const merged = { ...table[existingIndex], ...row, id: table[existingIndex]!["id"] };
          table[existingIndex] = merged;
          affected.push(merged);
        } else {
          table.push(row);
          affected.push(row);
        }
      }
      if (!this.returning) return { data: null, error: null };
      return this.finalizeRows(
        affected.map((row) => ({ ...row })),
        false,
      );
    }
    if (this.action === "update") {
      const patch = this.payload as Row;
      const updated: Row[] = [];
      for (let index = 0; index < table.length; index += 1) {
        const current = table[index]!;
        if (!this.matches(current)) continue;
        const next: Row = { ...current, ...patch };
        if (
          ["knowledge_memories", "knowledge_documents", "knowledge_jobs"].includes(this.table) &&
          patch["updated_at"] === undefined
        ) {
          next["updated_at"] = new Date().toISOString();
        }
        table[index] = next;
        updated.push(next);
      }
      if (!this.returning) return { data: null, error: null };
      return this.finalizeRows(
        updated.map((row) => ({ ...row })),
        false,
      );
    }
    // delete
    const kept: Row[] = [];
    const removed: Row[] = [];
    for (const row of table) {
      if (this.matches(row)) removed.push(row);
      else kept.push(row);
    }
    this.db.replaceTable(this.table, kept);
    if (!this.returning) return { data: null, error: null };
    return this.finalizeRows(
      removed.map((row) => ({ ...row })),
      false,
    );
  }
}

function fakeBlob(bytes: Uint8Array, size = bytes.byteLength): Blob {
  return {
    size,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  } as unknown as Blob;
}

class FakeDb {
  readonly tables: Record<string, Row[]> = {
    clients: [],
    jobs: [],
    knowledge_memories: [],
    knowledge_memory_versions: [],
    knowledge_documents: [],
    knowledge_document_versions: [],
    knowledge_analyses: [],
    knowledge_transcriptions: [],
    knowledge_chunks: [],
    knowledge_entity_links: [],
    knowledge_jobs: [],
    knowledge_audit: [],
  };
  readonly storageFiles = new Map<string, Uint8Array>();
  readonly blobSizeOverrides = new Map<string, number>();
  readonly removedStorage: string[] = [];
  readonly missingTables = new Set<string>();
  missingBucket = false;

  tableRows(table: string): Row[] {
    this.tables[table] ??= [];
    return this.tables[table];
  }
  replaceTable(table: string, rows: Row[]) {
    this.tables[table] = rows;
  }
  from(table: string) {
    return new FakeQuery(this, table);
  }
  readonly storage = {
    from: (bucket: string) => ({
      createSignedUploadUrl: async (path: string) => {
        if (this.missingBucket) {
          return {
            data: null,
            error: { message: `Bucket ${bucket} not found` },
          };
        }
        return {
          data: {
            path,
            token: `token-${path}`,
            signedUrl: `https://storage.test/upload/${encodeURIComponent(path)}`,
          },
          error: null,
        };
      },
      upload: async (path: string, bytes: Uint8Array) => {
        this.storageFiles.set(path, bytes);
        return { data: { path }, error: null };
      },
      download: async (path: string) => {
        const bytes = this.storageFiles.get(path);
        if (!bytes) return { data: null, error: { message: "Object not found" } };
        return {
          data: fakeBlob(bytes, this.blobSizeOverrides.get(path) ?? bytes.byteLength),
          error: null,
        };
      },
      createSignedUrl: async (path: string, expiresIn: number) => ({
        data: {
          signedUrl: `https://storage.test/object/${encodeURIComponent(path)}?expires=${expiresIn}`,
        },
        error: null,
      }),
      remove: async (paths: string[]) => {
        for (const path of paths) {
          this.removedStorage.push(path);
          this.storageFiles.delete(path);
        }
        return { data: paths, error: null };
      },
    }),
  };
}

function makeDb(): { fake: FakeDb; client: SupabaseClient<Database> } {
  const fake = new FakeDb();
  fake.tables["clients"]!.push({ id: CLIENT_A, user_id: USER_A, name: "Rossi Costruzioni" });
  fake.tables["jobs"]!.push({ id: JOB_A, user_id: USER_A, title: "Ristrutturazione bagno" });
  return { fake, client: fake as unknown as SupabaseClient<Database> };
}

const encoder = new TextEncoder();

describe("knowledge service: setup, memory CRUD and isolation", () => {
  it("returns a setup hint when the Lovable migration has not been applied", async () => {
    const { fake, client } = makeDb();
    fake.missingTables.add("knowledge_memories");
    await expect(getKnowledgeOverview(client, USER_A)).rejects.toThrow(KNOWLEDGE_SETUP_HINT);
    await expect(
      saveMemory(client, USER_A, {
        scope: "workspace",
        memoryType: "semantic",
        sourceType: "user_declared",
        title: "Test",
        content: "Contenuto di prova",
        confidence: 0.9,
      }),
    ).rejects.toThrow(KNOWLEDGE_SETUP_HINT);
  });

  it("starts empty, saves a memory, deduplicates, detects and resolves conflicts", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const overview = await getKnowledgeOverview(client, USER_A);
    expect(overview.counts).toMatchObject({
      memories: 0,
      documents: 0,
      images: 0,
      audio: 0,
      video: 0,
      indexedChunks: 0,
    });
    expect(overview.provider.aiConfigured).toBe(false);

    const created = await saveMemory(client, USER_A, {
      scope: "workspace",
      memoryType: "preference",
      sourceType: "user_declared",
      title: "Preferenze cliente Rossi",
      content: "Il cliente Rossi preferisce vetro satinato e consegna al mattino.",
      confidence: 0.9,
      clientId: CLIENT_A,
      jobId: JOB_A,
    });
    expect(created.duplicate).toBe(false);
    expect(created.conflict).toBe(false);
    expect(created.memory.version).toBe(1);
    expect(created.memory.client_id).toBe(CLIENT_A);
    expect(fake.tables["knowledge_memory_versions"]).toHaveLength(1);
    expect(fake.tables["knowledge_entity_links"]!.length).toBeGreaterThanOrEqual(2);
    expect(fake.tables["knowledge_audit"]!.some((row) => row["action"] === "memory_create")).toBe(
      true,
    );

    const duplicate = await saveMemory(client, USER_A, {
      scope: "workspace",
      memoryType: "preference",
      sourceType: "user_declared",
      title: "Preferenze cliente Rossi",
      content: "Il cliente Rossi preferisce vetro satinato e consegna al mattino.",
      confidence: 0.9,
      clientId: CLIENT_A,
      jobId: JOB_A,
    });
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.memory.id).toBe(created.memory.id);
    expect(fake.tables["knowledge_memories"]).toHaveLength(1);

    const conflict = await saveMemory(client, USER_A, {
      scope: "workspace",
      memoryType: "semantic",
      sourceType: "user_declared",
      title: "Prezzo finestra",
      content: "La finestra PVC costa 800 euro.",
      confidence: 0.9,
    });
    expect(conflict.conflict).toBe(false);
    const conflicting = await saveMemory(client, USER_A, {
      scope: "workspace",
      memoryType: "semantic",
      sourceType: "user_declared",
      title: "Prezzo finestra",
      content: "La finestra PVC costa 900 euro.",
      confidence: 0.9,
    });
    expect(conflicting.conflict).toBe(true);
    expect(conflicting.memory.status).toBe("conflict");
    expect(conflicting.conflictWith).toContain(conflict.memory.id);
    const firstAfter = fake.tables["knowledge_memories"]!.find(
      (row) => row["id"] === conflict.memory.id,
    );
    expect(firstAfter?.["status"]).toBe("conflict");

    const kept = await resolveMemoryStatus(client, USER_A, {
      memoryId: conflicting.memory.id,
      action: "keep",
    });
    expect(kept.memory.status).toBe("active");
    expect(kept.memory.source_type).toBe("verified");
    const superseded = fake.tables["knowledge_memories"]!.find(
      (row) => row["id"] === conflict.memory.id,
    );
    expect(superseded?.["status"]).toBe("superseded");

    await forgetMemory(client, USER_A, created.memory.id);
    const forgotten = fake.tables["knowledge_memories"]!.find(
      (row) => row["id"] === created.memory.id,
    );
    expect(forgotten?.["status"]).toBe("forgotten");
    expect(forgotten?.["deleted_at"]).toBeTruthy();
    const restored = await resolveMemoryStatus(client, USER_A, {
      memoryId: created.memory.id,
      action: "restore",
    });
    expect(restored.memory.status).toBe("active");
    expect(restored.memory.deleted_at).toBeNull();
  });

  it("updates memories with optimistic versioning and validates entity ownership", async () => {
    const { fake, client } = makeDb();
    const created = await saveMemory(client, USER_A, {
      scope: "workspace",
      memoryType: "procedure",
      sourceType: "user_declared",
      title: "Procedura sopralluogo",
      content: "Scattare foto e rilevare le misure.",
      confidence: 0.85,
    });
    const updated = await saveMemory(client, USER_A, {
      id: created.memory.id,
      expectedVersion: 1,
      scope: "workspace",
      memoryType: "procedure",
      sourceType: "verified",
      title: "Procedura sopralluogo",
      content: "Scattare foto, rilevare le misure e compilare il report.",
      confidence: 0.95,
    });
    expect(updated.memory.version).toBe(2);
    await expect(
      saveMemory(client, USER_A, {
        id: created.memory.id,
        expectedVersion: 1,
        scope: "workspace",
        memoryType: "procedure",
        sourceType: "verified",
        title: "Procedura",
        content: "Contenuto modificato in un'altra sessione",
        confidence: 0.9,
      }),
    ).rejects.toThrow(/modificata in un'altra sessione/);

    await expect(
      saveMemory(client, USER_B, {
        scope: "workspace",
        memoryType: "semantic",
        sourceType: "user_declared",
        title: "Accesso illecito",
        content: "Tentativo di usare un cliente di un altro utente",
        confidence: 0.5,
        clientId: CLIENT_A,
      }),
    ).rejects.toThrow(/Cliente non trovato/);
    // Even if the client row exists, user isolation filters by both id and user_id.
    const overviewA = await getKnowledgeOverview(client, USER_A);
    const overviewB = await getKnowledgeOverview(client, USER_B);
    expect(overviewA.memories.length).toBe(1);
    expect(overviewB.memories.length).toBe(0);
    expect(fake.tables["knowledge_memories"]!.length).toBe(1);
  });
});

describe("knowledge service: upload, processing, RAG search and deletion", () => {
  it("creates a private signed upload and rejects unsupported or unowned files", async () => {
    const { fake, client } = makeDb();
    const created = await createUpload(client, USER_A, {
      fileName: "../../Preventivo Rossi.txt",
      mimeType: "text/plain",
      sizeBytes: 100,
      title: "Preventivo Rossi",
      clientId: CLIENT_A,
      jobId: JOB_A,
      assistantId: "giulia",
      analysisMode: "auto",
      clientMetadata: {},
    });
    expect(created.upload.path.startsWith(`${USER_A}/${created.document.id}/`)).toBe(true);
    expect(created.upload.path).not.toContain("..");
    expect(created.upload.path).toContain("Preventivo_Rossi.txt");
    expect(created.document.status).toBe("pending_upload");
    expect(created.document.assistant_id).toBe("giulia");
    expect(created.upload.signedUrl).toContain("storage.test");

    await expect(
      createUpload(client, USER_A, {
        fileName: "virus.exe",
        mimeType: "application/octet-stream",
        sizeBytes: 100,
        analysisMode: "manual",
        clientMetadata: {},
      }),
    ).rejects.toBeInstanceOf(FileValidationError);
    await expect(
      createUpload(client, USER_B, {
        fileName: "note.txt",
        mimeType: "text/plain",
        sizeBytes: 10,
        clientId: CLIENT_A,
        analysisMode: "manual",
        clientMetadata: {},
      }),
    ).rejects.toThrow(/Cliente non trovato/);

    fake.missingBucket = true;
    await expect(
      createUpload(client, USER_A, {
        fileName: "note.txt",
        mimeType: "text/plain",
        sizeBytes: 10,
        analysisMode: "manual",
        clientMetadata: {},
      }),
    ).rejects.toThrow(/office-knowledge/);
  });

  it("processes a text document locally, indexes chunks, creates memory and deduplicates", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const content =
      "Preventivo per Rossi Costruzioni relativo a Ristrutturazione bagno. " +
      "Finestra in PVC 1200 x 1500 mm, prezzo € 850,00. Codice FIN-2026. " +
      "Data 2026-12-17. Email mario.rossi@example.com. " +
      "Il cliente richiede vetro basso emissivo e posa al mattino.";
    const bytes = encoder.encode(content);
    const created = await createUpload(client, USER_A, {
      fileName: "preventivo-rossi.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      analysisMode: "auto",
      clientMetadata: {},
    });
    fake.storageFiles.set(created.upload.path, bytes);

    const result = await processDocument(client, USER_A, {
      documentId: created.document.id,
      forceOcr: false,
      analyzeWithAi: true,
    });
    expect(result.ok).toBe(true);
    expect(result.document?.status).toBe("ready");
    expect(result.chunksIndexed).toBeGreaterThan(0);
    expect(result.memoriesCreated).toBe(1);
    expect(result.warnings.join(" ")).toMatch(
      /Analisi AI documento non disponibile|LOVABLE_API_KEY/,
    );

    const chunks = fake.tables["knowledge_chunks"]!;
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0]?.["embedding"]).toBeNull();
    expect(chunks[0]?.["embedding_model"]).toBeNull();
    const doc = fake.tables["knowledge_documents"]!.find(
      (row) => row["id"] === created.document.id,
    )!;
    expect(doc["embedding_status"]).toBe("unavailable");
    expect(doc["extracted_text"]).toContain("Finestra in PVC");
    expect(doc["client_id"]).toBe(CLIENT_A);
    expect(doc["job_id"]).toBe(JOB_A);

    const memories = fake.tables["knowledge_memories"]!;
    expect(memories).toHaveLength(1);
    expect(memories[0]?.["memory_type"]).toBe("documental");
    expect(memories[0]?.["scope"]).toBe("workspace");
    expect(memories[0]?.["client_id"]).toBe(CLIENT_A);
    expect(memories[0]?.["source_document_id"]).toBe(created.document.id);
    const memoryContent = String(memories[0]?.["content"] ?? "");
    expect(memoryContent).toContain("FIN-2026");
    expect(memoryContent).toContain("1200 x 1500 mm");
    expect(memoryContent).toContain("850");
    expect(
      fake.tables["knowledge_analyses"]!.some(
        (row) =>
          row["analysis_type"] === "document_extraction" &&
          row["provider"] === "local" &&
          row["status"] === "completed",
      ),
    ).toBe(true);
    expect(fake.tables["knowledge_analyses"]!.some((row) => row["status"] === "unavailable")).toBe(
      true,
    );
    expect(
      fake.tables["knowledge_jobs"]!.some(
        (row) => row["status"] === "completed" && row["progress"] === 100,
      ),
    ).toBe(true);

    const overview = await getKnowledgeOverview(client, USER_A);
    expect(overview.counts.memories).toBe(1);
    expect(overview.counts.documents).toBe(1);
    expect(overview.counts.indexedChunks).toBe(chunks.length);
    expect(overview.counts.processing).toBe(0);
    expect(overview.counts.failed).toBe(0);

    const search = await searchKnowledge(client, USER_A, {
      query: "finestra PVC 1200",
      types: ["memory", "chunk"],
      limit: 10,
    });
    expect(search.mode).toBe("keyword");
    expect(search.embeddingUsed).toBe(false);
    expect(search.warning).toContain("Embedding AI non configurati");
    expect(
      search.hits.some((hit) => hit.type === "chunk" && hit.documentId === created.document.id),
    ).toBe(true);
    expect(search.hits.some((hit) => hit.type === "memory")).toBe(true);
    expect(search.hits[0]?.title).toBeTruthy();

    // Search can be scoped to a specific assistant role.
    const giuliaSearch = await searchKnowledge(client, USER_A, {
      query: "finestra PVC",
      types: ["memory", "chunk"],
      assistantId: "giulia",
      limit: 10,
    });
    expect(giuliaSearch.hits.length).toBeGreaterThan(0);

    // Duplicate bytes are linked to the existing ready document without re-indexing.
    const duplicateUpload = await createUpload(client, USER_A, {
      fileName: "copia.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      analysisMode: "auto",
      clientMetadata: {},
    });
    fake.storageFiles.set(duplicateUpload.upload.path, bytes);
    const duplicateResult = await processDocument(client, USER_A, {
      documentId: duplicateUpload.document.id,
      forceOcr: false,
      analyzeWithAi: true,
    });
    expect(duplicateResult.ok).toBe(true);
    expect(duplicateResult.duplicate).toBe(true);
    expect(duplicateResult.document?.extracted_metadata["duplicate_of"]).toBe(created.document.id);
    expect(duplicateResult.document?.client_id).toBe(CLIENT_A);
    expect(duplicateResult.document?.job_id).toBe(JOB_A);
    expect(fake.tables["knowledge_chunks"]!.length).toBe(chunks.length);
    expect(fake.tables["knowledge_memories"]!.length).toBe(1);
    const duplicateLinks = fake.tables["knowledge_entity_links"]!.filter(
      (row) =>
        row["source_type"] === "document" && row["source_id"] === duplicateUpload.document.id,
    );
    expect(
      duplicateLinks.some(
        (row) =>
          row["entity_type"] === "document" &&
          row["entity_id"] === created.document.id &&
          row["relation"] === "duplicate_of",
      ),
    ).toBe(true);
    expect(
      duplicateLinks.some(
        (row) =>
          row["entity_type"] === "memory" &&
          row["entity_id"] === fake.tables["knowledge_memories"]![0]!["id"] &&
          row["relation"] === "extracted_from",
      ),
    ).toBe(true);

    const { url, expiresIn } = await createSignedDownloadUrl(client, USER_A, created.document.id);
    expect(url).toContain("storage.test/object/");
    expect(expiresIn).toBe(300);

    const linked = await updateDocumentLinks(client, USER_A, {
      documentId: created.document.id,
      title: "Preventivo aggiornato",
      assistantId: "elena",
      clientId: null,
    });
    expect(linked.title).toBe("Preventivo aggiornato");
    expect(linked.assistant_id).toBe("elena");
    expect(linked.client_id).toBeNull();
    await expect(
      updateDocumentLinks(client, USER_A, {
        documentId: created.document.id,
        clientId: CLIENT_A,
        // valid client works
      }),
    ).resolves.toBeTruthy();
    await expect(
      updateDocumentLinks(client, USER_B, { documentId: created.document.id }),
    ).rejects.toThrow(/Documento non trovato/);

    const deleted = await deleteDocument(client, USER_A, created.document.id);
    expect(deleted.ok).toBe(true);
    expect(fake.storageFiles.has(created.upload.path)).toBe(false);
    expect(fake.tables["knowledge_chunks"]!.length).toBe(0);
    // The separately uploaded duplicate document remains in the archive; the
    // original and all of its derived index entries are gone.
    expect(
      fake.tables["knowledge_documents"]!.some((row) => row["id"] === created.document.id),
    ).toBe(false);
    expect(fake.tables["knowledge_memories"]!.every((row) => row["status"] === "forgotten")).toBe(
      true,
    );
    const afterDelete = await searchKnowledge(client, USER_A, {
      query: "finestra PVC",
      types: ["memory", "chunk"],
      limit: 10,
    });
    expect(afterDelete.hits).toEqual([]);
  });

  it("does not count an existing duplicate memory as a new memory on reprocess", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const bytes = encoder.encode(
      "Preventivo per Rossi Costruzioni: finestra PVC 1200 x 1400 mm a 780 euro, posa inclusa.",
    );
    const created = await createUpload(client, USER_A, {
      fileName: "preventivo.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      analysisMode: "manual",
      clientMetadata: {},
    });
    fake.storageFiles.set(created.upload.path, bytes);
    const first = await processDocument(client, USER_A, {
      documentId: created.document.id,
      forceOcr: false,
      analyzeWithAi: false,
    });
    expect(first.memoriesCreated).toBe(1);
    expect(fake.tables["knowledge_memories"]).toHaveLength(1);

    const second = await processDocument(client, USER_A, {
      documentId: created.document.id,
      forceOcr: false,
      analyzeWithAi: false,
    });
    expect(second.ok).toBe(true);
    expect(second.memoriesCreated).toBe(0);
    expect(fake.tables["knowledge_memories"]).toHaveLength(1);
  });

  it("rejects an oversized blob before downloading it", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const bytes = encoder.encode("testo piccolo");
    const created = await createUpload(client, USER_A, {
      fileName: "grande.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      analysisMode: "manual",
      clientMetadata: {},
    });
    fake.storageFiles.set(created.upload.path, bytes);
    fake.blobSizeOverrides.set(created.upload.path, 30 * 1024 * 1024);
    const result = await processDocument(client, USER_A, {
      documentId: created.document.id,
      forceOcr: false,
      analyzeWithAi: false,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Validazione file fallita: File troppo grande/);
    const doc = fake.tables["knowledge_documents"]!.find(
      (row) => row["id"] === created.document.id,
    )!;
    expect(doc["status"]).toBe("unsupported");
    expect(fake.storageFiles.has(created.upload.path)).toBe(false);
    expect(fake.tables["knowledge_audit"]!.some((row) => row["action"] === "upload_rejected")).toBe(
      true,
    );
  });

  it("marks invalid bytes as unsupported without crashing and keeps a failed job", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const created = await createUpload(client, USER_A, {
      fileName: "falso.pdf",
      mimeType: "application/pdf",
      sizeBytes: 50,
      analysisMode: "manual",
      clientMetadata: {},
    });
    fake.storageFiles.set(created.upload.path, encoder.encode("questo non è un pdf"));
    const result = await processDocument(client, USER_A, {
      documentId: created.document.id,
      forceOcr: false,
      analyzeWithAi: true,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Validazione file fallita/);
    const doc = fake.tables["knowledge_documents"]!.find(
      (row) => row["id"] === created.document.id,
    )!;
    expect(doc["status"]).toBe("unsupported");
    expect(fake.storageFiles.has(created.upload.path)).toBe(false);
    const job = fake.tables["knowledge_jobs"]!.at(-1)!;
    expect(job["status"]).toBe("failed");
    expect(fake.tables["knowledge_audit"]!.some((row) => row["action"] === "upload_rejected")).toBe(
      true,
    );
  });

  it("archives images, audio and video with honest unavailable AI states", async () => {
    delete process.env["LOVABLE_API_KEY"];
    const { fake, client } = makeDb();
    const png = new Uint8Array(33);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    png.set([0x49, 0x48, 0x44, 0x52], 12);
    new DataView(png.buffer).setUint32(16, 1920, false);
    new DataView(png.buffer).setUint32(20, 1080, false);
    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00]);
    const mp4 = new Uint8Array(32);
    mp4.set([0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 4);
    const cases = [
      { fileName: "foto.png", mime: "image/png", bytes: png, media: "image" as const },
      { fileName: "nota.mp3", mime: "audio/mpeg", bytes: mp3, media: "audio" as const },
      { fileName: "sopralluogo.mp4", mime: "video/mp4", bytes: mp4, media: "video" as const },
    ];
    for (const item of cases) {
      const created = await createUpload(client, USER_A, {
        fileName: item.fileName,
        mimeType: item.mime,
        sizeBytes: item.bytes.byteLength,
        analysisMode: "auto",
        clientMetadata: {},
      });
      fake.storageFiles.set(created.upload.path, item.bytes);
      const result = await processDocument(client, USER_A, {
        documentId: created.document.id,
        forceOcr: false,
        analyzeWithAi: true,
      });
      expect(result.ok).toBe(true);
      expect(result.document?.status).toBe("ready");
      expect(result.document?.media_type).toBe(item.media);
      expect(result.document?.embedding_status).toBe("skipped");
      expect(result.document?.extracted_text).toBeNull();
      expect(result.warnings.join(" ")).toMatch(/non disponibile|LOVABLE_API_KEY/i);
      expect(
        fake.tables["knowledge_analyses"]!.some(
          (row) => row["document_id"] === created.document.id && row["status"] === "unavailable",
        ),
      ).toBe(true);
      if (item.media === "image") {
        expect(result.document?.extracted_metadata["width"]).toBe(1920);
        expect(result.document?.extracted_metadata["height"]).toBe(1080);
      }
    }
    const overview = await getKnowledgeOverview(client, USER_A);
    expect(overview.counts.images).toBe(1);
    expect(overview.counts.audio).toBe(1);
    expect(overview.counts.video).toBe(1);

    const videoDoc = fake.tables["knowledge_documents"]!.find(
      (row) => row["media_type"] === "video",
    )!;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const frameResult = await uploadVideoFrame(client, USER_A, {
      documentId: String(videoDoc["id"]),
      timestampSeconds: 2.5,
      mimeType: "image/jpeg",
      dataBase64: Buffer.from(jpeg).toString("base64"),
    });
    expect(frameResult.processed.ok).toBe(true);
    expect(frameResult.frame.media_type).toBe("frame");
    expect(frameResult.frame.parent_document_id).toBe(String(videoDoc["id"]));
    expect(frameResult.frame.status).toBe("ready");
    expect(frameResult.processed.warnings.join(" ")).toMatch(/Analisi immagine non disponibile/);
  });

  it("rejects video frames for non-video documents", async () => {
    const { fake, client } = makeDb();
    const bytes = encoder.encode("documento semplice di prova");
    const created = await createUpload(client, USER_A, {
      fileName: "testo.txt",
      mimeType: "text/plain",
      sizeBytes: bytes.byteLength,
      analysisMode: "manual",
      clientMetadata: {},
    });
    fake.storageFiles.set(created.upload.path, bytes);
    await expect(
      uploadVideoFrame(client, USER_A, {
        documentId: created.document.id,
        timestampSeconds: 1,
        mimeType: "image/jpeg",
        dataBase64: "A".repeat(40),
      }),
    ).rejects.toThrow(/solo per un video/);
    expect(KNOWLEDGE_BUCKET).toBe("office-knowledge");
  });
});
