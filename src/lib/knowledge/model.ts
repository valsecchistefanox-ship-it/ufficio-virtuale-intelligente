import { z } from "zod";

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);
const jsonObjectSchema = z.record(z.string(), jsonValueSchema);

export const KNOWLEDGE_BUCKET = "office-knowledge";

export const memoryScopes = ["workspace", "assistant", "personal"] as const;
export const memoryTypes = [
  "semantic",
  "episodic",
  "technical",
  "documental",
  "preference",
  "decision",
  "procedure",
  "issue",
  "solution",
  "error",
  "conversation",
  "business",
] as const;
export const memorySourceTypes = [
  "verified",
  "user_declared",
  "document_extracted",
  "ai_hypothesis",
  "obsolete",
  "conflict",
] as const;
export const memoryStatuses = [
  "active",
  "superseded",
  "conflict",
  "obsolete",
  "forgotten",
] as const;
export const mediaTypes = ["document", "image", "audio", "video", "frame"] as const;
export const documentStatuses = [
  "pending_upload",
  "uploaded",
  "processing",
  "ready",
  "unsupported",
  "failed",
] as const;
export const analysisTypes = [
  "document_extraction",
  "ocr",
  "vision",
  "video_summary",
  "transcription",
  "embedding",
] as const;
export const jobStatuses = [
  "queued",
  "processing",
  "retrying",
  "completed",
  "failed",
  "canceled",
] as const;
export const jobTypes = [
  "process_document",
  "process_image",
  "process_audio",
  "process_video",
  "embed",
  "reindex",
] as const;

export const memoryScopeSchema = z.enum(memoryScopes);
export const memoryTypeSchema = z.enum(memoryTypes);
export const memorySourceTypeSchema = z.enum(memorySourceTypes);
export const memoryStatusSchema = z.enum(memoryStatuses);
export const mediaTypeSchema = z.enum(mediaTypes);
export const documentStatusSchema = z.enum(documentStatuses);
export const analysisTypeSchema = z.enum(analysisTypes);
export const jobStatusSchema = z.enum(jobStatuses);
export const jobTypeSchema = z.enum(jobTypes);
export const assistantIdSchema = z.enum(["sofia", "giulia", "elena", "marta"]);

export const sourceLabels: Record<(typeof memorySourceTypes)[number], string> = {
  verified: "Verificato",
  user_declared: "Dichiarato dall'utente",
  document_extracted: "Estratto da documento",
  ai_hypothesis: "Ipotesi AI",
  obsolete: "Obsoleto",
  conflict: "In conflitto",
};

export const memoryStatusLabels: Record<(typeof memoryStatuses)[number], string> = {
  active: "Attiva",
  superseded: "Superata",
  conflict: "Da risolvere",
  obsolete: "Obsoleta",
  forgotten: "Dimenticata",
};

export const scopeLabels: Record<(typeof memoryScopes)[number], string> = {
  workspace: "Aziendale condivisa",
  assistant: "Ruolo impiegata",
  personal: "Personale",
};

export const memoryTypeLabels: Record<(typeof memoryTypes)[number], string> = {
  semantic: "Informazione",
  episodic: "Evento / lavoro",
  technical: "Tecnica",
  documental: "Documentale",
  preference: "Preferenza",
  decision: "Decisione",
  procedure: "Procedura",
  issue: "Problema",
  solution: "Soluzione",
  error: "Errore e rimedio",
  conversation: "Conversazione",
  business: "Aziendale",
};

export const mediaTypeLabels: Record<(typeof mediaTypes)[number], string> = {
  document: "Documento",
  image: "Immagine",
  audio: "Audio",
  video: "Video",
  frame: "Fotogramma video",
};

export const documentStatusLabels: Record<(typeof documentStatuses)[number], string> = {
  pending_upload: "In attesa di caricamento",
  uploaded: "Caricato",
  processing: "Elaborazione…",
  ready: "Pronto",
  unsupported: "Formato non supportato",
  failed: "Errore",
};

export const jobStatusLabels: Record<(typeof jobStatuses)[number], string> = {
  queued: "In coda",
  processing: "In elaborazione",
  retrying: "Nuovo tentativo",
  completed: "Completato",
  failed: "Fallito",
  canceled: "Annullato",
};

/** Memory creation input shared by server functions and UI forms. */
export const memoryInputSchema = z.object({
  id: z.string().uuid().optional(),
  scope: memoryScopeSchema.default("workspace"),
  assistantId: assistantIdSchema.nullable().optional(),
  memoryType: memoryTypeSchema.default("semantic"),
  sourceType: memorySourceTypeSchema.default("user_declared"),
  title: z.string().trim().min(1, "Inserisci un titolo.").max(300),
  content: z.string().trim().min(1, "Inserisci il contenuto.").max(8000),
  confidence: z.number().min(0).max(1).default(0.85),
  clientId: z.string().uuid().nullable().optional(),
  jobId: z.string().uuid().nullable().optional(),
  sourceDocumentId: z.string().uuid().nullable().optional(),
  force: z.boolean().optional(),
  expectedVersion: z.number().int().positive().optional(),
});
export type MemoryInput = z.infer<typeof memoryInputSchema>;

