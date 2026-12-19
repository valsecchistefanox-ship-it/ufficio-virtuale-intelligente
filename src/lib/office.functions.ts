import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  sections,
  kinds,
  entrySchema,
  validateStatus,
  assistantSchema,
  assistants,
  type EntryInput,
  type Kind,
} from "./office/model";
import { isMissingColumnError, isMissingRelationError } from "./office/db-errors";
import {
  COMPANY_PROFILE_SKILL_ID,
  companyProfileSchema,
  serializeCompanyProfile,
} from "./office/company-profile";
import { handoffSchema } from "./office/workspace-store";
import { cloudWorkspaceExtensionsSchema } from "./office/extensions";
import { quoteAssistantRequestSchema } from "./office/quote-assistant";
import { enforceRateLimit } from "./knowledge/rate-limit";

export const getOffice = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      section: z.enum(sections),
      q: z.string().max(100).default(""),
      page: z.number().default(1),
    }),
  )
  .handler(async ({ data, context }) => {
    const { readOffice } = await import("./office/data.server");
    return readOffice(context.supabase, context.userId, data.section, data.q, data.page);
  });
export const saveEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ entry: entrySchema, confirmed: z.literal(true) }))
  .handler(async ({ data, context }) => {
    const e = data.entry;
    validateStatus(e);
    const db = context.supabase;
    const { tables } = await import("./office/data.server");
    const rows = await import("./office/rows.server");
    let result;
    switch (e.kind) {
      case "clienti": {
        const row = rows.clientRow(context.userId, e);
        result = e.id
          ? await db
              .from("clients")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("clients").insert(row).select("id").single();
        break;
      }
      case "lavori": {
        const row = rows.jobRow(context.userId, e);
        result = e.id
          ? await db
              .from("jobs")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("jobs").insert(row).select("id").single();
        break;
      }
      case "listino": {
        const row = rows.priceRow(context.userId, e);
        result = e.id
          ? await db
              .from("price_items")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("price_items").insert(row).select("id").single();
        break;
      }
      case "agenda": {
        const row = rows.appointmentRow(context.userId, e);
        result = e.id
          ? await db
              .from("appointments")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("appointments").insert(row).select("id").single();
        break;
      }
      case "fatture": {
        const row = rows.invoiceRow(context.userId, e);
        result = e.id
          ? await db
              .from("invoices")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("invoices").insert(row).select("id").single();
        break;
      }
      case "email": {
        const row = rows.emailRow(context.userId, e);
        result = e.id
          ? await db
              .from("email_drafts")
              .update(row)
              .eq("id", e.id)
              .eq("user_id", context.userId)
              .select("id")
              .single()
          : await db.from("email_drafts").insert(row).select("id").single();
        break;
      }
    }
    if (result.error) {
      console.error("Office save failed", tables[e.kind], result.error);
      throw new Error("Non riesco a salvare. Verifica i dati e riprova.");
    }
    return result.data;
  });

