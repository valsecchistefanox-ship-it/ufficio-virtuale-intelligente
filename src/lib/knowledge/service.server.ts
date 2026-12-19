import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  KNOWLEDGE_BUCKET,
  KNOWLEDGE_SETUP_HINT,
  analysisRowSchema,
  chunkRowSchema,
  documentRowSchema,
  isMissingKnowledgeTableError,
  jobRowSchema,
  memoryInputSchema,
  memoryRowSchema,
  type CreateUploadInput,
  type KnowledgeAnalysis,
  type KnowledgeDocument,
  type KnowledgeJob,
  type KnowledgeOverview,
  type KnowledgeSearchHit,
  type MemoryInput,
  type MemoryRecord,
  type MemorySaveResult,
  type ProviderStatus,
} from "./model";
import {
  analyzeDocumentText,
  analyzeImageWithVision,
  describeProviderError,
  embedTexts,
  getProviderStatus,
  providerErrorType,
  transcribeAudioFile,
} from "./ai.server";
import { extractDocumentText, extractFacts, matchEntitiesInText } from "./extract";
import { decodeTextBytes, normalizeText, svgToText, truncateText } from "./parsers/text";
import {
  FileValidationError,
  MAX_FILE_BYTES,
  detectImageDimensions,
  detectVideoMetadata,
  formatForFileName,
  maxBytesFor,
  sanitizeFileName,
  validateFileBytes,
  type FormatInfo,
} from "./validation";
import {
  buildKnowledgeContext,
  chunkText,
  decideMemoryWrite,
  memoryFingerprint,
  rankChunks,
  rankMemoriesForAssistant,
  sha256Hex,
  chunksToHits,
  memoriesToHits,
} from "./retrieval";
import { generateUploadFileName } from "./upload";

type Db = SupabaseClient;

/** The generated Database type does not yet include knowledge_* tables;
 * all rows are validated through Zod schemas instead of trusting transport types. */
function loose(db: SupabaseClient<Database>): Db {
  return db as unknown as Db;
}

function setupError(error: unknown): never {
  if (isMissingKnowledgeTableError(error)) throw new Error(KNOWLEDGE_SETUP_HINT);
  throw error;
}

async function audit(
  db: Db,
  userId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  try {
    await db.from("knowledge_audit").insert({
      user_id: userId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      detail,
    });
  } catch {
    // Audit failures must not break the primary user operation.
  }
}

function parseMemory(raw: unknown): MemoryRecord {
  const parsed = memoryRowSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Memoria non valida ricevuta dal database.");
  return parsed.data;
}

function parseDocument(raw: unknown): KnowledgeDocument {
  const parsed = documentRowSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Documento non valido ricevuto dal database.");
  return parsed.data;
}

function parseJob(raw: unknown): KnowledgeJob {
  const parsed = jobRowSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Job non valido ricevuto dal database.");
  return parsed.data;
}

