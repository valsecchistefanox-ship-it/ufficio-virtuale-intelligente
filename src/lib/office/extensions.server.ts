import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isMissingColumnError, isMissingRelationError } from "./db-errors";
import {
  EXTENSIONS_SKILL_ID,
  cloudWorkspaceExtensionsSchema,
  emptyWorkspaceSnapshot,
  parseStoredWorkspace,
  serializeStoredWorkspace,
  snapshotFromStored,
  type CloudWorkspaceExtensions,
  type WorkspaceSnapshot,
} from "./extensions";

export interface SaveWorkspaceResult extends WorkspaceSnapshot {
  saved: boolean;
  conflict: boolean;
}

function isMissingExtensionStorage(error: unknown): boolean {
  return isMissingRelationError(error, "assistant_skills") || isMissingColumnError(error);
}

/** Loads the user's cloud workspace snapshot from the reserved assistant_skills record. */
export async function loadWorkspaceExtensionsForUser(
  db: SupabaseClient<Database>,
  userId: string,
): Promise<WorkspaceSnapshot> {
  const { data, error } = await db
    .from("assistant_skills")
    .select("content")
    .eq("user_id", userId)
    .eq("assistant_id", EXTENSIONS_SKILL_ID)
    .maybeSingle();
  if (error) {
    if (isMissingExtensionStorage(error)) {
      console.warn("Office workspace cloud storage unavailable", error);
      return emptyWorkspaceSnapshot();
    }
    throw error;
  }
  if (!data?.content) return emptyWorkspaceSnapshot();
  const stored = parseStoredWorkspace(data.content);
  if (!stored) {
    throw new Error(
      "Lo spazio di lavoro salvato nel cloud non è leggibile. I dati locali restano disponibili.",
    );
  }
  return snapshotFromStored(stored);
}

/**
 * Saves the workspace snapshot with optimistic revision checking.
 * Stale clients receive the current snapshot instead of overwriting newer data.
 */
export async function saveWorkspaceExtensionsForUser(
  db: SupabaseClient<Database>,
  userId: string,
  input: { extensions: CloudWorkspaceExtensions; expectedRevision?: number | undefined },
): Promise<SaveWorkspaceResult> {
  const extensions = cloudWorkspaceExtensionsSchema.parse(input.extensions);
  const current = await loadWorkspaceExtensionsForUser(db, userId);
  if (
    current.extensions !== null &&
    input.expectedRevision !== undefined &&
    input.expectedRevision !== current.revision
  ) {
    return { ...current, saved: false, conflict: true };
  }
  if (
    current.extensions === null &&
    input.expectedRevision !== undefined &&
    input.expectedRevision !== 0
  ) {
    return { ...current, saved: false, conflict: true };
  }

  const revision = current.revision + 1;
  const updatedAt = new Date().toISOString();
  const content = serializeStoredWorkspace(revision, extensions, updatedAt);
  const { error } = await db.from("assistant_skills").upsert({
    user_id: userId,
    assistant_id: EXTENSIONS_SKILL_ID,
    content,
  });
  if (error) {
    if (isMissingExtensionStorage(error)) {
      throw new Error(
        "Lo spazio persistente delle estensioni ufficio non è disponibile. I dati restano salvati nel browser.",
      );
    }
    throw error;
  }
  return { extensions, revision, updatedAt, saved: true, conflict: false };
}
