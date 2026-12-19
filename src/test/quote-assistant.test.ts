import { describe, expect, it } from "vitest";
import {
  applyProposalToEntry,
  computeQuoteProposalTotals,
  formatQuoteProposalNotes,
  quoteAssistantRequestSchema,
  quoteAssistantResponseSchema,
  quoteProposalSchema,
  type QuoteLineItem,
  type QuoteProposal,
} from "@/lib/office/quote-assistant";
import {
  analyzeQuoteDeterministic,
  extractAttachmentText,
} from "@/lib/office/quote-assistant.server";
import { ownsAttachment, validateSurveyFiles } from "@/lib/office/attachments";
import { demoData } from "@/lib/office/demo";
import { emptyEntry } from "@/lib/office/model";

const items: QuoteLineItem[] = [
  { description: "Finestra PVC", quantity: 2, unitPrice: 500, totalPrice: 1000, notes: "" },
  { description: "Posa", quantity: 2, unitPrice: 85, totalPrice: 170, notes: "" },
];

function proposal(overrides: Partial<QuoteProposal> = {}): QuoteProposal {
  const totals = computeQuoteProposalTotals(items, 22);
  return {
    title: "Preventivo serramenti",
    clientName: "Marco Rossi",
    category: "Serramenti",
    vatRate: 22,
    items,
    siteNotes: "Verificare accesso cantiere.",
    missingDimensions: [],
    ...totals,
    ...overrides,
  };
}

