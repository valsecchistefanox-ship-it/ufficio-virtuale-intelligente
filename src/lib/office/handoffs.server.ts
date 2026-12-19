import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { buildHandoffDraft, type TeamHandoff } from "./collaboration";
import { isMissingColumnError, isMissingRelationError } from "./db-errors";
import { readOffice } from "./data.server";
import {
  HANDOFFS_SKILL_ID,
  MAX_HANDOFFS,
  parseStoredHandoffs,
  serializeHandoffs,
} from "./handoffs";
import { assistantSchema, type AssistantId } from "./model";
import { handoffSchema } from "./workspace-store";

export const handoffStatusSchema = z.enum([
  "Da prendere in carico",
  "In lavorazione",
  "Completato",
]);
export type HandoffStatus = z.infer<typeof handoffStatusSchema>;

const handoffListSchema = z.array(handoffSchema).max(MAX_HANDOFFS);

export interface CreateHandoffInput {
  from: AssistantId;
  to: AssistantId;
  reason?: string | undefined;
  message?: string | undefined;
  title?: string | undefined;
  context?: string | undefined;
  relatedClient?: string | undefined;
  relatedJob?: string | undefined;
  status?: HandoffStatus | undefined;
}

function isMissingHandoffStorage(error: unknown): boolean {
  return isMissingRelationError(error, "assistant_skills") || isMissingColumnError(error);
}

/** Loads the user's persisted team handoffs from the reserved assistant_skills record. */
export async function loadHandoffs(
  db: SupabaseClient<Database>,
  userId: string,
): Promise<TeamHandoff[]> {
  const { data, error } = await db
    .from("assistant_skills")
    .select("content")
    .eq("user_id", userId)
    .eq("assistant_id", HANDOFFS_SKILL_ID)
    .maybeSingle();
  if (error) {
    if (isMissingHandoffStorage(error)) {
      console.warn("Office handoff storage unavailable", error);
      return [];
    }
    throw error;
  }
  return parseStoredHandoffs(data?.content);
}

/** Persists a validated list of handoffs for a user. */
export async function saveHandoffs(
  db: SupabaseClient<Database>,
  userId: string,
  handoffs: TeamHandoff[],
): Promise<TeamHandoff[]> {
  const validated = handoffListSchema.parse(handoffs);
  const { error } = await db.from("assistant_skills").upsert({
    user_id: userId,
    assistant_id: HANDOFFS_SKILL_ID,
    content: serializeHandoffs(validated),
  });
  if (error) {
    if (isMissingHandoffStorage(error)) {
      throw new Error("Lo spazio persistente dei passaggi di consegne non è disponibile.");
    }
    throw error;
  }
  return validated;
}

/** Creates a server-owned handoff (from an AI suggestion or the manual hub) and persists it. */
export async function createHandoffForUser(
  db: SupabaseClient<Database>,
  userId: string,
  input: CreateHandoffInput,
): Promise<{ handoff: TeamHandoff; handoffs: TeamHandoff[] }> {
  const from = assistantSchema.parse(input.from);
  const to = assistantSchema.parse(input.to);
  if (from === to) throw new Error("Scegli una collega diversa da quella che passa l’incarico.");

  const isAiSuggestion = input.reason !== undefined || input.message !== undefined;
  let handoff: TeamHandoff;
  if (isAiSuggestion) {
    const office = await readOffice(db, userId, "panoramica");
    const draft = buildHandoffDraft({
      from,
      to,
      reason: (input.reason ?? "").trim().slice(0, 2000),
      message: (input.message ?? "").trim().slice(0, 4000),
      office,
    });
    handoff = {
      id: randomUUID(),
      from,
      to,
      title: draft.title,
      context: draft.context,
      ...(draft.relatedClient ? { relatedClient: draft.relatedClient } : {}),
      ...(draft.relatedJob ? { relatedJob: draft.relatedJob } : {}),
      status: "Da prendere in carico",
      createdAt: new Date().toISOString(),
    };
  } else {
    const title = (input.title ?? "").trim();
    const context = (input.context ?? "").trim();
    if (!title) throw new Error("Inserisci un titolo per il passaggio di consegne.");
    if (!context) throw new Error("Descrivi il contesto del passaggio di consegne.");
    handoff = {
      id: randomUUID(),
      from,
      to,
      title: title.slice(0, 180),
      context: context.slice(0, 2000),
      ...(input.relatedClient?.trim()
        ? { relatedClient: input.relatedClient.trim().slice(0, 180) }
        : {}),
      ...(input.relatedJob?.trim() ? { relatedJob: input.relatedJob.trim().slice(0, 180) } : {}),
      status: input.status ?? "Da prendere in carico",
      createdAt: new Date().toISOString(),
    };
  }

  const existing = await loadHandoffs(db, userId);
  const handoffs = [handoff, ...existing.filter((item) => item.id !== handoff.id)].slice(
    0,
    MAX_HANDOFFS,
  );
  await saveHandoffs(db, userId, handoffs);
  return { handoff, handoffs };
}

