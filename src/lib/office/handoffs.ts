import { z } from "zod";
import { handoffSchema } from "./workspace-store";

/** Reserved per-user record in `assistant_skills` used to persist team handoffs. */
export const HANDOFFS_SKILL_ID = "__office_handoffs__";
export const MAX_HANDOFFS = 40;

const handoffListSchema = z.array(handoffSchema).max(MAX_HANDOFFS);
export const storedHandoffsSchema = z.object({
  version: z.literal(1),
  handoffs: handoffListSchema,
});

export type StoredHandoff = z.infer<typeof handoffSchema>;

/** Parses the persisted handoff envelope; invalid/legacy JSON safely degrades to an empty list. */
export function parseStoredHandoffs(raw: string | null | undefined): StoredHandoff[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const legacy = handoffListSchema.safeParse(parsed);
      return legacy.success ? legacy.data : [];
    }
    const envelope = storedHandoffsSchema.safeParse(parsed);
    return envelope.success ? envelope.data.handoffs : [];
  } catch {
    return [];
  }
}

/** Serializes handoffs after schema validation. */
export function serializeHandoffs(handoffs: StoredHandoff[]): string {
  return JSON.stringify({
    version: 1,
    handoffs: handoffListSchema.parse(handoffs),
  });
}