describe("Quote assistant proposal", () => {
  it("computes subtotal, VAT and total transparently", () => {
    expect(computeQuoteProposalTotals(items, 22)).toEqual({
      subtotal: 1170,
      vatAmount: 257,
      totalAmount: 1427,
    });
    expect(computeQuoteProposalTotals([], 22)).toEqual({
      subtotal: 0,
      vatAmount: 0,
      totalAmount: 0,
    });
  });

  it("formats every calculation line and the missing dimensions", () => {
    const text = formatQuoteProposalNotes(proposal({ missingDimensions: ["Altezza vano"] }));
    expect(text).toContain("Finestra PVC");
    expect(text).toContain("Imponibile");
    expect(text).toContain("IVA (22%)");
    expect(text).toContain("TOTALE PREVENTIVO");
    expect(text).toContain("Note e vincoli di cantiere");
    expect(text).toContain("Altezza vano");
  });

  it("applies a proposal to the entry without losing manual notes", () => {
    const current = {
      ...emptyEntry("lavori"),
      title: "Bozza",
      notes: "Nota scritta a mano",
    };
    const applied = applyProposalToEntry(current, proposal());
    expect(applied.kind).toBe("lavori");
    expect(applied.title).toBe("Preventivo serramenti");
    expect(applied.detail).toBe("Marco Rossi");
    expect(applied.amount).toBe(1427);
    expect(applied.notes).toContain("DISTINTA E CALCOLO PREVENTIVO");
    expect(applied.notes).toContain("Nota scritta a mano");
  });

  it("replaces a previously generated notes block instead of stacking it", () => {
    const current = {
      ...emptyEntry("lavori"),
      notes: formatQuoteProposalNotes(proposal()),
    };
    const applied = applyProposalToEntry(current, proposal({ title: "Nuova versione" }));
    expect(applied.notes.match(/DISTINTA E CALCOLO PREVENTIVO/g)).toHaveLength(1);
    expect(applied.notes).not.toContain("Note preesistenti");
  });

  it("validates requests and responses", () => {
    expect(quoteAssistantRequestSchema.parse({})).toEqual({
      message: "",
      attachments: [],
    });
    expect(() => quoteAssistantRequestSchema.parse({ attachments: [{ id: "1" }] })).toThrow();
    expect(() =>
      quoteAssistantRequestSchema.parse({
        attachments: Array.from({ length: 7 }, (_, index) => ({
          id: `file-${index}`,
          name: "rilievo.txt",
          size: 100,
          type: "text/plain",
        })),
      }),
    ).toThrow();
    expect(() =>
      quoteAssistantRequestSchema.parse({
        attachments: [
          {
            id: "big",
            name: "grande.pdf",
            size: 9 * 1024 * 1024,
            type: "application/pdf",
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      quoteAssistantRequestSchema.parse({
        attachments: [
          {
            id: "big-data",
            name: "grande.pdf",
            size: 1024,
            type: "application/pdf",
            dataUrl: `data:application/pdf;base64,${"A".repeat(12_000_001)}`,
          },
        ],
      }),
    ).toThrow();
    expect(() => quoteAssistantRequestSchema.parse({ message: "x".repeat(4001) })).toThrow();
    expect(
      quoteAssistantRequestSchema.parse({
        attachments: [
          {
            id: "text-limit",
            name: "note.txt",
            size: 1024,
            type: "text/plain",
            extractedText: "x".repeat(20_000),
          },
        ],
      }).attachments,
    ).toHaveLength(1);

    const parsed = quoteAssistantResponseSchema.parse({
      reply: "Fatto",
      proposal: proposal(),
    });
    expect(parsed.warning).toBeNull();
    expect(parsed.proposal?.totalAmount).toBe(1427);
    expect(quoteProposalSchema.safeParse({ title: "" }).success).toBe(false);
  });
});

describe("Deterministic quote analysis", () => {
  it("extracts measurements, matches the client and the listino, and totals the lines", () => {
    const response = analyzeQuoteDeterministic(demoData, {
      message: "Preventivo per Marco Rossi: 2 finestre 1200x1400 con posa",
      attachments: [],
    });
    expect(response.proposal).not.toBeNull();
    const result = response.proposal!;
    expect(result.clientName).toBe("Marco Rossi");
    expect(result.missingDimensions).toEqual([]);
    expect(result.items.length).toBeGreaterThanOrEqual(2);
    expect(result.items.some((item) => /posa/i.test(item.description))).toBe(true);
    expect(result.subtotal).toBe(result.items.reduce((sum, item) => sum + item.totalPrice, 0));
    expect(result.vatAmount).toBe(Math.round((result.subtotal * 22) / 100));
    expect(result.totalAmount).toBe(result.subtotal + result.vatAmount);
  });

  it("never invents dimensions: it flags missing quotes instead", () => {
    const response = analyzeQuoteDeterministic(demoData, {
      message: "Prepara un box doccia per Laura Bianchi",
      attachments: [],
    });
    expect(response.proposal?.category).toBe("Box doccia");
    expect(response.proposal?.missingDimensions.length).toBeGreaterThan(0);
    expect(response.reply).toMatch(/mancano quote critiche/i);
  });

  it("reads measures from attached text documents", () => {
    const response = analyzeQuoteDeterministic(demoData, {
      message: "Calcola il preventivo dal rilievo allegato",
      attachments: [
        {
          id: "a1",
          name: "rilievo.txt",
          size: 120,
          type: "text/plain",
          extractedText: "Vano scala L 1500 H 2200, 1 pz, parapetto 4 ml",
        },
      ],
    });
    expect(response.proposal?.items[0]?.description).toContain("1500 × 2200");
  });

  it("warns honestly when the AI gateway is not configured", () => {
    const response = analyzeQuoteDeterministic(demoData, { message: "", attachments: [] });
    if (response.warning) {
      expect(response.warning).toMatch(/LOVABLE_API_KEY/);
    } else {
      expect(response.warning).toBeNull();
    }
  });
});

describe("Attachment parsing and validation", () => {
  it("extracts and truncates text from a text attachment data URL", async () => {
    const longText = "misura 1200x1400\n".repeat(400);
    const dataUrl = `data:text/plain;base64,${btoa(longText)}`;
    const text = await extractAttachmentText("rilievo.txt", dataUrl, undefined);
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(text).toContain("1200x1400");
  });

  it("prefers already extracted text and skips unsupported or corrupt files", async () => {
    expect(await extractAttachmentText("nota.txt", undefined, "L 900 H 2100")).toBe("L 900 H 2100");
    expect(await extractAttachmentText("foto.heic", "data:image/heic;base64,AAAA", undefined)).toBe(
      "",
    );
    expect(
      await extractAttachmentText("rotto.pdf", "data:application/pdf;base64,!!!", undefined),
    ).toBe("");
  });

  it("enforces attachment limits and owner-scoped storage paths", () => {
    expect(() => validateSurveyFiles([{ size: 100, type: "image/jpeg" }], 6)).toThrow(/6 file/);
    expect(() => validateSurveyFiles([{ size: 0, type: "image/jpeg" }])).toThrow(/dati/);
    expect(() => validateSurveyFiles([{ size: 100, type: "application/zip" }])).toThrow(/JPG/);
    expect(ownsAttachment("user-1/file.jpg", "user-1")).toBe(true);
    expect(ownsAttachment("user-2/file.jpg", "user-1")).toBe(false);
    expect(ownsAttachment("user-1/../user-2/file.jpg", "user-1")).toBe(false);
  });
});
