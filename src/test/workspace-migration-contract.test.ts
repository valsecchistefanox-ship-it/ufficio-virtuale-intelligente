import { describe, expect, it } from "vitest";
import {
  cloudWorkspaceExtensionsSchema,
  toCloudWorkspaceExtensions,
} from "@/lib/office/extensions";
import {
  demoWorkspaceExtensions,
  workspaceExtensionsSchema,
  type WorkspaceExtensions,
} from "@/lib/office/workspace-store";

/**
 * Contratto tra lo snapshot transitorio e le tabelle normalizzate descritte in
 * `docs/lovable-cloud-persistence-spec.md`. Se cambia, aggiornare contemporaneamente
 * la specifica e `docs/lovable-migration-checklist.md`.
 */
const SNAPSHOT_TARGETS = {
  suppliers: "office_suppliers",
  inventory: "office_inventory_items",
  surveys: "office_surveys",
  installations: "office_installations",
  documents: "office_documents",
  afterSales: "office_after_sales",
  automations: "office_automation_rules",
  activities: "office_activities",
} as const satisfies Partial<Record<keyof WorkspaceExtensions, string>>;

const HANDOFF_TARGET = "office_handoffs";
const LEGACY_IMPORT_TARGET = "office_legacy_imports";

describe("Workspace migration contract", () => {
  it("maps every snapshot collection to exactly one normalized table", () => {
    expect(Object.keys(cloudWorkspaceExtensionsSchema.shape).sort()).toEqual(
      Object.keys(SNAPSHOT_TARGETS).sort(),
    );
    expect(Object.keys(workspaceExtensionsSchema.shape)).toContain("handoffs");

    const targets = [...Object.values(SNAPSHOT_TARGETS), HANDOFF_TARGET, LEGACY_IMPORT_TARGET];
    expect(new Set(targets).size).toBe(targets.length);
  });

  it("keeps a stable local id for every row, usable as legacy_id", () => {
    const workspace = demoWorkspaceExtensions();
    const cloud = toCloudWorkspaceExtensions(workspace);
    const collections: Array<[string, Array<{ id: string }>]> = [
      ...Object.entries(cloud),
      ["handoffs", workspace.handoffs],
    ];

    for (const [collection, rows] of collections) {
      expect(rows.length, `${collection} should have demo rows`).toBeGreaterThan(0);
      const ids = rows.map((row) => row.id);
      for (const id of ids) expect(id.trim(), `${collection} row id`).not.toBe("");
      expect(new Set(ids).size, `${collection} ids must be unique`).toBe(ids.length);
    }
  });

  it("never includes team handoffs in the cloud extensions snapshot", () => {
    const cloud = toCloudWorkspaceExtensions(demoWorkspaceExtensions());
    expect(cloud).not.toHaveProperty("handoffs");
    expect(cloudWorkspaceExtensionsSchema.safeParse(cloud).success).toBe(true);
  });
});
