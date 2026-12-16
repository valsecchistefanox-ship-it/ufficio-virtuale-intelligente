import { describe, expect, it } from "vitest";
import {
  entryNaturalKey,
  mergeWorkspaceExtensions,
  parseOfficeBackup,
  planOfficeImport,
} from "@/lib/office/backup";
import { buildHandoffDraft } from "@/lib/office/collaboration";
import { demoData } from "@/lib/office/demo";
import { emptyEntry, matchesEntryQuery, type Entry } from "@/lib/office/model";
import {
  buildOfficeBackupPayload,
  entryBelongsToClient,
  findClientForEntry,
  getClientHistory,
} from "@/lib/office/workflows";
import { emptyWorkspaceExtensions, type WorkspaceExtensions } from "@/lib/office/workspace-store";

const maria = demoData.items.clienti.find((c) => c.title === "Marco Rossi")!;
const job = demoData.items.lavori.find((j) => j.detail === "Marco Rossi")!;

describe("Client ↔ quote linking", () => {
  it("links entries ignoring case, accents and extra spaces", () => {
    const client: Entry = { ...maria, title: "Caffè Rossi" };
    const linked: Entry = { ...job, detail: "  CAFFE   ROSSI " };
    expect(entryBelongsToClient(client, linked)).toBe(true);
    expect(findClientForEntry(demoData, job)?.title).toBe("Marco Rossi");
  });

  it("builds the client history through the normalized link", () => {
    const history = getClientHistory(demoData, maria);
    expect(history.jobs).toHaveLength(1);
    expect(history.invoices).toHaveLength(1);
    expect(history.totalQuoted).toBe(8450);
  });

  it("does not link a different client", () => {
    const other = demoData.items.clienti.find((c) => c.title === "Laura Bianchi")!;
    expect(entryBelongsToClient(other, job)).toBe(false);
  });
});

describe("Multi-column search", () => {
  it("matches fields other than the title", () => {
    const client: Entry = {
      ...maria,
      email: "mario.rossi@example.com",
      notes: "Ristrutturazione villa",
    };
    expect(matchesEntryQuery(client, "mario.rossi@example.com")).toBe(true);
    expect(matchesEntryQuery(client, "ristrutturazione")).toBe(true);
    expect(matchesEntryQuery(client, "inesistente")).toBe(false);
  });
});

describe("AI handoff draft", () => {
  it("carries the original request, the client and the job", () => {
    const draft = buildHandoffDraft({
      from: "giulia",
      to: "marta",
      reason: "Serve un rilievo tecnico",
      message: "Prepara il rilievo per Marco Rossi su Serramenti villa Rossi",
      office: demoData,
    });
    expect(draft.relatedClient).toBe("Marco Rossi");
    expect(draft.relatedJob).toBe("Serramenti villa Rossi");
    expect(draft.context).toContain("Richiesta originale");
    expect(draft.context).toContain("Riepilogo ufficio");
    expect(draft.title).toContain("Marta");
  });
});

