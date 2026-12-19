import {
  assistants,
  emptyEntry,
  isOverdue,
  money,
  type AssistantId,
  type EntryInput,
  type OfficeData,
} from "./model";
import { appointmentDraftFromJob, invoiceDraftFromJob, normalizeClientName } from "./workflows";

export interface OfficeAlert {
  id: string;
  severity: "high" | "medium" | "info";
  assistantId: AssistantId;
  title: string;
  description: string;
  actionLabel: string;
  draft?: EntryInput;
  chatPrompt?: string;
}

export interface HandoffSuggestion {
  to: AssistantId;
  reason: string;
}

const HANDOFF_ROUTES: Array<{ to: AssistantId; reason: string; pattern: RegExp }> = [
  {
    to: "giulia",
    reason: "Preparare preventivo, offerta o verifica listino e margini.",
    pattern: /preventiv|offert|listino|sconto|margine|ordine/i,
  },
  {
    to: "elena",
    reason: "Verificare fattura, acconto, incasso o scadenza di pagamento.",
    pattern: /fattur|pagament|incass|acconto|saldo|sollecit|scadenz/i,
  },
  {
    to: "marta",
    reason: "Preparare rilievo misure, distinta materiali o verifica tecnica di cantiere.",
    pattern: /sopralluog|rilievo|misur|posa|distinta|cantiere|tecnico|disegn|\bcad\b|vetr/i,
  },
  {
    to: "sofia",
    reason: "Gestire appuntamento, agenda, comunicazione o richiesta cliente.",
    pattern: /appuntament|agenda|calendario|richiam|client|email|mail|reception/i,
  },
];

/**
 * Decides which colleagues automatically receive the context of a command sent to one assistant.
 * The AI suggestion has priority; the draft kind and request keywords fill in the other competent
 * colleagues so nothing important is lost between chats.
 */
export function planTeamHandoffs(input: {
  from: AssistantId;
  message: string;
  draft?: EntryInput | null | undefined;
  suggestion?: HandoffSuggestion | null | undefined;
}): HandoffSuggestion[] {
  const result: HandoffSuggestion[] = [];
  const seen = new Set<AssistantId>();
  const add = (to: AssistantId, reason: string) => {
    if (to === input.from || seen.has(to)) return;
    seen.add(to);
    result.push({ to, reason: reason.trim() || "Supporto operativo richiesto dalla collega." });
  };

  if (input.suggestion && input.suggestion.to !== input.from) {
    add(
      input.suggestion.to,
      input.suggestion.reason.trim() ||
        "Serve il supporto di una collega per completare la richiesta.",
    );
  }

  const kind = input.draft?.kind;
  const message = input.message;
  if (kind === "lavori") {
    add("giulia", "Preparare o aggiornare il preventivo/ordine con il listino.");
    if (input.from === "giulia") {
      add("marta", "Verificare misure e preparare la distinta materiali per il lavoro.");
      if ((input.draft?.amount ?? 0) > 0) {
        add("elena", "Preparare la fattura di acconto (30%) e controllare gli incassi.");
      }
      if (input.draft?.status === "Preventivo" || input.draft?.status === "Inviato") {
        add("sofia", "Inviare o richiamare il preventivo con il cliente.");
      }
    }
  } else if (kind === "fatture") {
    add("elena", "Controllare la fattura e gli incassi collegati.");
    if (input.from === "elena" && input.draft?.status === "Da incassare") {
      add("sofia", "Preparare il sollecito cortese o il messaggio al cliente.");
    }
  } else if (kind === "agenda") {
    add("sofia", "Fissare e comunicare l’appuntamento in agenda.");
    if (input.from === "sofia" && /sopralluog|rilievo|misur|posa|cantiere/i.test(message)) {
      add("marta", "Preparare checklist di sopralluogo/posa e verifica misure.");
    }
  } else if (kind === "email") {
    add("sofia", "Revisionare e preparare l’invio della comunicazione al cliente.");
  } else if (kind === "clienti") {
    add("sofia", "Aggiornare la scheda cliente e i recapiti.");
  } else if (kind === "listino") {
    add("giulia", "Verificare la voce di listino e il suo uso nei preventivi.");
  }

  for (const route of HANDOFF_ROUTES) {
    if (route.pattern.test(message)) add(route.to, route.reason);
  }

  return result;
}

export function assistantLabel(id: AssistantId): string {
  return assistants.find((assistant) => assistant.id === id)?.name ?? id;
}