export const memorySearchSchema = z.object({
  query: z.string().trim().max(500).default(""),
  scope: memoryScopeSchema.optional(),
  memoryType: memoryTypeSchema.optional(),
  status: memoryStatusSchema.optional(),
  clientId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(200).default(80),
});

export const knowledgeSearchSchema = z.object({
  query: z.string().trim().min(1).max(500),
  types: z
    .array(z.enum(["memory", "document", "chunk", "media"]))
    .max(4)
    .optional(),
  assistantId: assistantIdSchema.optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

export const createUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(160).default("application/octet-stream"),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(200 * 1024 * 1024),
  title: z.string().trim().min(1).max(300).optional(),
  clientId: z.string().uuid().nullable().optional(),
  jobId: z.string().uuid().nullable().optional(),
  assistantId: assistantIdSchema.nullable().optional(),
  analysisMode: z.enum(["auto", "manual"]).default("manual"),
  clientMetadata: z
    .object({
      durationSeconds: z
        .number()
        .nonnegative()
        .max(24 * 3600)
        .optional(),
      width: z.number().int().positive().max(100000).optional(),
      height: z.number().int().positive().max(100000).optional(),
    })
    .default({}),
});
export type CreateUploadInput = z.infer<typeof createUploadSchema>;

export const processDocumentSchema = z.object({
  documentId: z.string().uuid(),
  forceOcr: z.boolean().default(false),
  analyzeWithAi: z.boolean().default(true),
});

export const frameUploadSchema = z.object({
  documentId: z.string().uuid(),
  timestampSeconds: z
    .number()
    .nonnegative()
    .max(24 * 3600),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  dataBase64: z
    .string()
    .min(16)
    .max(1_500_000)
    .regex(/^[A-Za-z0-9+/=]+$/, "Fotogramma non valido."),
});

export const analyzeDocumentSchema = z.object({
  documentId: z.string().uuid(),
  mode: z.enum(["vision", "ocr", "transcription", "document"]),
});

export const updateDocumentLinksSchema = z.object({
  documentId: z.string().uuid(),
  title: z.string().trim().min(1).max(300).optional(),
  clientId: z.string().uuid().nullable().optional(),
  jobId: z.string().uuid().nullable().optional(),
  assistantId: assistantIdSchema.nullable().optional(),
});

export const resolveMemorySchema = z.object({
  memoryId: z.string().uuid(),
  action: z.enum(["keep", "obsolete", "restore"]),
});

export const searchKnowledgeInputSchema = knowledgeSearchSchema;

