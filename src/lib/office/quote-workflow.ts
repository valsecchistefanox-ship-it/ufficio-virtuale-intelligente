import { type QuoteProposal } from "./quote-assistant";
import { type TeamHandoff } from "./collaboration";

export interface QuoteTeamWorkflow {
  invoice: {
    depositAmount: number;
    balanceAmount: number;
    vatAmount: number;
    dueDate: string;
    summary: string;
  };
  procurement: {
    estimatedSupplierCost: number;
    itemsCount: number;
    materialsList: string[];
    summary: string;
  };
  clientCare: {
    emailSubject: string;
    emailBody: string;
    recallDate: string;
    summary: string;
  };
  handoffs: TeamHandoff[];
}

export function computeQuoteTeamWorkflow(
  proposal: QuoteProposal,
  today = new Date().toISOString().slice(0, 10),
): QuoteTeamWorkflow {
  const total = proposal.totalAmount;
  const deposit = Math.round(total * 0.3);
  const balance = total - deposit;
  const supplierEstimate = Math.round(proposal.subtotal * 0.45);

  const due = new Date();
  due.setDate(due.getDate() + 10);
  const dueDateStr = due.toISOString().slice(0, 10);

  const recall = new Date();
  recall.setDate(recall.getDate() + 4);
  const recallDateStr = recall.toISOString().slice(0, 10);

  const materials = proposal.items.map((item) => {
    return `Fornitura per ${item.description}: q.tà ${item.quantity} - stima fornitore € ${Math.round(item.totalPrice * 0.45).toLocaleString("it-IT")}`;
  });

  const client = proposal.clientName.trim() || "Cliente";
  const emailText = `Gentile ${client},

In allegato Le trasmettiamo il preventivo per «${proposal.title}» dell'importo complessivo di € ${total.toLocaleString("it-IT")} (IVA ${proposal.vatRate}% inclusa).

Condizioni previste:
• Acconto alla conferma (30%): € ${deposit.toLocaleString("it-IT")}
• Saldo a fine posa (70%): € ${balance.toLocaleString("it-IT")}

Restiamo a Sua completa disposizione per concordare i dettagli o il sopralluogo definitivo.

Cordiali saluti,
Ufficio Commerciale`;

  const nowIso = new Date().toISOString();

  const handoffs: TeamHandoff[] = [
    {
      id: crypto.randomUUID(),
      from: "giulia",
      to: "elena",
      title: `Bozza fattura acconto 30% — ${proposal.title}`,
      context: `Emettere fattura acconto di € ${deposit.toLocaleString("it-IT")} per ${client}. Saldo futuro: € ${balance.toLocaleString("it-IT")}.`,
      relatedClient: client,
      relatedJob: proposal.title,
      status: "Da prendere in carico",
      createdAt: nowIso,
    },
    {
      id: crypto.randomUUID(),
      from: "giulia",
      to: "marta",
      title: `Distinta materiali e ordini — ${proposal.title}`,
      context: `Verificare misure e ordinare fornitura per ${proposal.items.length} voci. Budget stimato fornitore: € ${supplierEstimate.toLocaleString("it-IT")}.`,
      relatedClient: client,
      relatedJob: proposal.title,
      status: "Da prendere in carico",
      createdAt: nowIso,
    },
    {
      id: crypto.randomUUID(),
      from: "giulia",
      to: "sofia",
      title: `Recall e invio preventivo — ${client}`,
      context: `Inviare offerta via email/WhatsApp e contattare il cliente entro il ${recallDateStr} per riscontro.`,
      relatedClient: client,
      relatedJob: proposal.title,
      status: "Da prendere in carico",
      createdAt: nowIso,
    },
  ];

  return {
    invoice: {
      depositAmount: deposit,
      balanceAmount: balance,
      vatAmount: proposal.vatAmount,
      dueDate: dueDateStr,
      summary: `Acconto 30%: € ${deposit.toLocaleString("it-IT")} · Saldo 70%: € ${balance.toLocaleString("it-IT")}`,
    },
    procurement: {
      estimatedSupplierCost: supplierEstimate,
      itemsCount: proposal.items.length,
      materialsList: materials,
      summary: `${proposal.items.length} voci distinte · Stima acquisto materiali: € ${supplierEstimate.toLocaleString("it-IT")}`,
    },
    clientCare: {
      emailSubject: `Preventivo ${proposal.title} — ${client}`,
      emailBody: emailText,
      recallDate: recallDateStr,
      summary: `Bozza email pronta · Promemoria recall: ${recallDateStr}`,
    },
    handoffs,
  };
}

export function formatFullWorkflowNotes(
  proposal: QuoteProposal,
  workflow: QuoteTeamWorkflow,
): string {
  const parts: string[] = [];
  parts.push("--- DISTINTA E CALCOLO PREVENTIVO (COMMERCIALE) ---");
  for (const item of proposal.items) {
    parts.push(
      `• ${item.description}: ${item.quantity} × € ${item.unitPrice.toLocaleString("it-IT")} = € ${item.totalPrice.toLocaleString("it-IT")}`,
    );
  }
  parts.push(
    `Imponibile: € ${proposal.subtotal.toLocaleString("it-IT")} · IVA (${proposal.vatRate}%): € ${proposal.vatAmount.toLocaleString("it-IT")} · TOTALE: € ${proposal.totalAmount.toLocaleString("it-IT")}`,
  );
  parts.push("\n--- PIANO FATTURAZIONE (AMMINISTRAZIONE - ELENA) ---");
  parts.push(`• ${workflow.invoice.summary}`);
  parts.push(`• Scadenza prevista acconto: ${workflow.invoice.dueDate}`);
  parts.push("\n--- ORDINI FORNITORI & POSA (TECNICO - MARTA) ---");
  parts.push(`• ${workflow.procurement.summary}`);
  for (const mat of workflow.procurement.materialsList) {
    parts.push(`  - ${mat}`);
  }
  parts.push("\n--- SEGRETERIA E RECALL (SOFIA) ---");
  parts.push(`• ${workflow.clientCare.summary}`);
  parts.push(`• Oggetto email: ${workflow.clientCare.emailSubject}`);
  return parts.join("\n");
}
