import { z } from "zod";
import { workspaceExtensionsSchema, type WorkspaceExtensions } from "./workspace-store";

/**
 * Reserved per-user record in `assistant_skills` used as a transitional cloud
 * snapshot for the workspace extensions while the normalized Lovable Cloud
 * tables described in `docs/lovable-cloud-persistence-spec.md` are not yet
 * applied. Handoffs stay in their own server-owned record (`__office_handoffs__`).
 */
export const EXTENSIONS_SKILL_ID = "__office_extensions__";

export const cloudWorkspaceExtensionsSchema = workspaceExtensionsSchema.omit({ handoffs: true });
export type CloudWorkspaceExtensions = z.infer<typeof cloudWorkspaceExtensionsSchema>;

export const storedWorkspaceSchema = z.object({
  version: z.literal(1),
  revision: z.number().int().positive(),
  updatedAt: z.string().min(1),
  extensions: cloudWorkspaceExtensionsSchema,
});
export type StoredWorkspace = z.infer<typeof storedWorkspaceSchema>;

export interface WorkspaceSnapshot {
  extensions: CloudWorkspaceExtensions | null;
  revision: number;
  updatedAt: string | null;
}

/** Separates the collections persisted in the cloud snapshot from team handoffs. */
export function toCloudWorkspaceExtensions(
  extensions: WorkspaceExtensions,
): CloudWorkspaceExtensions {
  const { handoffs: _handoffs, ...rest } = workspaceExtensionsSchema.parse(extensions);
  return cloudWorkspaceExtensionsSchema.parse(rest);
}

/** Rebuilds the UI workspace from a cloud snapshot; handoffs are loaded separately. */
export function fromCloudWorkspaceExtensions(
  extensions: CloudWorkspaceExtensions,
): WorkspaceExtensions {
  return workspaceExtensionsSchema.parse({
    ...cloudWorkspaceExtensionsSchema.parse(extensions),
    handoffs: [],
  });
}

/** Parses the persisted snapshot envelope; corrupted content returns null. */
export function parseStoredWorkspace(raw: string | null | undefined): StoredWorkspace | null {
  if (!raw) return null;
  try {
    const parsed = storedWorkspaceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Serializes a validated snapshot envelope before storing it. */
export function serializeStoredWorkspace(
  revision: number,
  extensions: CloudWorkspaceExtensions,
  updatedAt = new Date().toISOString(),
): string {
  return JSON.stringify(
    storedWorkspaceSchema.parse({
      version: 1,
      revision,
      updatedAt,
      extensions,
    }),
  );
}

export const emptyWorkspaceSnapshot = (): WorkspaceSnapshot => ({
  extensions: null,
  revision: 0,
  updatedAt: null,
});

export function snapshotFromStored(stored: StoredWorkspace): WorkspaceSnapshot {
  return {
    extensions: stored.extensions,
    revision: stored.revision,
    updatedAt: stored.updatedAt,
  };
}