export interface HandoffDraft {
  title: string;
  context: string;
  relatedClient?: string;
  relatedJob?: string;
}

/**
 * Builds the handoff that the user explicitly confirms after an AI suggestion.
 * It carries the original request, the linked client/job (when recognizable)
 * and a compact office snapshot so the receiving assistant has full context.
 */
export function buildHandoffDraft(input: {
  from: AssistantId;
  to: AssistantId;
  reason: string;
  message: string;
  office: OfficeData;
}): HandoffDraft {
  const message = input.message.trim();
  const reason = input.reason.trim() || "Serve il supporto di una collega.";
  const needle = normalizeClientName(message);
  const client = input.office.items.clienti.find((candidate) => {
    const name = normalizeClientName(candidate.title);
    return name.length > 1 && needle.includes(name);
  });
  const job = client
    ? input.office.items.lavori.find(
        (candidate) =>
          normalizeClientName(candidate.detail) === normalizeClientName(client.title) &&
          candidate.title.length > 1 &&
          needle.includes(normalizeClientName(candidate.title)),
      )
    : undefined;

  const reasonLine = reason.split("\n")[0]?.trim() ?? reason;
  const title = `Passaggio a ${assistantLabel(input.to)}: ${reasonLine}`.slice(0, 160);
  const context = [
    `Motivo: ${reason}`,
    message ? `Richiesta originale: ${message}` : "",
    client ? `Cliente: ${client.title}` : "",
    job ? `Lavoro: ${job.title} (${job.status})` : "",
    `Riepilogo ufficio: ${input.office.summary.clients} clienti, ${input.office.summary.jobs} lavori attivi, ${input.office.summary.quotes} preventivi aperti.`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    title,
    context,
    ...(client ? { relatedClient: client.title } : {}),
    ...(job ? { relatedJob: job.title } : {}),
  };
}

export interface TeamHandoff {
  id: string;
  from: AssistantId;
  to: AssistantId;
  title: string;
  context: string;
  relatedClient?: string | undefined;
  relatedJob?: string | undefined;
  status: "Da prendere in carico" | "In lavorazione" | "Completato";
  createdAt: string;
}

export const defaultHandoffTemplates: Array<{
  from: AssistantId;
  to: AssistantId;
  title: string;
  prompt: string;
}> = [
  {
    from: "sofia",
    to: "giulia",
    title: "Nuova richiesta cliente -> Preventivo",
    prompt:
      "Sofia ti passa una nuova richiesta raccolta al telefono: prepara un preventivo verificando il listino.",
  },
  {
    from: "giulia",
    to: "marta",
    title: "Preventivo accettato -> Rilievo misure",
    prompt:
      "Il preventivo è stato accettato: organizza il rilievo tecnico, misure e distinta materiali.",
  },
  {
    from: "marta",
    to: "sofia",
    title: "Materiali pronti -> Pianifica posa",
    prompt:
      "Distinta e materiali verificati: fissa l'appuntamento di posa in agenda con il cliente.",
  },
  {
    from: "marta",
    to: "elena",
    title: "Posa completata -> Fattura saldo",
    prompt:
      "La posa è conclusa: verifica gli acconti già registrati e prepara la bozza di fattura saldo.",
  },
];

