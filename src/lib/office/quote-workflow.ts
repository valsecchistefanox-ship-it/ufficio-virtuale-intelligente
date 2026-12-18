import { type QuoteProposal } from "./quote-assistant";
import { type TeamHandoff } from "./collaboration";
import { createTechnicalDrawings, type TechnicalDrawing } from "./technical-drawings";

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
    whatsAppText: string;
    recallDate: string;
    summary: string;
  };
  technical: {
    drawings: TechnicalDrawing[];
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
    return `Fornitura per ${item.description}: q.tà ${item.quantity} — stima fornitore € ${Math.round(item.totalPrice * 0.45).toLocaleString("it-IT")}`;
  });

  const drawings = createTechnicalDrawings(proposal.items);

  const client = proposal.clientName.trim() || "Cliente";
  const emailText = `Gentile ${client},In allegato Le trasmettiamo il preventivo per «${proposal.title}» dell'importo complessivo di € ${total.toLocaleString("it-IT")} (IVA ${proposal.vatRate}% inclusa), completo di schemi tecnici quotati in millimetri.Condizioni di pagamento previste:• Acconto alla conferma (30%): € ${deposit.toLocaleString("it-IT")} entro il ${dueDateStr}• Saldo a fine posa (70%): € ${balance.toLocaleString("it-IT")}Restiamo a Sua completa disposizione per concordare i dettagli o effettuare il sopralluogo di verifica.Cordiali saluti,Ufficio Commerciale`;

  const whatsAppText = `Buongiorno ${client}, Le abbiamo preparato il preventivo «${proposal.title}» per un totale di € ${total.toLocaleString("it-IT")} con acconto 30% (€ ${deposit.toLocaleString("it-IT")}). Abbiamo allegato i prospetti tecnici quotati e restiamo a Sua completa disposizione!`;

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
      id: "cad-handoff-" + crypto.randomUUID(),
      from: "giulia",
      to: "marta",
      title: `Distinta materiali e schemi CAD — ${proposal.title}`,
      context: `Verificare misure per ${proposal.items.length} voci con ${drawings.length} prospetti quotati. Budget fornitore: € ${supplierEstimate.toLocaleString("it-IT")}.`,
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
      context: `Inviare offerta via email/WhatsApp e ricontattare il cliente entro il ${recallDateStr}.`,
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
      whatsAppText,
      recallDate: recallDateStr,
      summary: `Email e WhatsApp pronti · Recall fissato: ${recallDateStr}`,
    },
    technical: {
      drawings,
      summary: `${drawings.length} schemi CAD quotati pronti`,
    },
    handoffs,
  };
}

export function formatFullWorkflowNotes(
  proposal: QuoteProposal,
  workflow: QuoteTeamWorkflow,
): string {
  const parts: string[] = [];
  parts.push(`--- REGIA UFFICIO ATTIVA (${proposal.title}) ---`);
  parts.push(`1. AMMINISTRAZIONE (Elena):`);
  parts.push(
    `   • Totale: € ${proposal.totalAmount.toLocaleString("it-IT")} (IVA ${proposal.vatRate}%: € ${proposal.vatAmount.toLocaleString("it-IT")})`,
  );
  parts.push(
    `   • Acconto 30%: € ${workflow.invoice.depositAmount.toLocaleString("it-IT")} entro il ${workflow.invoice.dueDate}`,
  );
  parts.push(
    `   • Saldo 70%: € ${workflow.invoice.balanceAmount.toLocaleString("it-IT")} a fine posa`,
  );
  parts.push("");
  parts.push(`2. UFFICIO TECNICO (Marta):`);
  parts.push(`   • ${workflow.technical.summary}`);
  parts.push(
    `   • Stima fornitura: € ${workflow.procurement.estimatedSupplierCost.toLocaleString("it-IT")}`,
  );
  workflow.procurement.materialsList.forEach((m) => parts.push(`     - ${m}`));
  parts.push("");
  parts.push(`3. SEGRETERIA & CLIENTI (Sofia):`);
  parts.push(`   • Oggetto email: ${workflow.clientCare.emailSubject}`);
  parts.push(`   • Recall programmato: ${workflow.clientCare.recallDate}`);
  if (proposal.siteNotes) {
    parts.push("");
    parts.push(`Note sopralluogo: ${proposal.siteNotes}`);
  }
  return parts.join("\n");
}