function parseAnalysis(raw: unknown): KnowledgeAnalysis {
  const parsed = analysisRowSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Analisi non valida ricevuta dal database.");
  return parsed.data;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    throw new FileValidationError("Contenuto del fotogramma non valido.", "magic");
  }
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
export async function getKnowledgeOverview(
  rawDb: SupabaseClient<Database>,
  userId: string,
): Promise<KnowledgeOverview> {
  const db = loose(rawDb);
  const [memoriesRes, documentsRes, jobsRes, analysesRes, chunkCountRes] = await Promise.all([
    db
      .from("knowledge_memories")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .order("id")
      .limit(500),
    db
      .from("knowledge_documents")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(500),
    db
      .from("knowledge_jobs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(100),
    db
      .from("knowledge_analyses")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(160),
    db.from("knowledge_chunks").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  for (const response of [memoriesRes, documentsRes, jobsRes, analysesRes, chunkCountRes]) {
    if (response.error) setupError(response.error);
  }
  const memories = ((memoriesRes.data ?? []) as unknown[]).map(parseMemory);
  const documents = ((documentsRes.data ?? []) as unknown[]).map(parseDocument);
  const jobs = ((jobsRes.data ?? []) as unknown[]).map(parseJob);
  const analyses = ((analysesRes.data ?? []) as unknown[]).map(parseAnalysis);
  const activeDocuments = documents.filter((doc) => doc.deleted_at === null);
  return {
    memories,
    documents: activeDocuments,
    jobs,
    analyses,
    counts: {
      memories: memories.filter(
        (memory) => memory.status === "active" && memory.deleted_at === null,
      ).length,
      documents: activeDocuments.filter((doc) => doc.media_type === "document").length,
      images: activeDocuments.filter((doc) => doc.media_type === "image").length,
      audio: activeDocuments.filter((doc) => doc.media_type === "audio").length,
      video: activeDocuments.filter((doc) => doc.media_type === "video").length,
      processing: activeDocuments.filter((doc) =>
        ["pending_upload", "uploaded", "processing"].includes(doc.status),
      ).length,
      failed: activeDocuments.filter((doc) => ["failed", "unsupported"].includes(doc.status))
        .length,
      indexedChunks: chunkCountRes.count ?? 0,
    },
    provider: getProviderStatus(),
  };
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------
async function fetchMemories(db: Db, userId: string): Promise<MemoryRecord[]> {
  const { data, error } = await db
    .from("knowledge_memories")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(600);
  if (error) setupError(error);
  return ((data ?? []) as unknown[]).map(parseMemory);
}

async function insertMemoryVersion(
  db: Db,
  userId: string,
  memory: Pick<MemoryRecord, "id" | "version" | "title" | "content" | "source_type" | "status">,
  changedBy: string,
  reason: string,
): Promise<void> {
  const { error } = await db.from("knowledge_memory_versions").upsert(
    {
      user_id: userId,
      memory_id: memory.id,
      version: memory.version,
      title: memory.title,
      content: memory.content,
      source_type: memory.source_type,
      status: memory.status,
      changed_by: changedBy,
      reason,
    },
    { onConflict: "memory_id,version", ignoreDuplicates: true },
  );
  if (error && !isMissingKnowledgeTableError(error)) {
    console.warn("Memory version not stored", error.message);
  }
}

async function upsertEntityLinks(
  db: Db,
  userId: string,
  sourceType: "memory" | "document",
  sourceId: string,
  links: Array<{
    entityType: "client" | "job" | "memory" | "document";
    entityId: string;
    relation?: string;
  }>,
): Promise<void> {
  const valid = links.filter((link) => Boolean(link.entityId));
  if (!valid.length) return;
  const rows = valid.map((link) => ({
    user_id: userId,
    source_type: sourceType,
    source_id: sourceId,
    entity_type: link.entityType,
    entity_id: link.entityId,
    relation: link.relation ?? "related",
  }));
  const { error } = await db.from("knowledge_entity_links").upsert(rows, {
    onConflict: "user_id,source_type,source_id,entity_type,entity_id,relation",
    ignoreDuplicates: true,
  });
  if (error && !isMissingKnowledgeTableError(error)) {
    console.warn("Entity link not stored", error.message);
  }
}

async function assertOwnedEntity(
  db: Db,
  userId: string,
  table: "clients" | "jobs" | "knowledge_documents",
  id: string,
  label: string,
): Promise<void> {
  const { data, error } = await db
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (table === "knowledge_documents" && isMissingKnowledgeTableError(error)) setupError(error);
    throw error;
  }
  if (!data) throw new Error(`${label} non trovato nel tuo ufficio.`);
}

async function saveMemoryCore(
  db: Db,
  userId: string,
  rawInput: MemoryInput,
): Promise<MemorySaveResult> {
  const input = memoryInputSchema.parse(rawInput);
  if (input.clientId) await assertOwnedEntity(db, userId, "clients", input.clientId, "Cliente");
  if (input.jobId) await assertOwnedEntity(db, userId, "jobs", input.jobId, "Lavoro");
  if (input.sourceDocumentId) {
    await assertOwnedEntity(
      db,
      userId,
      "knowledge_documents",
      input.sourceDocumentId,
      "Documento sorgente",
    );
  }
  const scopeKey =
    input.scope === "assistant"
      ? (input.assistantId ?? "")
      : (input.clientId ?? input.jobId ?? input.sourceDocumentId ?? "");
  const fingerprint = memoryFingerprint(input.title, input.content, input.scope, scopeKey);
  const existing = await fetchMemories(db, userId);

  if (input.id) {
    const current = existing.find((memory) => memory.id === input.id);
    if (!current) throw new Error("Memoria non trovata o già eliminata.");
    if (input.expectedVersion && current.version !== input.expectedVersion) {
      throw new Error(
        "Questa memoria è stata modificata in un'altra sessione. Ricarica e riprova.",
      );
    }
    const others = existing.filter((memory) => memory.id !== input.id);
    const decision = decideMemoryWrite(
      {
        scope: input.scope,
        assistant_id: input.assistantId ?? null,
        memory_type: input.memoryType,
        title: input.title,
        content: input.content,
        client_id: input.clientId ?? null,
        job_id: input.jobId ?? null,
        fingerprint,
      },
      others,
    );
    if (decision.duplicateOf && !input.force) {
      const duplicate = others.find((memory) => memory.id === decision.duplicateOf)!;
      return { memory: duplicate, duplicate: true, conflict: false };
    }
    const hasConflict = decision.conflictsWith.length > 0 && !input.force;
    const nextVersion = current.version + 1;
    const { data, error } = await db
      .from("knowledge_memories")
      .update({
        scope: input.scope,
        assistant_id: input.assistantId ?? null,
        memory_type: input.memoryType,
        title: input.title,
        content: input.content,
        source_type: hasConflict ? "conflict" : input.sourceType,
        confidence: input.confidence,
        status: hasConflict ? "conflict" : "active",
        fingerprint,
        version: nextVersion,
        conflict_group: hasConflict ? decision.conflictGroup : null,
        client_id: input.clientId ?? null,
        job_id: input.jobId ?? null,
        source_document_id: input.sourceDocumentId ?? current.source_document_id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", current.id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error) setupError(error);
    const updated = parseMemory(data);
    await insertMemoryVersion(
      db,
      userId,
      current,
      "user_update",
      "Snapshot precedente alla modifica",
    );
    await insertMemoryVersion(db, userId, updated, "user_update", "Modifica utente");
    if (hasConflict) {
      for (const conflictId of decision.conflictsWith) {
        await db
          .from("knowledge_memories")
          .update({ status: "conflict", conflict_group: decision.conflictGroup })
          .eq("id", conflictId)
          .eq("user_id", userId)
          .eq("status", "active");
      }
    }
    if (updated.client_id || updated.job_id || updated.source_document_id) {
      const links: Array<{ entityType: "client" | "job" | "document"; entityId: string }> = [];
      if (updated.client_id) links.push({ entityType: "client", entityId: updated.client_id });
      if (updated.job_id) links.push({ entityType: "job", entityId: updated.job_id });
      if (updated.source_document_id)
        links.push({ entityType: "document", entityId: updated.source_document_id });
      await upsertEntityLinks(db, userId, "memory", updated.id, links);
    }
    await audit(db, userId, "memory_update", "memory", updated.id, {
      conflict: hasConflict,
      version: updated.version,
    });
    return {
      memory: updated,
      duplicate: false,
      conflict: hasConflict,
      ...(hasConflict ? { conflictWith: decision.conflictsWith } : {}),
    };
  }

  const decision = decideMemoryWrite(
    {
      scope: input.scope,
      assistant_id: input.assistantId ?? null,
      memory_type: input.memoryType,
      title: input.title,
      content: input.content,
      client_id: input.clientId ?? null,
      job_id: input.jobId ?? null,
      fingerprint,
    },
    existing,
  );
  if (decision.duplicateOf && !input.force) {
    const duplicate = existing.find((memory) => memory.id === decision.duplicateOf)!;
    return { memory: duplicate, duplicate: true, conflict: false };
  }
  const hasConflict = decision.conflictsWith.length > 0 && !input.force;
  const { data, error } = await db
    .from("knowledge_memories")
    .insert({
      user_id: userId,
      scope: input.scope,
      assistant_id: input.assistantId ?? null,
      memory_type: input.memoryType,
      title: input.title,
      content: input.content,
      source_type: hasConflict ? "conflict" : input.sourceType,
      source_ref: input.sourceDocumentId
        ? { documentId: input.sourceDocumentId, createdFrom: "manual" }
        : { createdFrom: "manual" },
      confidence: input.confidence,
      status: hasConflict ? "conflict" : "active",
      fingerprint,
      version: 1,
      conflict_group: hasConflict ? decision.conflictGroup : null,
      client_id: input.clientId ?? null,
      job_id: input.jobId ?? null,
      source_document_id: input.sourceDocumentId ?? null,
    })
    .select("*")
    .single();
  if (error) setupError(error);
  const created = parseMemory(data);
  await insertMemoryVersion(db, userId, created, "user_create", "Creazione memoria");
  if (hasConflict) {
    for (const conflictId of decision.conflictsWith) {
      await db
        .from("knowledge_memories")
        .update({ status: "conflict", conflict_group: decision.conflictGroup })
        .eq("id", conflictId)
        .eq("user_id", userId)
        .eq("status", "active");
    }
  }
  const links: Array<{ entityType: "client" | "job" | "document"; entityId: string }> = [];
  if (created.client_id) links.push({ entityType: "client", entityId: created.client_id });
  if (created.job_id) links.push({ entityType: "job", entityId: created.job_id });
  if (created.source_document_id)
    links.push({ entityType: "document", entityId: created.source_document_id });
  await upsertEntityLinks(db, userId, "memory", created.id, links);
  await audit(db, userId, "memory_create", "memory", created.id, {
    scope: created.scope,
    conflict: hasConflict,
  });
  return {
    memory: created,
    duplicate: false,
    conflict: hasConflict,
    ...(hasConflict ? { conflictWith: decision.conflictsWith } : {}),
  };
}

export async function saveMemory(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: MemoryInput,
): Promise<MemorySaveResult> {
  return saveMemoryCore(loose(rawDb), userId, input);
}

export async function forgetMemory(
  rawDb: SupabaseClient<Database>,
  userId: string,
  memoryId: string,
): Promise<{ ok: true }> {
  const db = loose(rawDb);
  const { data, error } = await db
    .from("knowledge_memories")
    .update({
      status: "forgotten",
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", memoryId)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();
  if (error) setupError(error);
  if (!data) throw new Error("Memoria non trovata.");
  await audit(db, userId, "memory_forget", "memory", memoryId);
  return { ok: true };
}

export async function resolveMemoryStatus(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: { memoryId: string; action: "keep" | "obsolete" | "restore" },
): Promise<MemorySaveResult> {
  const db = loose(rawDb);
  const { data: currentRaw, error: currentError } = await db
    .from("knowledge_memories")
    .select("*")
    .eq("id", input.memoryId)
    .eq("user_id", userId)
    .maybeSingle();
  if (currentError) setupError(currentError);
  if (!currentRaw) throw new Error("Memoria non trovata.");
  const current = parseMemory(currentRaw);
  const now = new Date().toISOString();
  let patch: Record<string, unknown>;
  if (input.action === "keep") {
    patch = {
      status: "active",
      source_type: "verified",
      conflict_group: null,
      deleted_at: null,
      updated_at: now,
      version: current.version + 1,
    };
  } else if (input.action === "restore") {
    patch = { status: "active", deleted_at: null, updated_at: now, version: current.version + 1 };
  } else {
    patch = {
      status: "obsolete",
      conflict_group: null,
      updated_at: now,
      version: current.version + 1,
    };
  }
  const { data, error } = await db
    .from("knowledge_memories")
    .update(patch)
    .eq("id", current.id)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) setupError(error);
  const updated = parseMemory(data);
  if (input.action === "keep" && current.conflict_group) {
    const { data: groupRows } = await db
      .from("knowledge_memories")
      .select("*")
      .eq("user_id", userId)
      .eq("conflict_group", current.conflict_group)
      .neq("id", current.id);
    const group = ((groupRows ?? []) as unknown[]).map(parseMemory);
    for (const row of group) {
      await db
        .from("knowledge_memories")
        .update({ status: "superseded", conflict_group: null, updated_at: now })
        .eq("id", row.id)
        .eq("user_id", userId);
    }
  }
  await insertMemoryVersion(db, userId, updated, "user_resolution", `Azione: ${input.action}`);
  await audit(db, userId, "memory_resolve", "memory", input.memoryId, { action: input.action });
  return { memory: updated, duplicate: false, conflict: false };
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------
export interface CreateUploadResult {
  document: KnowledgeDocument;
  upload: { path: string; token: string; signedUrl: string };
}

export async function createUpload(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: CreateUploadInput,
): Promise<CreateUploadResult> {
  const db = loose(rawDb);
  const format: FormatInfo | null = formatForFileName(input.fileName);
  if (!format) {
    throw new FileValidationError(
      "Formato non supportato. Sono accettati documenti (PDF, DOCX, XLSX, TXT, CSV, MD, RTF, HTML, XML, JSON, ZIP), immagini, audio e video tra i formati elencati.",
      "type",
    );
  }
  if (input.clientId) await assertOwnedEntity(db, userId, "clients", input.clientId, "Cliente");
  if (input.jobId) await assertOwnedEntity(db, userId, "jobs", input.jobId, "Lavoro");
  if (input.sizeBytes <= 0) throw new FileValidationError("Il file è vuoto.", "empty");
  const limit = maxBytesFor(format);
  if (input.sizeBytes > limit) {
    throw new FileValidationError(
      `File troppo grande per ${format.label}: limite ${Math.round(limit / (1024 * 1024))} MB.`,
      "size",
    );
  }
  const sanitized = sanitizeFileName(input.fileName);
  const documentId = crypto.randomUUID();
  const path = `${userId}/${documentId}/${sanitized}`;
  const title = (input.title?.trim() || input.fileName.replace(/\.[^.]+$/, "")).slice(0, 300);
  const { data: signed, error: signedError } = await db.storage
    .from(KNOWLEDGE_BUCKET)
    .createSignedUploadUrl(path);
  if (signedError || !signed) {
    const detail = signedError?.message ?? "risposta vuota";
    console.error("Knowledge signed upload error", signedError);
    if (/bucket|not found|policy|row-level/i.test(detail)) {
      throw new Error(
        `Bucket privato "${KNOWLEDGE_BUCKET}" non disponibile o policy Storage mancante. Applica la migrazione docs/migrations/20261217_knowledge_memory.sql tramite Lovable. (${detail})`,
      );
    }
    throw new Error(`Impossibile preparare il caricamento privato: ${detail}`);
  }
  const metadata: Record<string, unknown> = {
    format: format.ext,
    support: format.support,
    declaredMime: input.mimeType,
    ...(input.clientMetadata.durationSeconds !== undefined
      ? { durationSeconds: input.clientMetadata.durationSeconds }
      : {}),
    ...(input.clientMetadata.width !== undefined ? { width: input.clientMetadata.width } : {}),
    ...(input.clientMetadata.height !== undefined ? { height: input.clientMetadata.height } : {}),
  };
  const { data, error } = await db
    .from("knowledge_documents")
    .insert({
      id: documentId,
      user_id: userId,
      title,
      file_name: input.fileName,
      sanitized_name: sanitized,
      mime_type: input.mimeType || format.mime,
      detected_mime: null,
      media_type: format.mediaType,
      size_bytes: input.sizeBytes,
      sha256: null,
      storage_path: path,
      status: "pending_upload",
      processing_stage: "upload",
      progress: 0,
      extracted_metadata: metadata,
      client_id: input.clientId ?? null,
      job_id: input.jobId ?? null,
      assistant_id: input.assistantId ?? null,
      analysis_mode: input.analysisMode,
      embedding_status: "pending",
    })
    .select("*")
    .single();
  if (error) setupError(error);
  const document = parseDocument(data);
  await audit(db, userId, "upload_create", "document", document.id, {
    fileName: input.fileName,
    sizeBytes: input.sizeBytes,
  });
  return {
    document,
    upload: {
      path: signed.path ?? path,
      token: signed.token,
      signedUrl: signed.signedUrl,
    },
  };
}

// ---------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------
const MAX_EMBED_CHUNKS = 180;

async function getOwnedDocument(
  db: Db,
  userId: string,
  documentId: string,
): Promise<KnowledgeDocument> {
  const { data, error } = await db
    .from("knowledge_documents")
    .select("*")
    .eq("id", documentId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) setupError(error);
  if (!data) throw new Error("Documento non trovato o eliminato.");
  return parseDocument(data);
}

async function updateDoc(
  db: Db,
  userId: string,
  documentId: string,
  patch: Record<string, unknown>,
): Promise<KnowledgeDocument> {
  const { data, error } = await db
    .from("knowledge_documents")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", documentId)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) setupError(error);
  return parseDocument(data);
}

async function updateJob(
  db: Db,
  userId: string,
  jobId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await db
    .from("knowledge_jobs")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("user_id", userId);
  if (error && !isMissingKnowledgeTableError(error)) {
    console.warn("Knowledge job update failed", error.message);
  }
}

async function insertAnalysis(
  db: Db,
  userId: string,
  documentId: string,
  input: {
    analysisType: KnowledgeAnalysis["analysis_type"];
    provider: string;
    model: string;
    status: KnowledgeAnalysis["status"];
    result?: Record<string, unknown>;
    textContent?: string | null;
    errorMessage?: string | null;
  },
): Promise<KnowledgeAnalysis | null> {
  const { data, error } = await db
    .from("knowledge_analyses")
    .insert({
      user_id: userId,
      document_id: documentId,
      analysis_type: input.analysisType,
      provider: input.provider,
      model: input.model,
      status: input.status,
      result: input.result ?? {},
      text_content: input.textContent ?? null,
      error_message: input.errorMessage ?? null,
    })
    .select("*")
    .single();
  if (error) {
    if (isMissingKnowledgeTableError(error)) setupError(error);
    console.warn("Analysis not stored", error.message);
    return null;
  }
  return parseAnalysis(data);
}

interface DocMetadata {
  [key: string]: unknown;
  warnings?: string[];
  extractionMethod?: string;
  needsOcr?: boolean;
  ai?: unknown;
  width?: number;
  height?: number;
  vision?: { description: string; facts: string[]; model: string };
  durationSeconds?: number | null;
  matchedClientId?: string | null;
  matchedJobId?: string | null;
  memoriesCreated?: number;
}

interface ProcessInnerResult {
  ok: boolean;
  duplicate?: boolean;
  document?: KnowledgeDocument;
  error?: string;
  warnings: string[];
  memoriesCreated?: number;
  chunksIndexed?: number;
}

async function saveDocumentMemory(
  db: Db,
  userId: string,
  doc: KnowledgeDocument,
  text: string,
  meta: Record<string, unknown>,
  aiSummary: string | null,
): Promise<{
  memoryId: string | null;
  memoryCreated: boolean;
  matchedClientId: string | null;
  matchedJobId: string | null;
}> {
  if (doc.media_type === "frame") {
    return {
      memoryId: null,
      memoryCreated: false,
      matchedClientId: doc.client_id,
      matchedJobId: doc.job_id,
    };
  }
  const facts = extractFacts(text);
  const clientsRes = await db.from("clients").select("id,name").eq("user_id", userId).limit(500);
  const jobsRes = await db.from("jobs").select("id,title").eq("user_id", userId).limit(500);
  if (clientsRes.error) throw clientsRes.error;
  if (jobsRes.error) throw jobsRes.error;
  const clients = ((clientsRes.data ?? []) as Array<{ id: string; name: string }>).map((row) => ({
    id: row.id,
    name: row.name,
  }));
  const jobs = ((jobsRes.data ?? []) as Array<{ id: string; title: string }>).map((row) => ({
    id: row.id,
    title: row.title,
  }));
  const matched = matchEntitiesInText(text, clients, jobs);
  const clientId = doc.client_id ?? matched.clientIds[0] ?? null;
  const jobId = doc.job_id ?? matched.jobIds[0] ?? null;
  const summaryParts: string[] = [];
  if (aiSummary) summaryParts.push(aiSummary);
  if (facts.summary && !aiSummary) summaryParts.push(facts.summary);
  if (facts.measures.length) {
    summaryParts.push(
      `Misure rilevate nel testo: ${facts.measures
        .slice(0, 12)
        .map((measure) => measure.raw)
        .join(", ")}.`,
    );
  }
  if (facts.prices.length) {
    summaryParts.push(
      `Importi rilevati nel testo: ${facts.prices
        .slice(0, 10)
        .map((price) => price.raw)
        .join(", ")}.`,
    );
  }
  if (facts.materials.length) {
    summaryParts.push(`Materiali/parole chiave: ${facts.materials.join(", ")}.`);
  }
  if (facts.productCodes.length) {
    summaryParts.push(`Codici: ${facts.productCodes.slice(0, 10).join(", ")}.`);
  }
  const warnings = Array.isArray(meta["warnings"]) ? (meta["warnings"] as unknown[]) : [];
  if (warnings.length) {
    summaryParts.push(
      `Avvertenze: ${warnings.filter((item): item is string => typeof item === "string").join(" ")}`,
    );
  }
  let content = normalizeText(summaryParts.join("\n")).slice(0, 7000);
  if (!content) {
    content = truncateText(normalizeText(text), 2000);
  }
  if (!content) {
    return {
      memoryId: null,
      memoryCreated: false,
      matchedClientId: clientId,
      matchedJobId: jobId,
    };
  }
  const mediaLabel =
    doc.media_type === "image"
      ? "Immagine"
      : doc.media_type === "audio"
        ? "Audio"
        : doc.media_type === "video"
          ? "Video"
          : "Documento";
  const result = await saveMemoryCore(db, userId, {
    scope: "workspace",
    memoryType: "documental",
    sourceType: "document_extracted",
    title: `${mediaLabel}: ${doc.title}`.slice(0, 300),
    content,
    confidence: doc.media_type === "document" ? 0.82 : 0.7,
    clientId,
    jobId,
    sourceDocumentId: doc.id,
    ...(doc.assistant_id
      ? { assistantId: doc.assistant_id as "sofia" | "giulia" | "elena" | "marta" }
      : {}),
  });
  return {
    memoryId: result.memory.id,
    memoryCreated: !result.duplicate,
    matchedClientId: clientId,
    matchedJobId: jobId,
  };
}

async function processDocumentCore(
  db: Db,
  userId: string,
  input: { documentId: string; forceOcr: boolean; analyzeWithAi: boolean },
): Promise<ProcessInnerResult> {
  const document = await getOwnedDocument(db, userId, input.documentId);
  const warnings: string[] = [];
  const jobType: KnowledgeJob["job_type"] =
    document.media_type === "image" || document.media_type === "frame"
      ? "process_image"
      : document.media_type === "audio"
        ? "process_audio"
        : document.media_type === "video"
          ? "process_video"
          : "process_document";
  const attempts = document.attempts + 1;
  const { data: jobRaw, error: jobError } = await db
    .from("knowledge_jobs")
    .insert({
      user_id: userId,
      document_id: document.id,
      job_type: jobType,
      status: "processing",
      progress: 5,
      attempts,
      max_attempts: 3,
      payload: { forceOcr: input.forceOcr, analyzeWithAi: input.analyzeWithAi },
      started_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (jobError) setupError(jobError);
  const job = parseJob(jobRaw);

  const setStage = async (stage: string, progress: number, extra: Record<string, unknown> = {}) => {
    await updateDoc(db, userId, document.id, {
      status: "processing",
      processing_stage: stage,
      progress,
      attempts,
      error_message: null,
      ...extra,
    });
    await updateJob(db, userId, job.id, { progress });
  };

  try {
    await setStage("verifica file", 12);
    const rejectFile = async (reason: string) => {
      const message = `Validazione file fallita: ${reason}`;
      await db.storage
        .from(KNOWLEDGE_BUCKET)
        .remove([document.storage_path])
        .catch(() => undefined);
      await updateDoc(db, userId, document.id, {
        status: "unsupported",
        processing_stage: "validazione",
        progress: 100,
        error_message: message,
        attempts,
      });
      await updateJob(db, userId, job.id, {
        status: "failed",
        progress: 100,
        error_message: message,
        completed_at: new Date().toISOString(),
      });
      await audit(db, userId, "upload_rejected", "document", document.id, { reason });
      return { ok: false, error: message, warnings };
    };
    const { data: blob, error: downloadError } = await db.storage
      .from(KNOWLEDGE_BUCKET)
      .download(document.storage_path);
    if (downloadError || !blob) {
      throw new Error(
        `File non trovato nello storage privato: ${downloadError?.message ?? "oggetto assente"}.`,
      );
    }
    const declaredFormat = formatForFileName(document.file_name);
    const declaredLimit = declaredFormat
      ? maxBytesFor(declaredFormat)
      : Math.max(...Object.values(MAX_FILE_BYTES));
    if (typeof blob.size === "number" && blob.size > declaredLimit) {
      return await rejectFile(
        `File troppo grande${declaredFormat ? ` per ${declaredFormat.label}` : ""}: limite ${Math.round(declaredLimit / (1024 * 1024))} MB.`,
      );
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let validated;
    try {
      validated = validateFileBytes({
        bytes,
        fileName: document.file_name,
        declaredMime: document.mime_type,
      });
    } catch (error) {
      if (error instanceof FileValidationError) return await rejectFile(error.message);
      throw error;
    }
    if (validated.warnings.length) warnings.push(...validated.warnings);
    const sha256 = await sha256Hex(bytes);
    await setStage("deduplicazione", 20, {
      sha256,
      detected_mime: validated.mime,
      mime_type: validated.mime,
    });

    const { data: duplicateRaw, error: duplicateError } = await db
      .from("knowledge_documents")
      .select("*")
      .eq("user_id", userId)
      .eq("sha256", sha256)
      .eq("status", "ready")
      .neq("id", document.id)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    if (duplicateError && !isMissingKnowledgeTableError(duplicateError)) setupError(duplicateError);
    if (duplicateRaw) {
      const duplicate = parseDocument(duplicateRaw);
      const inheritedClientId = document.client_id ?? duplicate.client_id;
      const inheritedJobId = document.job_id ?? duplicate.job_id;
      const meta = {
        ...document.extracted_metadata,
        duplicate_of: duplicate.id,
      };
      const updated = await updateDoc(db, userId, document.id, {
        status: "ready",
        processing_stage: "duplicato",
        progress: 100,
        sha256,
        detected_mime: validated.mime,
        mime_type: validated.mime,
        extracted_text: duplicate.extracted_text,
        extracted_metadata: meta,
        embedding_status: duplicate.embedding_status,
        indexed_at: new Date().toISOString(),
        client_id: inheritedClientId,
        job_id: inheritedJobId,
        attempts,
      });
      const links: Array<{
        entityType: "client" | "job" | "memory" | "document";
        entityId: string;
        relation?: string;
      }> = [];
      if (inheritedClientId) links.push({ entityType: "client", entityId: inheritedClientId });
      if (inheritedJobId) links.push({ entityType: "job", entityId: inheritedJobId });
      links.push({ entityType: "document", entityId: duplicate.id, relation: "duplicate_of" });
      const { data: duplicateMemories } = await db
        .from("knowledge_memories")
        .select("id")
        .eq("user_id", userId)
        .eq("source_document_id", duplicate.id)
        .neq("status", "forgotten")
        .is("deleted_at", null)
        .limit(20);
      for (const memory of (duplicateMemories ?? []) as Array<{ id?: unknown }>) {
        if (typeof memory.id === "string") {
          links.push({ entityType: "memory", entityId: memory.id, relation: "extracted_from" });
        }
      }
      await upsertEntityLinks(db, userId, "document", document.id, links);
      await insertAnalysis(db, userId, document.id, {
        analysisType: "document_extraction",
        provider: "local",
        model: "dedup-sha256",
        status: "completed",
        result: { duplicateOf: duplicate.id },
        textContent: null,
      });
      await updateJob(db, userId, job.id, {
        status: "completed",
        progress: 100,
        result: { duplicateOf: duplicate.id },
        completed_at: new Date().toISOString(),
      });
      await audit(db, userId, "upload_duplicate", "document", document.id, {
        duplicateOf: duplicate.id,
      });
      return { ok: true, duplicate: true, document: updated, warnings };
    }

    let extractedText = "";
    let extractionMethod = "none";
    let metadata: DocMetadata = {
      ...document.extracted_metadata,
      format: validated.format.ext,
      support: validated.format.support,
      warnings,
    };
    let aiSummary: string | null = null;
    let embeddingStatus: KnowledgeDocument["embedding_status"] = "pending";
    const sourceBlob = new Blob([bytes as BlobPart], { type: validated.mime });

    if (document.media_type === "document") {
      await setStage("estrazione testo", 32);
      try {
        const extraction = await extractDocumentText(bytes, validated.format);
        extractedText = extraction.text;
        extractionMethod = extraction.method;
        warnings.push(...extraction.warnings);
        metadata.warnings = warnings;
        metadata.extractionMethod = extraction.method;
        metadata.needsOcr = extraction.needsOcr;
        await insertAnalysis(db, userId, document.id, {
          analysisType: "document_extraction",
          provider: "local",
          model: extraction.method,
          status: "completed",
          result: {
            method: extraction.method,
            chars: extraction.text.length,
            warnings: extraction.warnings,
          },
          textContent: truncateText(extraction.text, 20_000),
        });
        if (extraction.needsOcr) {
          await insertAnalysis(db, userId, document.id, {
            analysisType: "ocr",
            provider: "lovable-gateway",
            model: getProviderStatus().visionModel,
            status: "unavailable",
            result: { reason: "PDF senza livello di testo" },
            errorMessage:
              "OCR PDF scansionato non disponibile in questo runtime (serve rasterizzazione pagine). Carica immagini delle pagine oppure un PDF con testo selezionabile.",
          });
          warnings.push(
            "PDF scansionato senza testo estraibile: l'OCR automatico del PDF non è disponibile in questo ambiente.",
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Errore estrazione documento.";
        await insertAnalysis(db, userId, document.id, {
          analysisType: "document_extraction",
          provider: "local",
          model: validated.format.ext,
          status: "failed",
          errorMessage: message,
        });
        throw new Error(`Estrazione testo fallita: ${message}`);
      }
      if (input.analyzeWithAi && extractedText.trim().length >= 30) {
        await setStage("analisi AI documento", 50);
        try {
          const analysis = await analyzeDocumentText(extractedText, document.title);
          aiSummary = [analysis.summary, ...analysis.keyFacts.slice(0, 12)]
            .filter(Boolean)
            .join(" ");
          metadata.ai = analysis;
          if (analysis.warnings.length) warnings.push(...analysis.warnings);
          metadata.warnings = warnings;
          await insertAnalysis(db, userId, document.id, {
            analysisType: "document_extraction",
            provider: "lovable-gateway",
            model: analysis.model,
            status: "completed",
            result: analysis as unknown as Record<string, unknown>,
            textContent: aiSummary.slice(0, 4000),
          });
        } catch (error) {
          const message = describeProviderError(error);
          warnings.push(`Analisi AI documento non disponibile: ${message}`);
          metadata.warnings = warnings;
          await insertAnalysis(db, userId, document.id, {
            analysisType: "document_extraction",
            provider: "lovable-gateway",
            model: getProviderStatus().chatModel,
            status: providerErrorType(error),
            errorMessage: message,
          });
        }
      }
    } else if (document.media_type === "image" || document.media_type === "frame") {
      await setStage("analisi immagine", 32);
      if (validated.mime === "image/svg+xml") {
        extractedText = svgToText(decodeTextBytes(bytes));
        extractionMethod = "svg_text";
        metadata.warnings = warnings;
      }
      const dimensions = detectImageDimensions(bytes, validated.mime);
      if (dimensions) {
        metadata.width = dimensions.width;
        metadata.height = dimensions.height;
      }
      if (input.analyzeWithAi && validated.mime !== "image/svg+xml") {
        await setStage("vision / ocr", 48);
        try {
          if (bytes.byteLength > 8 * 1024 * 1024) {
            throw new Error(
              "Immagine oltre 8 MB: ridimensiona o converti in JPEG/PNG più leggero per l'analisi vision.",
            );
          }
          const dataUrl = `data:${validated.mime};base64,${bytesToBase64(bytes)}`;
          const mode = input.forceOcr ? "ocr" : "vision";
          const prompt = input.forceOcr
            ? "Esegui OCR fedele dell'immagine: trascrivi tutto il testo leggibile mantenendo l'ordine, poi elenca separatamente i dati numerici visibili."
            : "Analizza l'immagine per un ufficio tecnico: descrivi cosa mostra, trascrivi il testo leggibile se presente ed elenca misure, codici, materiali, importi o dati visibili.";
          const vision = await analyzeImageWithVision({ dataUrl, prompt, mode });
          extractedText = normalizeText(
            [vision.text, vision.facts.length ? `Dati visibili:\n${vision.facts.join("\n")}` : ""]
              .filter(Boolean)
              .join("\n"),
          );
          extractionMethod = `vision_${vision.model}`;
          metadata.vision = {
            description: vision.description,
            facts: vision.facts,
            model: vision.model,
          };
          await insertAnalysis(db, userId, document.id, {
            analysisType: input.forceOcr ? "ocr" : "vision",
            provider: "lovable-gateway",
            model: vision.model,
            status: "completed",
            result: { description: vision.description, facts: vision.facts },
            textContent: truncateText(vision.text, 20_000),
          });
        } catch (error) {
          const message = describeProviderError(error);
          warnings.push(`Analisi immagine non disponibile: ${message}`);
          metadata.warnings = warnings;
          await insertAnalysis(db, userId, document.id, {
            analysisType: input.forceOcr ? "ocr" : "vision",
            provider: "lovable-gateway",
            model: getProviderStatus().visionModel,
            status: providerErrorType(error),
            errorMessage: message,
          });
        }
      } else if (!input.analyzeWithAi) {
        warnings.push("Analisi AI/OCR non richiesta: immagine archiviata senza testo estratto.");
      } else {
        warnings.push("SVG: estratto il testo statico; nessuna analisi vision applicata.");
      }
      metadata.warnings = warnings;
    } else if (document.media_type === "audio") {
      await setStage("trascrizione audio", 32);
      if (input.analyzeWithAi) {
        try {
          const transcription = await transcribeAudioFile(sourceBlob, document.file_name);
          extractedText = transcription.text;
          extractionMethod = `transcription_${transcription.model}`;
          const { error: transcriptionError } = await db.from("knowledge_transcriptions").insert({
            user_id: userId,
            document_id: document.id,
            provider: "lovable-gateway",
            model: transcription.model,
            language: transcription.language,
            text: transcription.text,
            segments: [],
          });
          if (transcriptionError && !isMissingKnowledgeTableError(transcriptionError)) {
            warnings.push("Trascrizione non salvata nella tabella dedicata.");
          }
          await insertAnalysis(db, userId, document.id, {
            analysisType: "transcription",
            provider: "lovable-gateway",
            model: transcription.model,
            status: "completed",
            result: { chars: transcription.text.length },
            textContent: truncateText(transcription.text, 20_000),
          });
        } catch (error) {
          const message = describeProviderError(error);
          warnings.push(`Trascrizione non disponibile: ${message}`);
          metadata.warnings = warnings;
          await insertAnalysis(db, userId, document.id, {
            analysisType: "transcription",
            provider: "lovable-gateway",
            model: getProviderStatus().transcriptionModel,
            status: providerErrorType(error),
            errorMessage: message,
          });
        }
      } else {
        warnings.push("Trascrizione non richiesta: audio archiviato senza trascrizione.");
      }
      metadata.warnings = warnings;
    } else if (document.media_type === "video") {
      await setStage("analisi video", 32);
      const parsedVideo = detectVideoMetadata(bytes);
      metadata = { ...metadata, ...parsedVideo };
      const durationSeconds =
        typeof metadata["durationSeconds"] === "number" ? metadata["durationSeconds"] : null;
      if (input.analyzeWithAi) {
        if (bytes.byteLength <= 25 * 1024 * 1024) {
          try {
            const transcription = await transcribeAudioFile(sourceBlob, document.file_name);
            extractedText = transcription.text;
            extractionMethod = `video_transcription_${transcription.model}`;
            const { error: transcriptionError } = await db.from("knowledge_transcriptions").insert({
              user_id: userId,
              document_id: document.id,
              provider: "lovable-gateway",
              model: transcription.model,
              language: transcription.language,
              text: transcription.text,
              segments: [],
            });
            if (transcriptionError && !isMissingKnowledgeTableError(transcriptionError)) {
              warnings.push("Trascrizione video non salvata nella tabella dedicata.");
            }
            await insertAnalysis(db, userId, document.id, {
              analysisType: "transcription",
              provider: "lovable-gateway",
              model: transcription.model,
              status: "completed",
              result: { chars: transcription.text.length, source: "video" },
              textContent: truncateText(transcription.text, 20_000),
            });
          } catch (error) {
            const message = describeProviderError(error);
            warnings.push(`Trascrizione traccia audio video non disponibile: ${message}`);
            await insertAnalysis(db, userId, document.id, {
              analysisType: "transcription",
              provider: "lovable-gateway",
              model: getProviderStatus().transcriptionModel,
              status: providerErrorType(error),
              errorMessage: message,
            });
          }
        } else {
          warnings.push(
            "Video oltre 25 MB: trascrizione audio non inviata al provider; usa i fotogrammi per l'analisi visiva.",
          );
        }
      } else {
        warnings.push("Analisi video non richiesta: video archiviato senza trascrizione.");
      }
      warnings.push(
        durationSeconds
          ? "Per l'analisi visiva carica fotogrammi dal browser (campionamento automatico nella sezione Memoria e Knowledge Base)."
          : "Durata non rilevabile dal contenitore: il browser carica i fotogrammi per l'analisi visiva.",
      );
      metadata.warnings = warnings;
    }

    let chunksIndexed = 0;
    let memoriesCreated = 0;
    const textForIndex = normalizeText(extractedText);
    const metaForSave: DocMetadata = {
      ...metadata,
      warnings,
      extractionMethod,
    };
    let finalClientId = document.client_id;
    let finalJobId = document.job_id;

    if (textForIndex.length >= 20) {
      await setStage("indicizzazione", 68);
      const chunks = chunkText(textForIndex, {
        maxChars: 1200,
        overlapChars: 150,
        maxChunks: MAX_EMBED_CHUNKS,
      });
      const { error: deleteChunksError } = await db
        .from("knowledge_chunks")
        .delete()
        .eq("document_id", document.id)
        .eq("user_id", userId);
      if (deleteChunksError) setupError(deleteChunksError);
      let embeddings: number[][] | null = null;
      let embeddingModel: string | null = null;
      if (chunks.length) {
        const provider = getProviderStatus();
        if (provider.aiConfigured) {
          try {
            embeddings = await embedTexts(chunks.map((chunk) => chunk.content));
            embeddingModel = provider.embeddingModel;
            embeddingStatus = "ready";
          } catch (error) {
            embeddingStatus = providerErrorType(error) === "unavailable" ? "unavailable" : "failed";
            warnings.push(`Embedding AI non creati: ${describeProviderError(error)}`);
            await insertAnalysis(db, userId, document.id, {
              analysisType: "embedding",
              provider: "lovable-gateway",
              model: provider.embeddingModel,
              status: embeddingStatus === "unavailable" ? "unavailable" : "failed",
              errorMessage: describeProviderError(error),
            });
          }
        } else {
          embeddingStatus = "unavailable";
        }
        const rows = chunks.map((chunk, index) => ({
          user_id: userId,
          document_id: document.id,
          chunk_index: chunk.index,
          content: chunk.content,
          token_count: chunk.tokenCount,
          metadata: {
            documentId: document.id,
            title: document.title,
            mediaType: document.media_type,
            pageHint: null,
          },
          embedding: embeddings?.[index] ?? null,
          embedding_model: embeddings?.[index] ? embeddingModel : null,
        }));
        for (let offset = 0; offset < rows.length; offset += 25) {
          const { error: chunkError } = await db
            .from("knowledge_chunks")
            .insert(rows.slice(offset, offset + 25));
          if (chunkError) setupError(chunkError);
        }
        chunksIndexed = rows.length;
      } else {
        embeddingStatus = "skipped";
      }
      await setStage("memoria documentale", 86);
      const savedMemory = await saveDocumentMemory(
        db,
        userId,
        document,
        textForIndex,
        metaForSave,
        aiSummary,
      );
      if (savedMemory.memoryCreated) memoriesCreated += 1;
      finalClientId = savedMemory.matchedClientId;
      finalJobId = savedMemory.matchedJobId;
      metaForSave.matchedClientId = finalClientId;
      metaForSave.matchedJobId = finalJobId;
      if (document.media_type !== "frame") {
        const links: Array<{
          entityType: "client" | "job" | "memory" | "document";
          entityId: string;
          relation?: string;
        }> = [];
        if (finalClientId) links.push({ entityType: "client", entityId: finalClientId });
        if (finalJobId) links.push({ entityType: "job", entityId: finalJobId });
        if (savedMemory.memoryId)
          links.push({
            entityType: "memory",
            entityId: savedMemory.memoryId,
            relation: "extracted_from",
          });
        if (links.length) await upsertEntityLinks(db, userId, "document", document.id, links);
      }
    } else {
      embeddingStatus = "skipped";
      warnings.push(
        "Nessun testo indicizzabile: il file resta archiviato ma non entra nella ricerca RAG.",
      );
    }

    if (memoriesCreated > 0) metaForSave.memoriesCreated = memoriesCreated;
    const ready = await updateDoc(db, userId, document.id, {
      status: "ready",
      processing_stage: textForIndex.length >= 20 ? "completato" : "archiviato_senza_testo",
      progress: 100,
      sha256,
      detected_mime: validated.mime,
      mime_type: validated.mime,
      error_message: null,
      extracted_text: truncateText(textForIndex, 400_000) || null,
      extracted_metadata: metaForSave,
      embedding_status: embeddingStatus,
      indexed_at: new Date().toISOString(),
      client_id: finalClientId,
      job_id: finalJobId,
      attempts,
    });
    await updateJob(db, userId, job.id, {
      status: "completed",
      progress: 100,
      result: {
        chunks: chunksIndexed,
        memories: memoriesCreated,
        warnings,
        embeddingStatus,
      },
      completed_at: new Date().toISOString(),
      next_attempt_at: null,
    });
    await audit(db, userId, "document_processed", "document", document.id, {
      status: "ready",
      chunks: chunksIndexed,
      memories: memoriesCreated,
      embeddingStatus,
    });

    // Frame analysis is also folded into the parent video text for convenience.
    if (
      document.media_type === "frame" &&
      document.parent_document_id &&
      textForIndex.length >= 10
    ) {
      try {
        const parent = await getOwnedDocument(db, userId, document.parent_document_id);
        const stamp =
          document.frame_timestamp_seconds !== null
            ? `${Number(document.frame_timestamp_seconds).toFixed(1)}s`
            : "n/d";
        const appended = truncateText(
          normalizeText(`${parent.extracted_text ?? ""}\n[Fotogramma ${stamp}] ${textForIndex}`),
          400_000,
        );
        await updateDoc(db, userId, parent.id, { extracted_text: appended });
      } catch (error) {
        console.warn("Parent video frame text not appended", error);
      }
    }

    return {
      ok: true,
      document: ready,
      warnings,
      memoriesCreated,
      chunksIndexed,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Elaborazione non riuscita.";
    console.error("Knowledge processing failed", error);
    try {
      await updateDoc(db, userId, document.id, {
        status: "failed",
        processing_stage: "errore",
        progress: 100,
        error_message: message.slice(0, 1000),
        attempts,
      });
      const retry = attempts < 3;
      await updateJob(db, userId, job.id, {
        status: retry ? "retrying" : "failed",
        progress: 100,
        error_message: message.slice(0, 1000),
        next_attempt_at: retry ? new Date(Date.now() + 60_000).toISOString() : null,
        completed_at: retry ? null : new Date().toISOString(),
      });
    } catch (inner) {
      if (isMissingKnowledgeTableError(inner)) throw new Error(KNOWLEDGE_SETUP_HINT);
    }
    return { ok: false, error: message, warnings };
  }
}

export async function processDocument(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: { documentId: string; forceOcr: boolean; analyzeWithAi: boolean },
): Promise<ProcessInnerResult> {
  return processDocumentCore(loose(rawDb), userId, input);
}

export async function uploadVideoFrame(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: { documentId: string; timestampSeconds: number; mimeType: string; dataBase64: string },
): Promise<{ frame: KnowledgeDocument; processed: ProcessInnerResult }> {
  const db = loose(rawDb);
  const parent = await getOwnedDocument(db, userId, input.documentId);
  if (parent.media_type !== "video") {
    throw new Error("I fotogrammi possono essere caricati solo per un video.");
  }
  const { count, error: countError } = await db
    .from("knowledge_documents")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("parent_document_id", parent.id)
    .eq("media_type", "frame")
    .is("deleted_at", null);
  if (countError) setupError(countError);
  if ((count ?? 0) >= 12) throw new Error("Limite di 12 fotogrammi per video raggiunto.");
  const bytes = base64ToBytes(input.dataBase64);
  if (bytes.byteLength > 1_500_000)
    throw new FileValidationError("Fotogramma troppo grande.", "size");
  const extension =
    input.mimeType === "image/png" ? "png" : input.mimeType === "image/webp" ? "webp" : "jpg";
  const fileName = `frame_${Math.round(input.timestampSeconds * 10)}.${extension}`;
  const validated = validateFileBytes({ bytes, fileName, declaredMime: input.mimeType });
  const sha256 = await sha256Hex(bytes);
  const frameId = crypto.randomUUID();
  const fileNameSafe = generateUploadFileName(frameId, validated.sanitized);
  const path = `${userId}/${parent.id}/${fileNameSafe}`;
  const { error: uploadError } = await db.storage
    .from(KNOWLEDGE_BUCKET)
    .upload(path, bytes, { contentType: validated.mime, upsert: false });
  if (uploadError) {
    throw new Error(`Impossibile salvare il fotogramma: ${uploadError.message}`);
  }
  const { data, error } = await db
    .from("knowledge_documents")
    .insert({
      id: frameId,
      user_id: userId,
      title: `${parent.title} — fotogramma ${input.timestampSeconds.toFixed(1)}s`.slice(0, 300),
      file_name: fileName,
      sanitized_name: validated.sanitized,
      mime_type: validated.mime,
      detected_mime: validated.mime,
      media_type: "frame",
      size_bytes: bytes.byteLength,
      sha256,
      storage_path: path,
      status: "uploaded",
      processing_stage: "upload",
      progress: 0,
      extracted_metadata: { timestampSeconds: input.timestampSeconds },
      client_id: parent.client_id,
      job_id: parent.job_id,
      assistant_id: parent.assistant_id,
      analysis_mode: "auto",
      parent_document_id: parent.id,
      frame_timestamp_seconds: input.timestampSeconds,
      embedding_status: "pending",
    })
    .select("*")
    .single();
  if (error) setupError(error);
  const frame = parseDocument(data);
  await audit(db, userId, "frame_upload", "document", frame.id, {
    parentDocumentId: parent.id,
    timestampSeconds: input.timestampSeconds,
  });
  const processed = await processDocumentCore(db, userId, {
    documentId: frame.id,
    forceOcr: false,
    analyzeWithAi: true,
  });
  const refreshed = processed.document ?? frame;
  return { frame: refreshed, processed };
}

export async function createSignedDownloadUrl(
  rawDb: SupabaseClient<Database>,
  userId: string,
  documentId: string,
): Promise<{ url: string; expiresIn: number }> {
  const db = loose(rawDb);
  const doc = await getOwnedDocument(db, userId, documentId);
  const expiresIn = 300;
  const { data, error } = await db.storage
    .from(KNOWLEDGE_BUCKET)
    .createSignedUrl(doc.storage_path, expiresIn);
  if (error || !data?.signedUrl) {
    throw new Error(`Impossibile generare link privato: ${error?.message ?? "errore sconosciuto"}`);
  }
  return { url: data.signedUrl, expiresIn };
}

export async function deleteDocument(
  rawDb: SupabaseClient<Database>,
  userId: string,
  documentId: string,
): Promise<{ ok: true }> {
  const db = loose(rawDb);
  const doc = await getOwnedDocument(db, userId, documentId);
  const paths = [doc.storage_path];
  const { data: children } = await db
    .from("knowledge_documents")
    .select("id,storage_path")
    .eq("user_id", userId)
    .eq("parent_document_id", doc.id);
  for (const child of (children ?? []) as Array<{ id: string; storage_path: string }>) {
    paths.push(child.storage_path);
  }
  const childIds = ((children ?? []) as Array<{ id: string }>).map((child) => child.id);
  const allDocIds = [doc.id, ...childIds];
  if (paths.length) {
    const { error: storageError } = await db.storage.from(KNOWLEDGE_BUCKET).remove(paths);
    if (storageError) {
      console.warn("Storage delete warning", storageError.message);
    }
  }
  const { error: chunksError } = await db
    .from("knowledge_chunks")
    .delete()
    .in("document_id", allDocIds)
    .eq("user_id", userId);
  if (chunksError) setupError(chunksError);
  await db.from("knowledge_analyses").delete().in("document_id", allDocIds).eq("user_id", userId);
  await db
    .from("knowledge_transcriptions")
    .delete()
    .in("document_id", allDocIds)
    .eq("user_id", userId);
  await db.from("knowledge_jobs").delete().in("document_id", allDocIds).eq("user_id", userId);
  const { data: derivedMemories } = await db
    .from("knowledge_memories")
    .select("id")
    .eq("user_id", userId)
    .in("source_document_id", allDocIds);
  const derivedIds = ((derivedMemories ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (derivedIds.length) {
    await db
      .from("knowledge_memory_versions")
      .delete()
      .eq("user_id", userId)
      .in("memory_id", derivedIds);
  }
  const now = new Date().toISOString();
  await db
    .from("knowledge_memories")
    .update({ status: "forgotten", deleted_at: now, updated_at: now })
    .eq("user_id", userId)
    .in("source_document_id", allDocIds);
  await db
    .from("knowledge_entity_links")
    .delete()
    .eq("user_id", userId)
    .eq("source_type", "document")
    .in("source_id", allDocIds);
  const { error: docError } = await db
    .from("knowledge_documents")
    .delete()
    .in("id", allDocIds)
    .eq("user_id", userId);
  if (docError) setupError(docError);
  await audit(db, userId, "document_delete", "document", doc.id, { paths: paths.length });
  return { ok: true };
}

export async function updateDocumentLinks(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: {
    documentId: string;
    title?: string | undefined;
    clientId?: string | null | undefined;
    jobId?: string | null | undefined;
    assistantId?: string | null | undefined;
  },
): Promise<KnowledgeDocument> {
  const db = loose(rawDb);
  const doc = await getOwnedDocument(db, userId, input.documentId);
  if (typeof input.clientId === "string") {
    const { data, error } = await db
      .from("clients")
      .select("id")
      .eq("id", input.clientId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Cliente non trovato.");
  }
  if (typeof input.jobId === "string") {
    const { data, error } = await db
      .from("jobs")
      .select("id")
      .eq("id", input.jobId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Lavoro non trovato.");
  }
  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) patch["title"] = input.title.trim().slice(0, 300);
  if (input.clientId !== undefined) patch["client_id"] = input.clientId;
  if (input.jobId !== undefined) patch["job_id"] = input.jobId;
  if (input.assistantId !== undefined) patch["assistant_id"] = input.assistantId;
  const updated = await updateDoc(db, userId, doc.id, patch);
  await db
    .from("knowledge_memories")
    .update({
      ...(input.clientId !== undefined ? { client_id: input.clientId } : {}),
      ...(input.jobId !== undefined ? { job_id: input.jobId } : {}),
      ...(input.title !== undefined ? { title: `Documento: ${updated.title}`.slice(0, 300) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("source_document_id", doc.id);
  await db
    .from("knowledge_entity_links")
    .delete()
    .eq("user_id", userId)
    .eq("source_type", "document")
    .eq("source_id", doc.id);
  const links: Array<{ entityType: "client" | "job"; entityId: string }> = [];
  if (updated.client_id) links.push({ entityType: "client", entityId: updated.client_id });
  if (updated.job_id) links.push({ entityType: "job", entityId: updated.job_id });
  if (links.length) await upsertEntityLinks(db, userId, "document", updated.id, links);
  await audit(db, userId, "document_update", "document", doc.id, { fields: Object.keys(patch) });
  return updated;
}

// ---------------------------------------------------------------------------
// RAG search
// ---------------------------------------------------------------------------
export interface KnowledgeSearchResponse {
  hits: KnowledgeSearchHit[];
  mode: "semantic" | "keyword";
  embeddingUsed: boolean;
  warning: string | null;
}

async function fetchChunksAndDocs(
  db: Db,
  userId: string,
): Promise<{
  chunks: Array<Record<string, unknown> & { documentTitle: string; assistantId: string | null }>;
  docs: Map<string, KnowledgeDocument>;
}> {
  const [chunksRes, docsRes] = await Promise.all([
    db
      .from("knowledge_chunks")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(600),
    db
      .from("knowledge_documents")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .limit(500),
  ]);
  if (chunksRes.error) setupError(chunksRes.error);
  if (docsRes.error) setupError(docsRes.error);
  const docs = new Map<string, KnowledgeDocument>();
  for (const raw of (docsRes.data ?? []) as unknown[]) {
    const doc = parseDocument(raw);
    docs.set(doc.id, doc);
  }
  const chunks: Array<
    Record<string, unknown> & { documentTitle: string; assistantId: string | null }
  > = [];
  for (const raw of (chunksRes.data ?? []) as unknown[]) {
    const parsed = chunkRowSchema.safeParse(raw);
    if (!parsed.success) continue;
    const doc = docs.get(parsed.data.document_id);
    if (!doc) continue;
    chunks.push({
      ...(parsed.data as unknown as Record<string, unknown>),
      documentTitle: doc.title,
      assistantId: doc.assistant_id,
    });
  }
  return { chunks, docs };
}

export async function searchKnowledge(
  rawDb: SupabaseClient<Database>,
  userId: string,
  input: {
    query: string;
    types?: Array<"memory" | "document" | "chunk" | "media"> | undefined;
    assistantId?: "sofia" | "giulia" | "elena" | "marta" | undefined;
    limit: number;
  },
): Promise<KnowledgeSearchResponse> {
  const db = loose(rawDb);
  const types = input.types?.length ? input.types : ["memory", "chunk"];
  const wantMemory = types.includes("memory");
  const wantChunk =
    types.includes("chunk") || types.includes("document") || types.includes("media");
  const limit = Math.min(Math.max(input.limit, 1), 50);
  let queryEmbedding: number[] | null = null;
  let warning: string | null = null;
  let embeddingUsed = false;
  if (wantChunk && getProviderStatus().aiConfigured) {
    try {
      const vectors = await embedTexts([input.query]);
      queryEmbedding = vectors[0] ?? null;
      embeddingUsed = Boolean(queryEmbedding);
    } catch (error) {
      warning = `Ricerca semantica non disponibile, uso ricerca testuale: ${describeProviderError(error)}`;
    }
  } else if (wantChunk) {
    warning = "Embedding AI non configurati: ricerca testuale locale.";
  }

  const hits: KnowledgeSearchHit[] = [];
  if (wantMemory) {
    const memories = await fetchMemories(db, userId);
    const ranked = rankMemoriesForAssistant(memories, input.assistantId, input.query, limit);
    hits.push(...memoriesToHits(ranked));
  }
  if (wantChunk) {
    const { chunks } = await fetchChunksAndDocs(db, userId);
    const eligible = chunks.filter((chunk) =>
      input.assistantId
        ? chunk.assistantId === null || chunk.assistantId === input.assistantId
        : true,
    );
    const parsedChunks = eligible
      .filter((chunk) => Array.isArray(chunk["embedding"]) || chunk["embedding"] === null)
      .map((chunk) => ({
        id: String(chunk["id"]),
        user_id: String(chunk["user_id"]),
        document_id: String(chunk["document_id"]),
        chunk_index: Number(chunk["chunk_index"]),
        content: String(chunk["content"]),
        token_count: Number(chunk["token_count"]),
        metadata: chunkRowSchema.parse(chunk).metadata,
        embedding: (chunk["embedding"] as number[] | null) ?? null,
        embedding_model: (chunk["embedding_model"] as string | null) ?? null,
        created_at: String(chunk["created_at"]),
        documentTitle: String(chunk["documentTitle"]),
      }));
    const ranked = rankChunks(parsedChunks, input.query, queryEmbedding, limit);
    hits.push(...chunksToHits(ranked));
  }
  hits.sort((a, b) => b.score - a.score);
  return {
    hits: hits.slice(0, limit),
    mode: embeddingUsed ? "semantic" : "keyword",
    embeddingUsed,
    warning,
  };
}

/** Retrieves scoped memory + document context for assistant answers. */
export async function retrieveKnowledgeContext(
  rawDb: SupabaseClient<Database>,
  userId: string,
  assistantId: "sofia" | "giulia" | "elena" | "marta",
  query: string,
): Promise<{ hits: KnowledgeSearchHit[]; context: string }> {
  const db = loose(rawDb);
  try {
    const memories = await fetchMemories(db, userId);
    const rankedMemories = rankMemoriesForAssistant(memories, assistantId, query, 6);
    let rankedChunks: ReturnType<typeof rankChunks> = [];
    try {
      const { chunks } = await fetchChunksAndDocs(db, userId);
      let queryEmbedding: number[] | null = null;
      if (getProviderStatus().aiConfigured) {
        try {
          const vectors = await embedTexts([query]);
          queryEmbedding = vectors[0] ?? null;
        } catch {
          queryEmbedding = null;
        }
      }
      const eligible = chunks
        .filter((chunk) => chunk.assistantId === null || chunk.assistantId === assistantId)
        .map((chunk) => ({
          id: String(chunk["id"]),
          user_id: String(chunk["user_id"]),
          document_id: String(chunk["document_id"]),
          chunk_index: Number(chunk["chunk_index"]),
          content: String(chunk["content"]),
          token_count: Number(chunk["token_count"]),
          metadata: chunkRowSchema.parse(chunk).metadata,
          embedding: (chunk["embedding"] as number[] | null) ?? null,
          embedding_model: (chunk["embedding_model"] as string | null) ?? null,
          created_at: String(chunk["created_at"]),
          documentTitle: String(chunk["documentTitle"]),
        }));
      rankedChunks = rankChunks(eligible, query, queryEmbedding, 4);
    } catch (error) {
      if (isMissingKnowledgeTableError(error)) throw error;
      console.warn("Knowledge chunk retrieval skipped", error);
    }
    const hits = [...memoriesToHits(rankedMemories), ...chunksToHits(rankedChunks)].slice(0, 10);
    return { hits, context: buildKnowledgeContext(hits) };
  } catch (error) {
    if (isMissingKnowledgeTableError(error)) {
      return { hits: [], context: "" };
    }
    console.warn("Knowledge retrieval skipped", error);
    return { hits: [], context: "" };
  }
}

export function relativeKindField(mime: string): string {
  return mime.split("/")[0] ?? "other";
}
