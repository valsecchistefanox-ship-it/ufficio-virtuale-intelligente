import { z } from "zod";
import {
  entrySchema,
  kinds,
  validateStatus,
  type EntryInput,
  type Kind,
  type OfficeData,
  type Settings,
} from "./model";
import { workspaceExtensionsSchema, type WorkspaceExtensions } from "./workspace-store";
import { normalizeClientName } from "./workflows";
import { companyProfileSchema, emptyCompanyProfile } from "./company-profile";

const settingsSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sector: z.string().trim().min(1).max(200),
  owner_name: z.string().max(80).default(""),
  email: z.union([z.email(), z.literal("")]).default(""),
  phone: z.string().max(60).default(""),
  profile: companyProfileSchema.optional(),
});

const skillSchema = z.object({
  assistant_id: z.string().min(1).max(40),
  content: z.string().min(1).max(16000),
});

/**
 * Restored rows always receive a new id, so backup files may carry ids that are
 * not database UUIDs (for example the readable ids used by the demo office).
 */
const backupEntrySchema = entrySchema.extend({
  id: z.string().max(120).optional(),
});

const itemsSchema = z.object({
  clienti: z.array(backupEntrySchema).default([]),
  lavori: z.array(backupEntrySchema).default([]),
  listino: z.array(backupEntrySchema).default([]),
  agenda: z.array(backupEntrySchema).default([]),
  fatture: z.array(backupEntrySchema).default([]),
  email: z.array(backupEntrySchema).default([]),
});

const backupPayloadSchema = z.object({
  exportedAt: z.string().max(80).optional(),
  version: z.string().max(80).optional(),
  settings: settingsSchema.optional(),
  skills: z.array(skillSchema).default([]),
  items: itemsSchema,
  extensions: workspaceExtensionsSchema.nullable().optional(),
});

export interface OfficeBackup {
  exportedAt?: string;
  version?: string;
  settings?: Settings;
  skills: { assistant_id: string; content: string }[];
  items: Record<Kind, EntryInput[]>;
  extensions: WorkspaceExtensions | null;
}

/** Validates a JSON backup produced by the office export before anything is written. */
export function parseOfficeBackup(text: string): OfficeBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Il file selezionato non è un JSON valido.");
  }
  const parsed = backupPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const detail = issue ? ` (${issue.path.join(".") || "radice"}: ${issue.message})` : "";
    throw new Error(`Backup non riconosciuto${detail}.`);
  }
  const data = parsed.data;
  const items = {} as Record<Kind, EntryInput[]>;
  for (const kind of kinds) {
    items[kind] = data.items[kind].map((entry, index) => {
      const normalized: EntryInput = { ...entry, kind };
      try {
        normalized.status = validateStatus(normalized);
      } catch {
        throw new Error(
          `Backup non riconosciuto (items.${kind}.${index}.status: stato non valido per ${kind}).`,
        );
      }
      return normalized;
    });
  }
  return {
    ...(data.exportedAt ? { exportedAt: data.exportedAt } : {}),
    ...(data.version ? { version: data.version } : {}),
    ...(data.settings
      ? {
          settings: {
            ...data.settings,
            profile: data.settings.profile ?? emptyCompanyProfile(),
          },
        }
      : {}),
    skills: data.skills,
    items,
    extensions: data.extensions ?? null,
  };
}

/**
 * Stable identity used to avoid importing the same record twice.
 * Every user-visible field is part of the key so distinct records that share
 * title, client, date and amount (for example two appointments on the same day
 * at different times) are never dropped as duplicates during a restore.
 */
export function entryNaturalKey(entry: EntryInput): string {
  return JSON.stringify([
    entry.kind,
    normalizeClientName(entry.title),
    normalizeClientName(entry.detail),
    entry.amount,
    entry.date,
    entry.time,
    entry.status,
    entry.category,
    entry.notes,
    entry.phone,
    entry.email,
    entry.location,
  ]);
}

function withoutId(entry: EntryInput): EntryInput {
  const copy = { ...entry };
  delete copy.id;
  return copy;
}

export interface OfficeImportPlan {
  entries: EntryInput[];
  duplicates: number;
  byKind: Record<Kind, number>;
}

/** Computes the non-destructive import plan for a validated backup. */
export function planOfficeImport(office: OfficeData, backup: OfficeBackup): OfficeImportPlan {
  const seen = new Set<string>();
  for (const kind of kinds) {
    for (const entry of office.items[kind]) seen.add(entryNaturalKey(entry));
  }

  const byKind: Record<Kind, number> = {
    clienti: 0,
    lavori: 0,
    listino: 0,
    agenda: 0,
    fatture: 0,
    email: 0,
  };
  const entries: EntryInput[] = [];
  let duplicates = 0;

  for (const kind of kinds) {
    for (const entry of backup.items[kind]) {
      const key = entryNaturalKey({ ...entry, kind });
      if (seen.has(key)) {
        duplicates += 1;
        continue;
      }
      seen.add(key);
      entries.push({ ...withoutId(entry), kind });
      byKind[kind] += 1;
    }
  }

  return { entries, duplicates, byKind };
}

export interface RestoreOutcome {
  imported: number;
  failed: number;
  duplicates: number;
  extensions: number;
  warnings: string[];
}

function mergeById<T extends { id: string }>(current: readonly T[], incoming: readonly T[]): T[] {
  const merged = new Map(current.map((item) => [item.id, item] as const));
  for (const item of incoming) {
    // Existing records win so restoring an old backup never overwrites newer local edits.
    if (!merged.has(item.id)) merged.set(item.id, item);
  }
  return Array.from(merged.values());
}

/** Merges restored extensions without removing anything already present. */
export function mergeWorkspaceExtensions(
  current: WorkspaceExtensions,
  incoming: WorkspaceExtensions,
): WorkspaceExtensions {
  return {
    suppliers: mergeById(current.suppliers, incoming.suppliers),
    inventory: mergeById(current.inventory, incoming.inventory),
    surveys: mergeById(current.surveys, incoming.surveys),
    installations: mergeById(current.installations, incoming.installations),
    documents: mergeById(current.documents, incoming.documents),
    afterSales: mergeById(current.afterSales, incoming.afterSales),
    automations: mergeById(current.automations, incoming.automations),
    handoffs: mergeById(current.handoffs, incoming.handoffs),
    activities: mergeById(current.activities, incoming.activities)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 80),
  };
}
