import { describe, expect, it } from "vitest";
import {
  assistants,
  emptyEntry,
  entrySchema,
  isKind,
  isOverdue,
  isSection,
  matchesEntryQuery,
  money,
  pageNumber,
  statusOptions,
  validateStatus,
} from "@/lib/office/model";

describe("Office model & validation", () => {
  it("recognizes valid sections and kinds", () => {
    expect(isSection("panoramica")).toBe(true);
    expect(isSection("impiegate")).toBe(true);
    expect(isSection("collegamenti")).toBe(true);
    expect(isSection("inesistente")).toBe(false);

    expect(isKind("clienti")).toBe(true);
    expect(isKind("fatture")).toBe(true);
    expect(isKind("panoramica")).toBe(false);
  });

  it("loads all 4 assistants with distinct non-empty skill.md content", () => {
    expect(assistants).toHaveLength(4);
    const ids = new Set(assistants.map((a) => a.id));
    expect(ids.size).toBe(4);
    for (const assistant of assistants) {
      expect(assistant.skill.trim().length).toBeGreaterThanOrEqual(30);
    }
  });

  it("validates status per kind and rejects invalid statuses", () => {
    const lavoro = emptyEntry("lavori");
    expect(validateStatus({ ...lavoro, title: "Finestre", status: "" })).toBe(
      statusOptions.lavori[0],
    );
    expect(validateStatus({ ...lavoro, title: "Finestre", status: "Accettato" })).toBe("Accettato");
    expect(() => validateStatus({ ...lavoro, title: "Finestre", status: "Pagata" })).toThrow(
      /Stato non valido/,
    );
  });

  it("validates entrySchema and flags overdue unpaid invoices", () => {
    const valid = entrySchema.safeParse({
      ...emptyEntry("clienti"),
      title: "Marco Rossi",
      email: "marco@example.com",
    });
    expect(valid.success).toBe(true);

    const invalid = entrySchema.safeParse({
      ...emptyEntry("clienti"),
      title: "   ",
    });
    expect(invalid.success).toBe(false);

    expect(
      isOverdue(
        { ...emptyEntry("fatture"), date: "2026-12-01", status: "Da incassare" },
        "2026-12-15",
      ),
    ).toBe(true);
    expect(
      isOverdue({ ...emptyEntry("fatture"), date: "2026-12-01", status: "Pagata" }, "2026-12-15"),
    ).toBe(false);
  });

  it("matches time, location, category and formatted amounts in search", () => {
    const agenda = {
      ...emptyEntry("agenda"),
      title: "Sopralluogo",
      location: "Lecco",
      time: "15:30",
      category: "Posa",
    };
    expect(matchesEntryQuery(agenda, "lecco")).toBe(true);
    expect(matchesEntryQuery(agenda, "15:30")).toBe(true);
    expect(matchesEntryQuery(agenda, "posa")).toBe(true);

    const invoice = { ...emptyEntry("fatture"), title: "Saldo", amount: 6400 };
    expect(matchesEntryQuery(invoice, "6400")).toBe(true);
    expect(matchesEntryQuery(invoice, money(6400))).toBe(true);
  });

  it("clamps page numbers safely", () => {
    expect(pageNumber(undefined)).toBe(1);
    expect(pageNumber(-5)).toBe(1);
    expect(pageNumber(3.9)).toBe(3);
    expect(pageNumber(999999)).toBe(10000);
  });
});
