import { z } from "zod";
import { entrySchema, type EntryInput, type OfficeData } from "./model";

export const quoteLineItemSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().min(0),
  unitPrice: z.number().min(0),
  totalPrice: z.number().min(0),
  notes: z.string().optional().default(""),
});

export const quoteProposalSchema = z.object({
  title: z.string().min(1),
  clientName: z.string().default(""),
  category: z.string().default("Serramenti"),
  subtotal: z.number().min(0),
  vatRate: z.number().default(22),
  vatAmount: z.number().min(0),
  totalAmount: z.number().min(0),
  items: z.array(quoteLineItemSchema).default([]),
  siteNotes: z.string().default(""),
  missingDimensions: z.array(z.string()).default([]),
});

const MAX_QUOTE_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export const quoteAttachmentSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(240),
  size: z.number().int().positive().max(MAX_QUOTE_ATTACHMENT_BYTES),
  type: z.string().min(1).max(120),
  dataUrl: z.string().max(12_000_000).optional(),
  extractedText: z.string().max(20_000).optional(),
});

export const quoteAssistantRequestSchema = z.object({
  message: z.string().max(4000).default(""),
  currentDraft: entrySchema.omit({ id: true }).optional(),
  attachments: z.array(quoteAttachmentSchema).max(6).default([]),
});

export const quoteAssistantResponseSchema = z.object({
  reply: z.string(),
  proposal: quoteProposalSchema.nullable(),
  warning: z.string().nullable().default(null),
});

export type QuoteLineItem = z.infer<typeof quoteLineItemSchema>;
export type QuoteProposal = z.infer<typeof quoteProposalSchema>;
export type QuoteAttachment = z.infer<typeof quoteAttachmentSchema>;
export type QuoteAssistantRequest = z.infer<typeof quoteAssistantRequestSchema>;
export type QuoteAssistantResponse = z.infer<typeof quoteAssistantResponseSchema>;

/** Computes totals with full mathematical transparency. */
export function computeQuoteProposalTotals(
  items: QuoteLineItem[],
  vatRate = 22,
): { subtotal: number; vatAmount: number; totalAmount: number } {
  const subtotal = Math.round(items.reduce((sum, item) => sum + item.totalPrice, 0));
  const vatAmount = Math.round((subtotal * vatRate) / 100);
  const totalAmount = subtotal + vatAmount;
  return { subtotal, vatAmount, totalAmount };
}

/** Formats a structured quote proposal into a readable technical summary for EntryInput.notes. */
export function formatQuoteProposalNotes(proposal: QuoteProposal): string {
  const lines: string[] = [];
  lines.push("--- DISTINTA E CALCOLO PREVENTIVO ---");
  for (const item of proposal.items) {
    lines.push(
      `• ${item.description}: ${item.quantity} × € ${item.unitPrice.toLocaleString("it-IT")} = € ${item.totalPrice.toLocaleString("it-IT")}${item.notes ? ` (${item.notes})` : ""}`,
    );
  }
  lines.push(`Imponibile: € ${proposal.subtotal.toLocaleString("it-IT")}`);
  lines.push(`IVA (${proposal.vatRate}%): € ${proposal.vatAmount.toLocaleString("it-IT")}`);
  lines.push(`TOTALE PREVENTIVO: € ${proposal.totalAmount.toLocaleString("it-IT")}`);
  if (proposal.siteNotes.trim()) {
    lines.push(`\nNote e vincoli di cantiere:\n${proposal.siteNotes.trim()}`);
  }
  if (proposal.missingDimensions.length > 0) {
    lines.push(
      `\nQuote da verificare in cantiere:\n${proposal.missingDimensions.map((d) => `• ${d}`).join("\n")}`,
    );
  }
  return lines.join("\n");
}

/** Converts a structured QuoteProposal to an updated EntryInput object. */
export function applyProposalToEntry(current: EntryInput, proposal: QuoteProposal): EntryInput {
  const formattedNotes = formatQuoteProposalNotes(proposal);
  const existingNotes = current.notes.trim();
  const mergedNotes =
    existingNotes && !existingNotes.startsWith("--- DISTINTA")
      ? `${formattedNotes}\n\nNote preesistenti:\n${existingNotes}`
      : formattedNotes;

  const validCategory = ["Serramenti", "Box doccia", "Parapetti", "Altro"].includes(
    proposal.category,
  )
    ? proposal.category
    : current.category || "Serramenti";

  return {
    ...current,
    kind: "lavori",
    title: proposal.title.trim() || current.title,
    detail: proposal.clientName.trim() || current.detail,
    amount: proposal.totalAmount,
    category: validCategory,
    notes: mergedNotes,
  };
}
