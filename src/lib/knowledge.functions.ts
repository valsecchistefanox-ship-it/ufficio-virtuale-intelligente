import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  createUploadSchema,
  frameUploadSchema,
  knowledgeSearchSchema,
  memoryInputSchema,
  processDocumentSchema,
  resolveMemorySchema,
  updateDocumentLinksSchema,
} from "./knowledge/model";
import { enforceRateLimit } from "./knowledge/rate-limit";

export const getKnowledgeOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({}))
  .handler(async ({ context }) => {
    const { getKnowledgeOverview: run } = await import("./knowledge/service.server");
    return run(context.supabase, context.userId);
  });

export const saveMemory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(memoryInputSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_write", context.userId);
    const { saveMemory: run } = await import("./knowledge/service.server");
    return run(context.supabase, context.userId, data);
  });

export const forgetMemory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ memoryId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_write", context.userId);
    const { forgetMemory: run } = await import("./knowledge/service.server");
    return run(context.supabase, context.userId, data.memoryId);
  });

export const resolveMemoryStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(resolveMemorySchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_write", context.userId);
    const { resolveMemoryStatus: run } = await import("./knowledge/service.server");
    return run(context.supabase, context.userId, data);
  });

export const searchKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(knowledgeSearchSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_search", context.userId);
    const { searchKnowledge: run } = await import("./knowledge/service.server");
    return run(context.supabase, context.userId, data);
  });

export const createKnowledgeUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(createUploadSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("upload_create", context.userId);
    const { createUpload } = await import("./knowledge/service.server");
    return createUpload(context.supabase, context.userId, data);
  });

export const processKnowledgeDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(processDocumentSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("document_process", context.userId);
    const { processDocument } = await import("./knowledge/service.server");
    return processDocument(context.supabase, context.userId, data);
  });

export const uploadKnowledgeVideoFrame = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(frameUploadSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("frame_upload", context.userId);
    const { uploadVideoFrame } = await import("./knowledge/service.server");
    return uploadVideoFrame(context.supabase, context.userId, data);
  });

export const getKnowledgeDownloadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ documentId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_search", context.userId);
    const { createSignedDownloadUrl } = await import("./knowledge/service.server");
    return createSignedDownloadUrl(context.supabase, context.userId, data.documentId);
  });

export const deleteKnowledgeDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ documentId: z.string().uuid(), confirmed: z.literal(true) }))
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_write", context.userId);
    const { deleteDocument } = await import("./knowledge/service.server");
    return deleteDocument(context.supabase, context.userId, data.documentId);
  });

export const updateKnowledgeDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(updateDocumentLinksSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("memory_write", context.userId);
    const { updateDocumentLinks } = await import("./knowledge/service.server");
    return updateDocumentLinks(context.supabase, context.userId, data);
  });
