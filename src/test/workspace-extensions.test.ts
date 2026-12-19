import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import {
  EXTENSIONS_SKILL_ID,
  cloudWorkspaceExtensionsSchema,
  fromCloudWorkspaceExtensions,
  parseStoredWorkspace,
  serializeStoredWorkspace,
  toCloudWorkspaceExtensions,
  type CloudWorkspaceExtensions,
} from "@/lib/office/extensions";
import {
  loadWorkspaceExtensionsForUser,
  saveWorkspaceExtensionsForUser,
} from "@/lib/office/extensions.server";
import { emptyWorkspaceExtensions, type WorkspaceExtensions } from "@/lib/office/workspace-store";

const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";

type SkillRow = { user_id: string; assistant_id: string; content: string };

class FakeSkillDb {
  readonly rows = new Map<string, string>();
  readonly upsertCalls: SkillRow[] = [];
  selectError: unknown = null;
  upsertError: unknown = null;

  private key(userId: string, assistantId: string) {
    return `${userId}:${assistantId}`;
  }

  seed(userId: string, assistantId: string, content: string) {
    this.rows.set(this.key(userId, assistantId), content);
  }

  from(table: string) {
    if (table !== "assistant_skills") throw new Error(`Unexpected table ${table}`);
    return {
      select: (_columns: string) => ({
        eq: (_column: string, userId: string) => ({
          eq: (_second: string, assistantId: string) => ({
            maybeSingle: async () => {
              if (this.selectError) return { data: null, error: this.selectError };
              const content = this.rows.get(this.key(userId, assistantId));
              return { data: content === undefined ? null : { content }, error: null };
            },
          }),
        }),
      }),
      upsert: async (row: SkillRow) => {
        this.upsertCalls.push(row);
        if (this.upsertError) return { error: this.upsertError };
        this.rows.set(this.key(row.user_id, row.assistant_id), row.content);
        return { error: null };
      },
    };
  }
}

function fakeDb(): { client: SupabaseClient<Database>; fake: FakeSkillDb } {
  const fake = new FakeSkillDb();
  return { fake, client: fake as unknown as SupabaseClient<Database> };
}

function workspaceWithExtras(): WorkspaceExtensions {
  const workspace = emptyWorkspaceExtensions();
  workspace.suppliers.push({
    id: "sup-1",
    name: "Fornitore Cloud",
    category: "Serramenti",
    contact: "",
    phone: "0341 000000",
    email: "",
    leadTimeDays: 12,
    notes: "",
  });
  workspace.surveys.push({
    id: "srv-1",
    jobTitle: "Box doccia",
    clientName: "Laura Bianchi",
    date: "2026-12-19",
    dimensions: "1200 × 2000 mm",
    status: "Da eseguire",
    photoRefs: "",
    attachments: [
      {
        name: "foto.jpg",
        path: `${USER_ID}/foto.jpg`,
        type: "image/jpeg",
        size: 1024,
      },
    ],
    notes: "",
  });
  workspace.handoffs.push({
    id: "hof-1",
    from: "giulia",
    to: "marta",
    title: "Rilievo box doccia",
    context: "Cliente Laura Bianchi",
    status: "Da prendere in carico",
    createdAt: "2026-12-19T09:00:00.000Z",
  });
  return workspace;
}

describe("Workspace cloud snapshot model", () => {
  it("excludes team handoffs from the cloud snapshot and rebuilds the UI workspace", () => {
    const original = workspaceWithExtras();
    const cloud = toCloudWorkspaceExtensions(original);

    expect(cloud).not.toHaveProperty("handoffs");
    expect(cloud.suppliers).toHaveLength(1);
    expect(cloud.surveys[0]?.attachments?.[0]?.name).toBe("foto.jpg");
    expect(cloudWorkspaceExtensionsSchema.safeParse({ ...cloud, handoffs: [] }).success).toBe(true);

    const hydrated = fromCloudWorkspaceExtensions(cloud);
    expect(hydrated.handoffs).toEqual([]);
    expect(hydrated.suppliers).toEqual(original.suppliers);
    expect(hydrated.surveys).toEqual(original.surveys);
    expect(hydrated.automations).toEqual(original.automations);
  });

  it("round-trips the versioned envelope and rejects corrupt content", () => {
    const cloud = toCloudWorkspaceExtensions(workspaceWithExtras());
    const content = serializeStoredWorkspace(4, cloud, "2026-12-19T10:00:00.000Z");
    const parsed = parseStoredWorkspace(content);

    expect(parsed).toEqual({
      version: 1,
      revision: 4,
      updatedAt: "2026-12-19T10:00:00.000Z",
      extensions: cloud,
    });
    expect(parseStoredWorkspace(null)).toBeNull();
    expect(parseStoredWorkspace("")).toBeNull();
    expect(parseStoredWorkspace("{not json")).toBeNull();
    expect(
      parseStoredWorkspace(
        JSON.stringify({
          version: 2,
          revision: 1,
          updatedAt: "2026-12-19T10:00:00.000Z",
          extensions: cloud,
        }),
      ),
    ).toBeNull();
    expect(
      parseStoredWorkspace(
        JSON.stringify({
          version: 1,
          revision: 0,
          updatedAt: "2026-12-19T10:00:00.000Z",
          extensions: cloud,
        }),
      ),
    ).toBeNull();
    expect(() => serializeStoredWorkspace(0, cloud)).toThrow();
  });
});