/** Scans live office data to produce proactive cross-team alerts and ready-to-review drafts. */
export function analyzeOfficeAlerts(office: OfficeData, today: string): OfficeAlert[] {
  const alerts: OfficeAlert[] = [];

  const overdueInvoices = office.items.fatture.filter((f) => isOverdue(f, today));
  for (const inv of overdueInvoices.slice(0, 3)) {
    const client = office.items.clienti.find(
      (c) => normalizeClientName(c.title) === normalizeClientName(inv.detail),
    );
    alerts.push({
      id: `overdue-${inv.id}`,
      severity: "high",
      assistantId: "elena",
      title: `Fattura scaduta: ${inv.title}`,
      description: `${inv.detail || "Cliente"} · ${money(inv.amount)} (scadenza ${inv.date}). Elena può preparare un sollecito cortese.`,
      actionLabel: "Prepara bozza sollecito",
      draft: {
        ...emptyEntry("email"),
        title: `Promemoria pagamento — ${inv.title}`,
        detail: client?.email || inv.detail,
        notes: `Buongiorno ${inv.detail},\nLe ricordiamo cortesemente che la registrazione ${inv.title} di ${money(inv.amount)} risultava in scadenza il ${inv.date}.\nRestiamo a disposizione per qualsiasi verifica.\nCordiali saluti`,
      },
    });
  }

  const jobsNeedingSchedule = office.items.lavori.filter((job) => {
    if (!["Accettato", "Ordinato", "In produzione"].includes(job.status)) {
      return false;
    }
    const hasAgenda = office.items.agenda.some(
      (a) =>
        a.status !== "Fatto" &&
        (normalizeClientName(a.detail) === normalizeClientName(job.detail) ||
          normalizeClientName(a.title).includes(normalizeClientName(job.title))),
    );
    return !hasAgenda;
  });

  for (const job of jobsNeedingSchedule.slice(0, 3)) {
    alerts.push({
      id: `survey-${job.id}`,
      severity: "medium",
      assistantId: "marta",
      title: `Pianifica rilievo/posa: ${job.title}`,
      description: `Lavoro in stato "${job.status}" per ${job.detail || "cliente"} senza appuntamento attivo in agenda.`,
      actionLabel: "Prepara appuntamento",
      draft: appointmentDraftFromJob(
        job,
        job.status === "Accettato" ? "Sopralluogo" : "Posa",
        today,
      ),
    });
  }

  const openQuotes = office.items.lavori.filter(
    (j) => j.status === "Preventivo" || j.status === "Inviato",
  );
  if (openQuotes.length > 0) {
    const first = openQuotes[0]!;
    alerts.push({
      id: `quote-${first.id}`,
      severity: "info",
      assistantId: "giulia",
      title: `${openQuotes.length} preventivi da seguire`,
      description: `Prossimo da richiamare: "${first.title}" (${first.detail || "cliente"}, ${money(first.amount)}).`,
      actionLabel: "Chiedi richiamo a Giulia",
      chatPrompt: `Prepara una bozza email di richiamo cortese per il preventivo "${first.title}" (${first.detail}) da ${money(first.amount)}.`,
    });
  }

  const installedWithoutInvoice = office.items.lavori.filter((job) => {
    if (job.status !== "Posato") return false;
    return !office.items.fatture.some(
      (f) =>
        normalizeClientName(f.detail) === normalizeClientName(job.detail) &&
        normalizeClientName(f.title).includes(normalizeClientName(job.title)),
    );
  });

  for (const job of installedWithoutInvoice.slice(0, 2)) {
    alerts.push({
      id: `bill-${job.id}`,
      severity: "medium",
      assistantId: "elena",
      title: `Lavoro posato da fatturare: ${job.title}`,
      description: `Il lavoro per ${job.detail || "cliente"} (${money(job.amount)}) risulta Posato senza fattura collegata.`,
      actionLabel: "Prepara fattura interna",
      draft: invoiceDraftFromJob(job, today),
    });
  }

  const incompleteClients = office.items.clienti.filter((c) => !c.phone && !c.email);
  if (incompleteClients.length > 0) {
    alerts.push({
      id: "clients-contacts",
      severity: "info",
      assistantId: "sofia",
      title: `${incompleteClients.length} clienti senza recapiti`,
      description: `Es. ${incompleteClients[0]!.title}: manca sia telefono che email per conferme e solleciti.`,
      actionLabel: "Chiedi verifica a Sofia",
      chatPrompt: `Elenca i clienti senza telefono o email e suggerisci come completare le schede.`,
    });
  }

  return alerts;
}

/** Builds a concise shared context brief passed to every assistant so the team acts cohesively. */
export function buildSharedTeamBrief(
  office: OfficeData,
  today: string,
  handoffs: TeamHandoff[] = [],
): string {
  const alerts = analyzeOfficeAlerts(office, today);
  const activeHandoffs = handoffs.filter((h) => h.status !== "Completato");

  const alertLines = alerts
    .slice(0, 6)
    .map((a) => `- [${a.assistantId.toUpperCase()}] ${a.title}: ${a.description}`);

  const handoffLines = activeHandoffs
    .slice(0, 5)
    .map((h) => `- ${h.from} -> ${h.to} (${h.status}): ${h.title} — ${h.context.slice(0, 240)}`);

  return [
    `Squadra collaborativa: Sofia (Segreteria), Giulia (Commerciale), Elena (Amministrazione), Marta (Ufficio tecnico).`,
    alertLines.length
      ? `Segnalazioni operative attive:\n${alertLines.join("\n")}`
      : `Nessuna anomalia urgente rilevata oggi.`,
    handoffLines.length
      ? `Passaggi di consegne tra colleghe:\n${handoffLines.join("\n")}`
      : `Nessun passaggio di consegne aperto.`,
  ].join("\n\n");
}
