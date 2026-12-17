import { beforeEach, describe, expect, it, vi } from "vitest";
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

  it("fills missing collections for older partial workspaces", () => {
    window.localStorage.setItem("ufficio_v2_ext:partial", JSON.stringify({ suppliers: [] }));
    const loaded = loadWorkspaceExtensions("partial", false);
    expect(loaded.suppliers).toEqual([]);
    expect(loaded.documents).toEqual([]);
    expect(loaded.handoffs).toEqual([]);
  });

  it("keeps an invalid legacy email key untouched and does not migrate it", () => {
    window.localStorage.setItem(LEGACY_KEY, "{broken");
    const loaded = loadUserWorkspaceExtensions("uuid-3", "mario@example.com");
    expect(loaded.suppliers).toHaveLength(0);
    expect(window.localStorage.getItem(LEGACY_KEY)).toBe("{broken");
    expect(window.localStorage.getItem("ufficio_v2_ext:uuid-3")).toBeNull();
  });

  it("does not overwrite a corrupted user workspace with a legacy email copy", () => {
    window.localStorage.setItem("ufficio_v2_ext:uuid-corrupt", "{broken");
    const legacy = emptyWorkspaceExtensions();
    legacy.suppliers.push({
      id: "sup-legacy",
      name: "Legacy",
      category: "Serramenti",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 7,
      notes: "",
    });
    expect(saveWorkspaceExtensions("mario@example.com", legacy)).toBe(true);

    const loaded = loadUserWorkspaceExtensions("uuid-corrupt", "mario@example.com");
    expect(loaded.suppliers).toHaveLength(0);
    expect(window.localStorage.getItem("ufficio_v2_ext:uuid-corrupt")).toBe("{broken");
    expect(window.localStorage.getItem(LEGACY_KEY)).not.toBeNull();
  });

  it("keeps the legacy copy when saving the migrated workspace fails", () => {
    const legacy = emptyWorkspaceExtensions();
    legacy.documents.push({
      id: "doc-keep",
      title: "Preventivo",
      category: "Preventivo PDF",
      relatedTo: "",
      createdAt: "2026-12-15",
      notes: "",
      url: "",
    });
    expect(saveWorkspaceExtensions("mario@example.com", legacy)).toBe(true);

    const originalSetItem = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === "ufficio_v2_ext:uuid-fail") throw new Error("QuotaExceededError");
      originalSetItem.call(this, key, value);
    });
    try {
      const loaded = loadUserWorkspaceExtensions("uuid-fail", "mario@example.com");
      expect(loaded.documents).toHaveLength(1);
      expect(window.localStorage.getItem(LEGACY_KEY)).not.toBeNull();
      expect(window.localStorage.getItem("ufficio_v2_ext:uuid-fail")).toBeNull();
    } finally {
      spy.mockRestore();
    }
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