export type MemoryRecord = {
  id: string;
  user_id: string;
  scope: (typeof memoryScopes)[number];
  assistant_id: string | null;
  memory_type: (typeof memoryTypes)[number];
  title: string;
  content: string;
  source_type: (typeof memorySourceTypes)[number];
  source_ref: JsonObject;
  confidence: number;
  status: (typeof memoryStatuses)[number];
  fingerprint: string;
  version: number;
  supersedes_id: string | null;
  conflict_group: string | null;
  client_id: string | null;
  job_id: string | null;
  source_document_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type KnowledgeDocument = {
  id: string;
  user_id: string;
  title: string;
  file_name: string;
  sanitized_name: string;
  mime_type: string;
  detected_mime: string | null;
  media_type: (typeof mediaTypes)[number];
  size_bytes: number;
  sha256: string | null;
  storage_path: string;
  status: (typeof documentStatuses)[number];
  processing_stage: string;
  progress: number;
  error_message: string | null;
  extracted_text: string | null;
  extracted_metadata: JsonObject;
  client_id: string | null;
  job_id: string | null;
  assistant_id: string | null;
  analysis_mode: "auto" | "manual";
  parent_document_id: string | null;
  frame_timestamp_seconds: number | null;
  embedding_status: "pending" | "ready" | "unavailable" | "skipped" | "failed";
  indexed_at: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type KnowledgeJob = {
  id: string;
  user_id: string;
  document_id: string | null;
  job_type: (typeof jobTypes)[number];
  status: (typeof jobStatuses)[number];
  progress: number;
  attempts: number;
  max_attempts: number;
  payload: JsonObject;
  result: JsonObject;
  error_message: string | null;
  next_attempt_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type KnowledgeAnalysis = {
  id: string;
  user_id: string;
  document_id: string;
  analysis_type: (typeof analysisTypes)[number];
  provider: string;
  model: string;
  status: "completed" | "failed" | "unavailable";
  result: JsonObject;
  text_content: string | null;
  error_message: string | null;
  created_at: string;
};

export type KnowledgeTranscription = {
  id: string;
  user_id: string;
  document_id: string;
  provider: string;
  model: string;
  language: string | null;
  text: string;
  segments: unknown[];
  created_at: string;
};

export type KnowledgeChunk = {
  id: string;
  user_id: string;
  document_id: string;
  chunk_index: number;
  content: string;
  token_count: number;
  metadata: JsonObject;
  embedding: number[] | null;
  embedding_model: string | null;
  created_at: string;
};

export type KnowledgeSearchHit = {
  type: "memory" | "document" | "chunk" | "media";
  id: string;
  documentId?: string;
  title: string;
  snippet: string;
  score: number;
  provenance: string;
  sourceType?: string;
  clientId?: string | null;
  jobId?: string | null;
  createdAt?: string;
};

export type ProviderStatus = {
  aiConfigured: boolean;
  chatModel: string;
  visionModel: string;
  embeddingModel: string;
  transcriptionModel: string;
  message: string;
};

export type KnowledgeOverview = {
  memories: MemoryRecord[];
  documents: KnowledgeDocument[];
  jobs: KnowledgeJob[];
  analyses: KnowledgeAnalysis[];
  counts: {
    memories: number;
    documents: number;
    images: number;
    audio: number;
    video: number;
    processing: number;
    failed: number;
    indexedChunks: number;
  };
  provider: ProviderStatus;
};

export type MemorySaveResult = {
  memory: MemoryRecord;
  duplicate: boolean;
  conflict: boolean;
  conflictWith?: string[];
};

const optionalUuid = z.string().uuid();

/** Row parsers keep server responses typed without trusting the transport. */
export const memoryRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  scope: memoryScopeSchema,
  assistant_id: z.string().nullable(),
  memory_type: memoryTypeSchema,
  title: z.string(),
  content: z.string(),
  source_type: memorySourceTypeSchema,
  source_ref: jsonObjectSchema.default({}),
  confidence: z.coerce.number(),
  status: memoryStatusSchema,
  fingerprint: z.string(),
  version: z.coerce.number(),
  supersedes_id: optionalUuid.nullable(),
  conflict_group: z.string().nullable(),
  client_id: optionalUuid.nullable(),
  job_id: optionalUuid.nullable(),
  source_document_id: optionalUuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export const documentRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  title: z.string(),
  file_name: z.string(),
  sanitized_name: z.string(),
  mime_type: z.string(),
  detected_mime: z.string().nullable(),
  media_type: mediaTypeSchema,
  size_bytes: z.coerce.number(),
  sha256: z.string().nullable(),
  storage_path: z.string(),
  status: documentStatusSchema,
  processing_stage: z.string(),
  progress: z.coerce.number(),
  error_message: z.string().nullable(),
  extracted_text: z.string().nullable(),
  extracted_metadata: jsonObjectSchema.default({}),
  client_id: optionalUuid.nullable(),
  job_id: optionalUuid.nullable(),
  assistant_id: z.string().nullable(),
  analysis_mode: z.enum(["auto", "manual"]),
  parent_document_id: optionalUuid.nullable(),
  frame_timestamp_seconds: z.coerce.number().nullable(),
  embedding_status: z.enum(["pending", "ready", "unavailable", "skipped", "failed"]),
  indexed_at: z.string().nullable(),
  attempts: z.coerce.number(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export const jobRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  document_id: optionalUuid.nullable(),
  job_type: jobTypeSchema,
  status: jobStatusSchema,
  progress: z.coerce.number(),
  attempts: z.coerce.number(),
  max_attempts: z.coerce.number(),
  payload: jsonObjectSchema.default({}),
  result: jsonObjectSchema.default({}),
  error_message: z.string().nullable(),
  next_attempt_at: z.string().nullable(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const chunkRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  document_id: optionalUuid,
  chunk_index: z.coerce.number(),
  content: z.string(),
  token_count: z.coerce.number(),
  metadata: jsonObjectSchema.default({}),
  embedding: z.array(z.number()).nullable(),
  embedding_model: z.string().nullable(),
  created_at: z.string(),
});

export const analysisRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  document_id: optionalUuid,
  analysis_type: analysisTypeSchema,
  provider: z.string(),
  model: z.string(),
  status: z.enum(["completed", "failed", "unavailable"]),
  result: jsonObjectSchema.default({}),
  text_content: z.string().nullable(),
  error_message: z.string().nullable(),
  created_at: z.string(),
});

export const transcriptionRowSchema = z.object({
  id: optionalUuid,
  user_id: optionalUuid,
  document_id: optionalUuid,
  provider: z.string(),
  model: z.string(),
  language: z.string().nullable(),
  text: z.string(),
  segments: z.array(z.unknown()).default([]),
  created_at: z.string(),
});

export function isMissingKnowledgeTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (/knowledge_memories|knowledge_documents|knowledge_jobs|knowledge_chunks|knowledge_analyses|knowledge_transcriptions|knowledge_entity_links|knowledge_versions|knowledge_audit/.test(
      message,
    ) &&
      /does not exist|schema cache|Could not find the table/i.test(message))
  );
}

export const KNOWLEDGE_SETUP_HINT =
  "Archivio Memoria e Knowledge Base non ancora inizializzato in Lovable Cloud. Applica la migrazione docs/migrations/20261217_knowledge_memory.sql tramite Lovable e riprova.";
