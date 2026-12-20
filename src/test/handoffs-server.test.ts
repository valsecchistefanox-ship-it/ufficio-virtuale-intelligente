import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import {
  createHandoffForUser,
  createHandoffsForUser,
  importHandoffsForUser,
  loadHandoffs,
  saveHandoffs,
  updateHandoffStatusForUser,
} from "@/lib/office/handoffs.server";
import { HANDOFFS_SKILL_ID, MAX_HANDOFFS } from "@/lib/office/handoffs";
import type { TeamHandoff } from "@/lib/office/collaboration";

const USER_ID = "user-1";

type SkillRow = { user_id: string; assistant_id: string; content: string };

function handoff(id: string, overrides: Partial<TeamHandoff> = {}): TeamHandoff {
  return {
    id,
    from: "giulia",
    to: "marta",
    title: `Incarico ${id}`,
    context: "Contesto del passaggio di consegne",
    status: "Da prendere in carico",
    createdAt: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

class FakeDb {
  readonly skills = new Map<string, string>();
  readonly upserts: SkillRow[] = [];
  selectError: unknown = null;
  upsertError: unknown = null;

  seed(content: string, assistantId = HANDOFFS_SKILL_ID) {
    this.skills.set(assistantId, content);
  }

  from(table: string) {
    if (table === "assistant_skills") {
      return {
        select: (_columns: string) => ({
          eq: (_column: string, _userId: string) => ({
            eq: (_second: string, assistantId: string) => ({
              maybeSingle: async () => {
                if (this.selectError) return { data: null, error: this.selectError };
                const content = this.skills.get(assistantId);
                return { data: content === undefined ? null : { content }, error: null };
              },
            }),
          }),
        }),
        upsert: async (row: SkillRow) => {
          this.upserts.push(row);
          if (this.upsertError) return { error: this.upsertError };
          this.skills.set(row.assistant_id, row.content);
          return { error: null };
        },
      };
    }
    // readOffice: empty office, no settings.
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      range: () => query,
      or: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null, count: 0 }).then(resolve),
    };
    return query;
  }

  rpc() {
    return Promise.resolve({
      data: { clients: 0, jobs: 0, quotes: 0, receivables: 0, overdue: 0, today: 0 },
      error: null,
    });
  }
}