const statusOrder: HandoffStatus[] = ["Da prendere in carico", "In lavorazione", "Completato"];

/** Advances a handoff status (or sets an explicit valid status) and persists it. */
export async function updateHandoffStatusForUser(
  db: SupabaseClient<Database>,
  userId: string,
  id: string,
  explicitStatus?: HandoffStatus,
): Promise<{ handoff: TeamHandoff; handoffs: TeamHandoff[] }> {
  const existing = await loadHandoffs(db, userId);
  const current = existing.find((item) => item.id === id);
  if (!current) throw new Error("Passaggio di consegne non trovato.");
  const requestedStatus =
    explicitStatus !== undefined ? handoffStatusSchema.parse(explicitStatus) : undefined;
  const nextStatus =
    requestedStatus ??
    statusOrder[(statusOrder.indexOf(current.status) + 1) % statusOrder.length] ??
    "Da prendere in carico";
  const updated: TeamHandoff = { ...current, status: nextStatus };
  const handoffs = existing.map((item) => (item.id === id ? updated : item));
  await saveHandoffs(db, userId, handoffs);
  return { handoff: updated, handoffs };
}

/** Creates one or more server-owned handoffs automatically (e.g. team routing from a command). */
export async function createHandoffsForUser(
  db: SupabaseClient<Database>,
  userId: string,
  inputs: CreateHandoffInput[],
): Promise<{ handoffs: TeamHandoff[]; created: TeamHandoff[] }> {
  const existing = await loadHandoffs(db, userId);
  if (!inputs.length) return { handoffs: existing, created: [] };

  const office = await readOffice(db, userId, "panoramica");
  const now = new Date().toISOString();
  const candidates: TeamHandoff[] = [];
  for (const input of inputs) {
    const from = assistantSchema.parse(input.from);
    const to = assistantSchema.parse(input.to);
    if (from === to) continue;
    const reason =
      (input.reason ?? "").trim().slice(0, 2000) || "Supporto richiesto da una collega.";
    const message = (input.message ?? "").trim().slice(0, 4000);
    const draft = buildHandoffDraft({ from, to, reason, message, office });
    candidates.push({
      id: randomUUID(),
      from,
      to,
      title: draft.title,
      context: draft.context,
      ...(draft.relatedClient ? { relatedClient: draft.relatedClient } : {}),
      ...(draft.relatedJob ? { relatedJob: draft.relatedJob } : {}),
      status: "Da prendere in carico",
      createdAt: now,
    });
  }

  const key = (handoff: TeamHandoff) =>
    `${handoff.from}->${handoff.to}|${handoff.title.trim().toLowerCase()}`;
  const activeKeys = new Set(
    existing.filter((handoff) => handoff.status !== "Completato").map(key),
  );
  const fresh = candidates.filter((candidate) => {
    const candidateKey = key(candidate);
    if (activeKeys.has(candidateKey)) return false;
    activeKeys.add(candidateKey);
    return true;
  });
  const capacity = Math.max(0, MAX_HANDOFFS - existing.length);
  const created = fresh.slice(0, capacity);
  if (!created.length) return { handoffs: existing, created: [] };

  const handoffs = [...created, ...existing].slice(0, MAX_HANDOFFS);
  await saveHandoffs(db, userId, handoffs);
  return { handoffs, created };
}

/** Merges backup handoffs without overwriting existing records (existing ids win). */
export async function importHandoffsForUser(
  db: SupabaseClient<Database>,
  userId: string,
  incoming: TeamHandoff[],
): Promise<{ handoffs: TeamHandoff[]; imported: number }> {
  const validated = handoffListSchema.parse(incoming);
  const existing = await loadHandoffs(db, userId);
  const ids = new Set(existing.map((item) => item.id));
  const fresh = validated.filter((item) => !ids.has(item.id));
  if (!fresh.length) return { handoffs: existing, imported: 0 };
  const handoffs = [...fresh, ...existing].slice(0, MAX_HANDOFFS);
  await saveHandoffs(db, userId, handoffs);
  return { handoffs, imported: Math.max(0, handoffs.length - existing.length) };
}
