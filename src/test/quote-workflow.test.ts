import { describe, expect, it } from "vitest";
import {
  computeQuoteProposalTotals,
  type QuoteLineItem,
  type QuoteProposal,
} from "@/lib/office/quote-assistant";
import { computeQuoteTeamWorkflow, formatFullWorkflowNotes } from "@/lib/office/quote-workflow";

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
    siteNotes: "",
    missingDimensions: [],
    ...totals,
    ...overrides,
  };
}

describe("Quote team workflow", () => {
  it("splits the total into an exact 30% deposit and 70% balance", () => {
    const p = proposal();
    const workflow = computeQuoteTeamWorkflow(p);

    expect(p.totalAmount).toBe(1427);
    expect(workflow.invoice.depositAmount).toBe(Math.round(1427 * 0.3));
    expect(workflow.invoice.depositAmount).toBe(428);
    expect(workflow.invoice.balanceAmount).toBe(1427 - 428);
    expect(workflow.invoice.balanceAmount).toBe(999);
    expect(workflow.invoice.depositAmount + workflow.invoice.balanceAmount).toBe(1427);
    expect(workflow.invoice.vatAmount).toBe(p.vatAmount);
    expect(workflow.invoice.summary).toContain("Acconto 30%");
    expect(workflow.invoice.summary).toContain("Saldo 70%");
    expect(workflow.invoice.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("generates one handoff for Elena, Marta and Sofia", () => {
    const workflow = computeQuoteTeamWorkflow(proposal());

    expect(workflow.handoffs).toHaveLength(3);
    expect(workflow.handoffs.map((handoff) => handoff.to)).toEqual([
      "elena",
      "marta",
      "sofia",
    ]);
    expect(workflow.handoffs.every((handoff) => handoff.from === "giulia")).toBe(true);
    expect(workflow.handoffs.every((handoff) => handoff.status === "Da prendere in carico")).toBe(
      true,
    );
    expect(workflow.handoffs.every((handoff) => handoff.relatedClient === "Marco Rossi")).toBe(
      true,
    );
    expect(workflow.handoffs.every((handoff) => handoff.relatedJob === "Preventivo serramenti")).toBe(
      true,
    );
    expect(new Set(workflow.handoffs.map((handoff) => handoff.id)).size).toBe(3);

    expect(workflow.handoffs[0]?.title).toContain("fattura acconto");
    expect(workflow.handoffs[1]?.title).toContain("Distinta materiali");
    expect(workflow.handoffs[1]?.id.startsWith("cad-handoff-")).toBe(true);
    expect(workflow.handoffs[2]?.title).toContain("Recall");
    expect(workflow.clientCare.recallDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("generates a quantified CAD drawing for every quote line", () => {
    const workflow = computeQuoteTeamWorkflow(proposal());

    expect(workflow.technical.drawings).toHaveLength(2);
    expect(workflow.technical.summary).toBe("2 schemi CAD quotati pronti");
    expect(workflow.technical.drawings[0]?.id).toBe("cad-1");
    expect(workflow.technical.drawings[0]?.svg).toContain("<svg");
    expect(workflow.technical.drawings[0]?.svg).toContain("L = 1200 mm");
    expect(workflow.technical.drawings[0]?.svg).toContain("H = 1400 mm");
    expect(workflow.handoffs[1]?.context).toContain("2 prospetti quotati");
  });

  it("uses a fallback client name and computes supplier estimates", () => {
    const workflow = computeQuoteTeamWorkflow(proposal({ clientName: "   " }));

    expect(workflow.handoffs[0]?.relatedClient).toBe("Cliente");
    expect(workflow.clientCare.emailSubject).toContain("Cliente");
    expect(workflow.clientCare.emailBody).toContain("Gentile Cliente");
    expect(workflow.procurement.itemsCount).toBe(2);
    expect(workflow.procurement.estimatedSupplierCost).toBe(Math.round(1170 * 0.45));
    expect(workflow.procurement.materialsList).toHaveLength(2);
    expect(workflow.procurement.materialsList[0]).toContain("Finestra PVC");
  });

  it("formats the unified notes with every employee section", () => {
    const p = proposal({ siteNotes: "Verificare accesso cantiere." });
    const workflow = computeQuoteTeamWorkflow(p);
    const notes = formatFullWorkflowNotes(p, workflow);

    expect(notes).toContain("--- REGIA UFFICIO ATTIVA (Preventivo serramenti) ---");
    expect(notes).toContain("1. AMMINISTRAZIONE (Elena):");
    expect(notes).toContain("2. UFFICIO TECNICO (Marta):");
    expect(notes).toContain("3. SEGRETERIA & CLIENTI (Sofia):");

    expect(notes).toContain("Totale: €");
    expect(notes).toContain("IVA 22%");
    expect(notes).toContain(`Acconto 30%: € 428 entro il ${workflow.invoice.dueDate}`);
    expect(notes).toContain("Saldo 70%: € 999 a fine posa");
    expect(notes).toContain(workflow.technical.summary);
    expect(notes).toContain(
      `Stima fornitura: € ${workflow.procurement.estimatedSupplierCost.toLocaleString("it-IT")}`,
    );
    for (const material of workflow.procurement.materialsList) {
      expect(notes).toContain(material);
    }
    expect(notes).toContain(`Oggetto email: ${workflow.clientCare.emailSubject}`);
    expect(notes).toContain(`Recall programmato: ${workflow.clientCare.recallDate}`);
    expect(notes).toContain("Note sopralluogo: Verificare accesso cantiere.");

    expect(notes.indexOf("AMMINISTRAZIONE")).toBeLessThan(notes.indexOf("UFFICIO TECNICO"));
    expect(notes.indexOf("UFFICIO TECNICO")).toBeLessThan(notes.indexOf("SEGRETERIA & CLIENTI"));
  });
});