function client(fake: FakeDb): SupabaseClient<Database> {
  return fake as unknown as SupabaseClient<Database>;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Handoff cloud persistence", () => {
  it("loads the reserved record, tolerating corrupt or missing storage", async () => {
    const fake = new FakeDb();
    expect(await loadHandoffs(client(fake), USER_ID)).toEqual([]);

    fake.seed(JSON.stringify([handoff("h-1")]));
    expect(await loadHandoffs(client(fake), USER_ID)).toHaveLength(1);

    fake.seed("{corrotto");
    expect(await loadHandoffs(client(fake), USER_ID)).toEqual([]);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fake.selectError = {
      code: "42P01",
      message: 'relation "public.assistant_skills" does not exist',
    };
    expect(await loadHandoffs(client(fake), USER_ID)).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it("does not hide permission errors", async () => {
    const fake = new FakeDb();
    fake.selectError = { code: "42501", message: "permission denied" };
    await expect(loadHandoffs(client(fake), USER_ID)).rejects.toMatchObject({ code: "42501" });
  });

  it("validates and saves the envelope in the reserved record", async () => {
    const fake = new FakeDb();
    const saved = await saveHandoffs(client(fake), USER_ID, [handoff("h-1")]);
    expect(saved).toHaveLength(1);
    expect(fake.upserts[0]).toMatchObject({ user_id: USER_ID, assistant_id: HANDOFFS_SKILL_ID });
    const envelope = JSON.parse(fake.upserts[0]!.content) as {
      version: number;
      handoffs: unknown[];
    };
    expect(envelope.version).toBe(1);
    expect(envelope.handoffs).toHaveLength(1);

    await expect(
      saveHandoffs(client(fake), USER_ID, [{ ...handoff("h-2"), title: "" }]),
    ).rejects.toThrow();
  });

  it("reports unavailable handoff storage instead of a generic failure", async () => {
    const fake = new FakeDb();
    fake.upsertError = {
      code: "42P01",
      message: 'relation "public.assistant_skills" does not exist',
    };
    await expect(saveHandoffs(client(fake), USER_ID, [handoff("h-1")])).rejects.toThrow(
      "Lo spazio persistente dei passaggi di consegne non è disponibile",
    );
  });

  it("creates manual handoffs, rejecting self-handoff and missing fields", async () => {
    const fake = new FakeDb();
    const { handoff: created, handoffs } = await createHandoffForUser(client(fake), USER_ID, {
      from: "giulia",
      to: "marta",
      title: "Rilievo box doccia",
      context: "Cliente Laura Bianchi",
      relatedClient: "Laura Bianchi",
    });
    expect(created.title).toBe("Rilievo box doccia");
    expect(handoffs).toHaveLength(1);

    await expect(
      createHandoffForUser(client(fake), USER_ID, {
        from: "marta",
        to: "marta",
        title: "x",
        context: "y",
      }),
    ).rejects.toThrow("collega diversa");
    await expect(
      createHandoffForUser(client(fake), USER_ID, { from: "giulia", to: "marta", context: "y" }),
    ).rejects.toThrow("titolo");
    await expect(
      createHandoffForUser(client(fake), USER_ID, { from: "giulia", to: "marta", title: "x" }),
    ).rejects.toThrow("contesto");
  });

  it("advances the status and preserves the other handoffs", async () => {
    const fake = new FakeDb();
    await saveHandoffs(client(fake), USER_ID, [handoff("h-1"), handoff("h-2")]);

    const next = await updateHandoffStatusForUser(client(fake), USER_ID, "h-1");
    expect(next.handoff.status).toBe("In lavorazione");
    expect(next.handoffs).toHaveLength(2);

    const explicit = await updateHandoffStatusForUser(client(fake), USER_ID, "h-2", "Completato");
    expect(explicit.handoff.status).toBe("Completato");

    await expect(updateHandoffStatusForUser(client(fake), USER_ID, "missing")).rejects.toThrow(
      "non trovato",
    );
  });

  it("imports backup handoffs without duplicates and caps the list", async () => {
    const fake = new FakeDb();
    await saveHandoffs(client(fake), USER_ID, [handoff("h-1")]);

    const first = await importHandoffsForUser(client(fake), USER_ID, [
      handoff("h-1"),
      handoff("h-2"),
    ]);
    expect(first.imported).toBe(1);
    expect(first.handoffs.map((item) => item.id)).toEqual(["h-2", "h-1"]);

    const again = await importHandoffsForUser(client(fake), USER_ID, [handoff("h-2")]);
    expect(again.imported).toBe(0);

    const many = Array.from({ length: MAX_HANDOFFS }, (_, index) => handoff(`bulk-${index}`));
    const capped = await importHandoffsForUser(client(fake), USER_ID, many);
    expect(capped.handoffs).toHaveLength(MAX_HANDOFFS);
  });

  it("routes automatic handoffs without duplicating active incarichi", async () => {
    const fake = new FakeDb();
    const first = await createHandoffsForUser(client(fake), USER_ID, [
      {
        from: "giulia",
        to: "marta",
        reason: "Verifica misure",
        message: "Box doccia cliente Rossi",
      },
    ]);
    expect(first.created).toHaveLength(1);

    const duplicate = await createHandoffsForUser(client(fake), USER_ID, [
      {
        from: "giulia",
        to: "marta",
        reason: "Verifica misure",
        message: "Box doccia cliente Rossi",
      },
    ]);
    expect(duplicate.created).toHaveLength(0);
    expect(duplicate.handoffs).toHaveLength(1);
  });
});