/** Imports validated backup entries as new records, never overwriting existing rows. */
export const importEntries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      entries: z
        .array(entrySchema.omit({ id: true }))
        .min(1)
        .max(500),
      confirmed: z.literal(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const rows = await import("./office/rows.server");
    const { readOffice } = await import("./office/data.server");
    const { entryNaturalKey } = await import("./office/backup");
    const grouped = new Map<Kind, EntryInput[]>();
    for (const entry of data.entries) {
      const list = grouped.get(entry.kind) ?? [];
      list.push(entry);
      grouped.set(entry.kind, list);
    }

    // Check the current server rows too, so replaying the same backup or
    // importing from two devices can never create duplicate records.
    const existing = await readOffice(db, context.userId, "controllo");
    const seen = new Set<string>();
    for (const kind of kinds) {
      for (const entry of existing.items[kind]) seen.add(entryNaturalKey(entry));
    }

    let imported = 0;
    let failed = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (const [kind, entries] of grouped) {
      const fresh = entries.filter((entry) => {
        const key = entryNaturalKey({ ...entry, kind });
        if (seen.has(key)) {
          skipped += 1;
          return false;
        }
        seen.add(key);
        return true;
      });
      if (!fresh.length) continue;
      try {
        switch (kind) {
          case "clienti": {
            const { error } = await db
              .from("clients")
              .insert(fresh.map((e) => rows.clientRow(context.userId, e)));
            if (error) throw error;
            break;
          }
          case "lavori": {
            const { error } = await db
              .from("jobs")
              .insert(fresh.map((e) => rows.jobRow(context.userId, e)));
            if (error) throw error;
            break;
          }
          case "listino": {
            const { error } = await db
              .from("price_items")
              .insert(fresh.map((e) => rows.priceRow(context.userId, e)));
            if (error) throw error;
            break;
          }
          case "agenda": {
            const { error } = await db
              .from("appointments")
              .insert(fresh.map((e) => rows.appointmentRow(context.userId, e)));
            if (error) throw error;
            break;
          }
          case "fatture": {
            const { error } = await db
              .from("invoices")
              .insert(fresh.map((e) => rows.invoiceRow(context.userId, e)));
            if (error) throw error;
            break;
          }
          case "email": {
            const { error } = await db
              .from("email_drafts")
              .insert(fresh.map((e) => rows.emailRow(context.userId, e)));
            if (error) throw error;
            break;
          }
        }
        imported += fresh.length;
      } catch (error) {
        failed += fresh.length;
        console.error("Office restore failed", kind, error);
        errors.push(`${kind}: ${error instanceof Error ? error.message : "errore sconosciuto"}`);
      }
    }

    return { imported, failed, skipped, errors };
  });
export const deleteEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      kind: z.enum(["clienti", "lavori", "listino", "agenda", "fatture", "email"]),
      id: z.string().uuid(),
      confirmed: z.literal(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const { tables } = await import("./office/data.server");
    const { error } = await context.supabase
      .from(tables[data.kind])
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw error;
    return { ok: true };
  });
export const saveSkill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ assistantId: assistantSchema, content: z.string().trim().min(30).max(16000) }),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("assistant_skills")
      .upsert({ user_id: context.userId, assistant_id: data.assistantId, content: data.content });
    if (error) throw error;
    return { ok: true };
  });
export const saveSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      name: z.string().trim().min(1).max(80),
      sector: z.string().trim().min(1).max(200),
      owner_name: z.string().max(80),
      email: z.union([z.email(), z.literal("")]),
      phone: z.string().max(60),
      profile: companyProfileSchema.optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { profile, ...core } = data;
    const { error } = await context.supabase
      .from("office_settings")
      .upsert({ ...core, user_id: context.userId });
    if (error) {
      if (
        isMissingRelationError(error, "office_settings") ||
        isMissingColumnError(error, "office_settings")
      ) {
        throw new Error(
          "Le impostazioni aziendali richiedono la tabella office_settings (migrazione 0001_office_customization). Chiedi di applicarla al database.",
        );
      }
      throw error;
    }
    if (profile) {
      const { error: profileError } = await context.supabase.from("assistant_skills").upsert({
        user_id: context.userId,
        assistant_id: COMPANY_PROFILE_SKILL_ID,
        content: serializeCompanyProfile(profile),
      });
      if (profileError) throw profileError;
    }
    return { ok: true };
  });
export const getMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ assistantId: assistantSchema }))
  .handler(async ({ data, context }) => {
    const first = await context.supabase
      .from("office_messages")
      .select("id,role,content,proposal")
      .eq("user_id", context.userId)
      .eq("assistant_id", data.assistantId)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(40);
    if (!first.error) {
      return (first.data ?? []).reverse();
    }
    if (!isMissingColumnError(first.error, "proposal")) throw first.error;
    console.warn("Office chat history missing proposal column, retrying without it", first.error);
    const fallback = await context.supabase
      .from("office_messages")
      .select("id,role,content")
      .eq("user_id", context.userId)
      .eq("assistant_id", data.assistantId)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(40);
    if (fallback.error) throw fallback.error;
    return (fallback.data ?? []).map((message) => ({ ...message, proposal: null })).reverse();
  });
const chatAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(240),
  type: z.string().trim().max(120),
  text: z.string().max(2000).optional(),
  imageDataUrl: z.string().max(3_000_000).optional(),
});

export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      assistantId: assistantSchema,
      message: z.string().trim().min(1).max(4000),
      attachments: z.array(chatAttachmentSchema).max(4).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    enforceRateLimit("chat", context.userId);
    const { answerOffice } = await import("./office/ai.server");
    const assistant = assistants.find((a) => a.id === data.assistantId);
    if (!assistant) throw new Error("Impiegata non trovata.");
    // Handoffs are loaded from the user's server-side persisted team context.
    return answerOffice(
      context.supabase,
      context.userId,
      assistant,
      data.message,
      {},
      data.attachments ?? [],
    );
  });

export const getHandoffs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadHandoffs } = await import("./office/handoffs.server");
    const handoffs = await loadHandoffs(context.supabase, context.userId);
    return { handoffs };
  });

const createHandoffSchema = z
  .object({
    from: assistantSchema,
    to: assistantSchema,
    reason: z.string().max(2000).optional(),
    message: z.string().max(4000).optional(),
    title: z.string().trim().max(180).optional(),
    context: z.string().max(3000).optional(),
    relatedClient: z.string().max(180).optional(),
    relatedJob: z.string().max(180).optional(),
    status: z.enum(["Da prendere in carico", "In lavorazione", "Completato"]).optional(),
  })
  .refine((value) => value.from !== value.to, {
    message: "Scegli una collega diversa da quella che passa l’incarico.",
  })
  .refine(
    (value) =>
      value.reason !== undefined ||
      value.message !== undefined ||
      (Boolean(value.title?.trim()) && Boolean(value.context?.trim())),
    { message: "Inserisci titolo e contesto del passaggio di consegne." },
  );

export const createHandoff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(createHandoffSchema)
  .handler(async ({ data, context }) => {
    const { createHandoffForUser } = await import("./office/handoffs.server");
    const result = await createHandoffForUser(context.supabase, context.userId, data);
    return result;
  });

export const updateHandoffStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().min(1).max(80),
      status: z.enum(["Da prendere in carico", "In lavorazione", "Completato"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { updateHandoffStatusForUser } = await import("./office/handoffs.server");
    return updateHandoffStatusForUser(context.supabase, context.userId, data.id, data.status);
  });

export const importHandoffs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      handoffs: z.array(handoffSchema).max(40),
    }),
  )
  .handler(async ({ data, context }) => {
    const { importHandoffsForUser } = await import("./office/handoffs.server");
    return importHandoffsForUser(context.supabase, context.userId, data.handoffs);
  });

export const getWorkspaceExtensions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadWorkspaceExtensionsForUser } = await import("./office/extensions.server");
    return loadWorkspaceExtensionsForUser(context.supabase, context.userId);
  });

export const saveWorkspaceExtensions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      extensions: cloudWorkspaceExtensionsSchema,
      expectedRevision: z.number().int().min(0).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    enforceRateLimit("workspace_write", context.userId);
    const { saveWorkspaceExtensionsForUser } = await import("./office/extensions.server");
    return saveWorkspaceExtensionsForUser(context.supabase, context.userId, data);
  });

export const analyzeQuoteAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(quoteAssistantRequestSchema)
  .handler(async ({ data, context }) => {
    enforceRateLimit("analysis", context.userId);
    const { analyzeQuoteAssistant: run } = await import("./office/quote-assistant.server");
    return run(context.supabase, context.userId, data);
  });
