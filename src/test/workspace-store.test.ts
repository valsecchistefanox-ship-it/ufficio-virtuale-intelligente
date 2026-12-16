import { beforeEach, describe, expect, it } from "vitest";
import {
  demoWorkspaceExtensions,
  emptyWorkspaceExtensions,
  isSafeHttpUrl,
  loadUserWorkspaceExtensions,
  loadWorkspaceExtensions,
  saveWorkspaceExtensions,
} from "@/lib/office/workspace-store";

const LEGACY_KEY = "ufficio_v2_ext:mario@example.com";

beforeEach(() => {
  window.localStorage.clear();
});

describe("Workspace local persistence", () => {
  it("keeps every user scope isolated", () => {
    const workspace = emptyWorkspaceExtensions();
    workspace.suppliers.push({
      id: "sup-a",
      name: "Fornitore A",
      category: "Serramenti",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 7,
      notes: "",
    });

    expect(saveWorkspaceExtensions("user-a", workspace)).toBe(true);
    expect(loadWorkspaceExtensions("user-a", false).suppliers).toHaveLength(1);
    expect(loadWorkspaceExtensions("user-b", false).suppliers).toHaveLength(0);
  });

  it("falls back to an empty workspace when stored data is invalid", () => {
    window.localStorage.setItem("ufficio_v2_ext:user-c", "{not json");
    expect(loadWorkspaceExtensions("user-c", false).suppliers).toHaveLength(0);
  });

  it("migrates a legacy email scope to the user id and removes the old copy", () => {
    const legacy = emptyWorkspaceExtensions();
    legacy.documents.push({
      id: "doc-a",
      title: "Preventivo",
      category: "Preventivo PDF",
      relatedTo: "Marco Rossi",
      createdAt: "2026-12-15",
      notes: "",
      url: "",
    });
    expect(saveWorkspaceExtensions("mario@example.com", legacy)).toBe(true);

    const loaded = loadUserWorkspaceExtensions("uuid-1", "mario@example.com");
    expect(loaded.documents).toHaveLength(1);
    expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(loadUserWorkspaceExtensions("uuid-1").documents).toHaveLength(1);
  });

  it("never attributes the shared personal scope to a user", () => {
    const legacy = demoWorkspaceExtensions();
    expect(saveWorkspaceExtensions("personal", legacy)).toBe(true);

    const loaded = loadUserWorkspaceExtensions("uuid-2", "other@example.com");
    expect(loaded.suppliers).toHaveLength(0);
    expect(window.localStorage.getItem("ufficio_v2_ext:personal")).not.toBeNull();
  });

  it("strips unsafe document URLs from stored workspaces", () => {
    const workspace = emptyWorkspaceExtensions();
    workspace.documents.push(
      {
        id: "doc-safe",
        title: "Preventivo",
        category: "Preventivo PDF",
        relatedTo: "",
        createdAt: "2026-12-15",
        notes: "",
        url: "https://example.com/preventivo.pdf",
      },
      {
        id: "doc-unsafe",
        title: "Link sospetto",
        category: "Altro",
        relatedTo: "",
        createdAt: "2026-12-15",
        notes: "",
        url: "javascript:alert(1)",
      },
    );
    expect(saveWorkspaceExtensions("user-url", workspace)).toBe(true);

    const loaded = loadWorkspaceExtensions("user-url", false);
    expect(loaded.documents.map((doc) => doc.url)).toEqual([
      "https://example.com/preventivo.pdf",
      "",
    ]);
    expect(isSafeHttpUrl("http://example.com")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,test")).toBe(false);
  });
});