describe("Workspace cloud persistence", () => {
  it("loads a stored snapshot for its user only and reports corrupt records", async () => {
    const { client, fake } = fakeDb();
    const cloud = toCloudWorkspaceExtensions(workspaceWithExtras());
    fake.seed(
      USER_ID,
      EXTENSIONS_SKILL_ID,
      serializeStoredWorkspace(3, cloud, "2026-12-19T10:00:00.000Z"),
    );

    const snapshot = await loadWorkspaceExtensionsForUser(client, USER_ID);
    expect(snapshot.extensions).toEqual(cloud);
    expect(snapshot.revision).toBe(3);
    expect(snapshot.updatedAt).toBe("2026-12-19T10:00:00.000Z");

    const other = await loadWorkspaceExtensionsForUser(client, OTHER_USER_ID);
    expect(other).toEqual({ extensions: null, revision: 0, updatedAt: null });

    fake.seed(OTHER_USER_ID, EXTENSIONS_SKILL_ID, "{broken");
    await expect(loadWorkspaceExtensionsForUser(client, OTHER_USER_ID)).rejects.toThrow(
      "non è leggibile",
    );
  });

  it("degrades to an empty snapshot when cloud storage is unavailable", async () => {
    const { client, fake } = fakeDb();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fake.selectError = {
      code: "42P01",
      message: 'relation "public.assistant_skills" does not exist',
    };
    try {
      await expect(loadWorkspaceExtensionsForUser(client, USER_ID)).resolves.toEqual({
        extensions: null,
        revision: 0,
        updatedAt: null,
      });
    } finally {
      warn.mockRestore();
    }

    const other = fakeDb();
    other.fake.selectError = { code: "42501", message: "permission denied" };
    await expect(loadWorkspaceExtensionsForUser(other.client, USER_ID)).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("saves with optimistic revisions and rejects stale writes", async () => {
    const { client, fake } = fakeDb();
    const cloud = toCloudWorkspaceExtensions(workspaceWithExtras());

    const first = await saveWorkspaceExtensionsForUser(client, USER_ID, {
      extensions: cloud,
      expectedRevision: 0,
    });
    expect(first).toMatchObject({ saved: true, conflict: false, revision: 1 });
    expect(fake.upsertCalls).toHaveLength(1);
    expect(fake.upsertCalls[0]?.user_id).toBe(USER_ID);
    expect(fake.upsertCalls[0]?.assistant_id).toBe(EXTENSIONS_SKILL_ID);
    expect(parseStoredWorkspace(fake.upsertCalls[0]?.content)?.revision).toBe(1);

    const updated: CloudWorkspaceExtensions = {
      ...cloud,
      suppliers: [
        ...cloud.suppliers,
        {
          id: "sup-2",
          name: "Secondo fornitore",
          category: "Vetri",
          contact: "",
          phone: "",
          email: "",
          leadTimeDays: 8,
          notes: "",
        },
      ],
    };
    const second = await saveWorkspaceExtensionsForUser(client, USER_ID, {
      extensions: updated,
      expectedRevision: 1,
    });
    expect(second).toMatchObject({ saved: true, conflict: false, revision: 2 });
    expect(
      (await loadWorkspaceExtensionsForUser(client, USER_ID)).extensions?.suppliers,
    ).toHaveLength(2);

    const stale = await saveWorkspaceExtensionsForUser(client, USER_ID, {
      extensions: cloud,
      expectedRevision: 1,
    });
    expect(stale).toMatchObject({ saved: false, conflict: true, revision: 2 });
    expect(stale.extensions?.suppliers).toHaveLength(2);
    expect(fake.upsertCalls).toHaveLength(2);
  });

  it("validates extensions before writing and reports unavailable storage", async () => {
    const { client, fake } = fakeDb();
    await expect(
      saveWorkspaceExtensionsForUser(client, USER_ID, {
        extensions: { suppliers: "non valido" } as unknown as CloudWorkspaceExtensions,
        expectedRevision: 0,
      }),
    ).rejects.toThrow();
    expect(fake.upsertCalls).toHaveLength(0);

    fake.upsertError = {
      code: "42P01",
      message: 'relation "public.assistant_skills" does not exist',
    };
    await expect(
      saveWorkspaceExtensionsForUser(client, USER_ID, {
        extensions: toCloudWorkspaceExtensions(emptyWorkspaceExtensions()),
        expectedRevision: 0,
      }),
    ).rejects.toThrow("Lo spazio persistente delle estensioni ufficio non è disponibile");
  });
});