describe("Backup export and restore", () => {
  it("round-trips the exported office without importing duplicates", () => {
    const text = buildOfficeBackupPayload(demoData, emptyWorkspaceExtensions());
    const parsed = parseOfficeBackup(text);
    const total = Object.values(parsed.items).reduce((sum, list) => sum + list.length, 0);
    const plan = planOfficeImport(demoData, parsed);
    expect(plan.entries).toHaveLength(0);
    expect(plan.duplicates).toBe(total);
    expect(parsed.settings?.name).toBe(demoData.settings.name);
  });

  it("imports only missing records and never keeps the old id", () => {
    const text = buildOfficeBackupPayload(demoData, emptyWorkspaceExtensions());
    const raw = JSON.parse(text) as {
      items: Record<string, Entry[]>;
    };
    raw.items["clienti"] = [
      ...(raw.items["clienti"] ?? []),
      {
        ...emptyEntry("clienti"),
        id: crypto.randomUUID(),
        title: "Nuovo Cliente",
        detail: "Via Roma 1",
      },
    ];
    const parsed = parseOfficeBackup(JSON.stringify(raw));
    const plan = planOfficeImport(demoData, parsed);
    expect(plan.byKind.clienti).toBe(1);
    expect(plan.entries).toHaveLength(1);
    expect(plan.entries[0]?.id).toBeUndefined();
    expect(entryNaturalKey(plan.entries[0]!)).toContain("nuovo cliente");
  });

  it("imports distinct entries that differ only in secondary fields", () => {
    const emptyOffice = {
      ...demoData,
      items: {
        clienti: [],
        lavori: [],
        listino: [],
        agenda: [],
        fatture: [],
        email: [],
      },
    };
    const first = {
      ...emptyEntry("agenda"),
      id: "a1",
      title: "Sopralluogo villa",
      detail: "Marco Rossi",
      date: "2026-12-15",
      time: "09:00",
      notes: "Portare campioni",
    };
    const second = {
      ...first,
      id: "a2",
      time: "11:00",
      notes: "Portare campioni e metro laser",
    };
    expect(entryNaturalKey(first)).not.toBe(entryNaturalKey(second));

    const parsed = parseOfficeBackup(
      JSON.stringify({
        items: { agenda: [first, second] },
      }),
    );
    const plan = planOfficeImport(emptyOffice, parsed);
    expect(plan.entries).toHaveLength(2);
    expect(plan.duplicates).toBe(0);
    expect(plan.entries.every((entry) => entry.id === undefined)).toBe(true);
    expect(plan.entries.map((entry) => entry.time)).toEqual(["09:00", "11:00"]);
  });

  it("does not collide when values contain the old key separator", () => {
    const first = { ...emptyEntry("clienti"), title: "A|B", detail: "C" };
    const second = { ...emptyEntry("clienti"), title: "A", detail: "B|C" };
    expect(entryNaturalKey(first)).not.toBe(entryNaturalKey(second));
  });

  it("rejects invalid or unrelated JSON", () => {
    expect(() => parseOfficeBackup("{not json")).toThrow("JSON valido");
    expect(() => parseOfficeBackup(JSON.stringify({ hello: "world" }))).toThrow(
      "Backup non riconosciuto",
    );
  });

  it("merges restored extensions without deleting current data", () => {
    const current: WorkspaceExtensions = emptyWorkspaceExtensions();
    current.suppliers.push({
      id: "s-current",
      name: "Fornitore attuale",
      category: "Serramenti",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 5,
      notes: "",
    });
    const incoming = emptyWorkspaceExtensions();
    incoming.suppliers.push({
      id: "s-restored",
      name: "Fornitore ripristinato",
      category: "Vetri",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 9,
      notes: "",
    });
    const merged = mergeWorkspaceExtensions(current, incoming);
    expect(merged.suppliers.map((s) => s.id).sort()).toEqual(["s-current", "s-restored"]);
  });

  it("does not overwrite an existing local record when the backup reuses its id", () => {
    const current: WorkspaceExtensions = emptyWorkspaceExtensions();
    current.suppliers.push({
      id: "s-shared",
      name: "Fornitore aggiornato",
      category: "Serramenti",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 5,
      notes: "",
    });
    const incoming = emptyWorkspaceExtensions();
    incoming.suppliers.push({
      id: "s-shared",
      name: "Fornitore vecchio del backup",
      category: "Serramenti",
      contact: "",
      phone: "",
      email: "",
      leadTimeDays: 9,
      notes: "",
    });

    const merged = mergeWorkspaceExtensions(current, incoming);
    expect(merged.suppliers).toHaveLength(1);
    expect(merged.suppliers[0]?.name).toBe("Fornitore aggiornato");
  });

  it("normalizes backup entries and rejects states invalid for their section", () => {
    const parsed = parseOfficeBackup(
      JSON.stringify({
        items: {
          clienti: [{ ...emptyEntry("clienti"), kind: "lavori", title: "Cliente X", status: "" }],
        },
      }),
    );
    expect(parsed.items.clienti[0]?.kind).toBe("clienti");
    expect(parsed.items.clienti[0]?.status).toBe("Attivo");

    expect(() =>
      parseOfficeBackup(
        JSON.stringify({
          items: {
            clienti: [{ ...emptyEntry("clienti"), title: "Cliente Y", status: "Pagata" }],
          },
        }),
      ),
    ).toThrow("Backup non riconosciuto");
  });
});
