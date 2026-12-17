import {
  emptyEntry,
  isOverdue,
  money,
  statusOptions,
  type Entry,
  type EntryInput,
  type Kind,
  type OfficeData,
} from "./model";

export interface ClientHistory {
  client: Entry;
  jobs: Entry[];
  appointments: Entry[];
  invoices: Entry[];
  emails: Entry[];
  totalQuoted: number;
  totalReceivable: number;
}

/** Normalizes names so case, accents and repeated spaces do not break links. */
export function normalizeClientName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Links an entry to a client through the free-text `detail` field.
 * The schema has no client foreign key yet, so matching tolerates case,
 * accents, extra spaces and email-based links.
 */
export function entryBelongsToClient(client: Entry, entry: Entry): boolean {
  const detail = entry.detail.trim();
  if (!detail) return false;
  if (normalizeClientName(detail) === normalizeClientName(client.title)) {
    return true;
  }
  const email = client.email.trim().toLowerCase();
  return email.length > 0 && detail.toLowerCase() === email;
}

/** Returns the client linked to an entry, if any. */
export function findClientForEntry(office: OfficeData, entry: Entry): Entry | undefined {
  return office.items.clienti.find((client) => entryBelongsToClient(client, entry));
}

/** Collects every job, appointment, invoice, and email draft linked to a client. */
export function getClientHistory(office: OfficeData, client: Entry): ClientHistory {
  const jobs = office.items.lavori.filter((j) => entryBelongsToClient(client, j));
  const appointments = office.items.agenda.filter((a) => entryBelongsToClient(client, a));
  const invoices = office.items.fatture.filter((f) => entryBelongsToClient(client, f));
  const emails = office.items.email.filter((e) => entryBelongsToClient(client, e));

  const totalQuoted = jobs
    .filter((j) => j.status !== "Perso")
    .reduce((acc, j) => acc + j.amount, 0);
  const totalReceivable = invoices
    .filter((f) => f.status !== "Pagata")
    .reduce((acc, f) => acc + f.amount, 0);

  return {
    client,
    jobs,
    appointments,
    invoices,
    emails,
    totalQuoted,
    totalReceivable,
  };
}

/** Returns the next logical pipeline status for a job, or null if terminal. */
export function nextJobStatus(current: string): string | null {
  const flow = [
    "Preventivo",
    "Inviato",
    "Accettato",
    "Ordinato",
    "In produzione",
    "Posato",
    "Chiuso",
  ];
  const idx = flow.indexOf(current);
  if (idx === -1 || idx >= flow.length - 1) return null;
  return flow[idx + 1] ?? null;
}

/** Builds a prefilled draft entry linked to an existing client. */
export function draftFromClient(
  client: Entry,
  targetKind: "lavori" | "agenda" | "fatture" | "email",
  today: string,
): EntryInput {
  const base = emptyEntry(targetKind);
  if (targetKind === "email") {
    return {
      ...base,
      title: `Aggiornamento per ${client.title}`,
      detail: client.email || client.title,
      notes: `Buongiorno ${client.title},\n\nCordiali saluti`,
    };
  }
  if (targetKind === "agenda") {
    return {
      ...base,
      title: `Sopralluogo ${client.title}`,
      detail: client.title,
      date: today,
      location: client.detail,
    };
  }
  if (targetKind === "fatture") {
    return {
      ...base,
      title: `Acconto / Saldo — ${client.title}`,
      detail: client.title,
      date: today,
    };
  }
  return {
    ...base,
    title: `Preventivo ${client.title}`,
    detail: client.title,
    date: today,
  };
}

/** Builds a prefilled invoice draft from a job/quote. */
export function invoiceDraftFromJob(job: Entry, today: string): EntryInput {
  return {
    ...emptyEntry("fatture"),
    title: `Fattura — ${job.title}`,
    detail: job.detail,
    amount: job.amount,
    date: job.date || today,
    notes: `Collegata al lavoro "${job.title}" (${job.category}, stato: ${job.status}).`,
  };
}

/** Builds a prefilled installation/survey appointment from a job. */
export function appointmentDraftFromJob(
  job: Entry,
  category: "Sopralluogo" | "Posa",
  today: string,
): EntryInput {
  return {
    ...emptyEntry("agenda"),
    title: `${category} — ${job.title}`,
    detail: job.detail,
    category,
    date: job.date || today,
    time: "09:00",
    notes: `Appuntamento collegato al lavoro "${job.title}".`,
  };
}

export const windowProductTypes = [
  {
    id: "finestra-pvc",
    label: "Finestra PVC doppio/triplo vetro",
    category: "Serramenti",
    unitMode: "mq" as const,
    baseUnitPrice: 420,
    installFee: 110,
  },
  {
    id: "portafinestra-pvc",
    label: "Portafinestra / Scorrevole",
    category: "Serramenti",
    unitMode: "mq" as const,
    baseUnitPrice: 540,
    installFee: 160,
  },
  {
    id: "box-doccia",
    label: "Box doccia vetro temperato 8 mm",
    category: "Box doccia",
    unitMode: "pz" as const,
    baseUnitPrice: 850,
    installFee: 140,
  },
  {
    id: "parapetto-vetro",
    label: "Parapetto vetro stratificato",
    category: "Parapetti",
    unitMode: "ml" as const,
    baseUnitPrice: 320,
    installFee: 95,
  },
] as const;

export type WindowConfigInput = {
  productId: (typeof windowProductTypes)[number]["id"];
  widthMm: number;
  heightMm: number;
  quantity: number;
  finish: string;
  glass: string;
  includeInstall: boolean;
  unitPriceOverride?: number;
};

export interface WindowConfigResult {
  productLabel: string;
  category: string;
  areaMq: number;
  linearMeters: number;
  unitTotal: number;
  totalPrice: number;
  estimatedCost: number;
  summaryLine: string;
}

export const WINDOW_LIMITS = {
  minWidthMm: 200,
  maxWidthMm: 6000,
  minHeightMm: 200,
  maxHeightMm: 4000,
  minQuantity: 1,
  maxQuantity: 200,
  maxUnitPrice: 999_999_999,
} as const;

/** Validates configurator inputs before a draft quote can be prepared. */
export function validateWindowConfigInput(input: WindowConfigInput): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(input.widthMm)) {
    errors.push("Inserisci una larghezza valida in millimetri.");
  } else if (input.widthMm < WINDOW_LIMITS.minWidthMm || input.widthMm > WINDOW_LIMITS.maxWidthMm) {
    errors.push(
      `La larghezza deve essere compresa tra ${WINDOW_LIMITS.minWidthMm} e ${WINDOW_LIMITS.maxWidthMm} mm.`,
    );
  }
  if (!Number.isFinite(input.heightMm)) {
    errors.push("Inserisci un’altezza valida in millimetri.");
  } else if (
    input.heightMm < WINDOW_LIMITS.minHeightMm ||
    input.heightMm > WINDOW_LIMITS.maxHeightMm
  ) {
    errors.push(
      `L’altezza deve essere compresa tra ${WINDOW_LIMITS.minHeightMm} e ${WINDOW_LIMITS.maxHeightMm} mm.`,
    );
  }
  if (!Number.isFinite(input.quantity) || !Number.isInteger(input.quantity)) {
    errors.push("La quantità deve essere un numero intero.");
  } else if (
    input.quantity < WINDOW_LIMITS.minQuantity ||
    input.quantity > WINDOW_LIMITS.maxQuantity
  ) {
    errors.push(
      `La quantità deve essere compresa tra ${WINDOW_LIMITS.minQuantity} e ${WINDOW_LIMITS.maxQuantity} pezzi.`,
    );
  }
  if (input.unitPriceOverride !== undefined) {
    if (!Number.isFinite(input.unitPriceOverride)) {
      errors.push("Inserisci un prezzo unitario valido (0 per il calcolo automatico).");
    } else if (input.unitPriceOverride < 0) {
      errors.push("Il prezzo unitario personalizzato non può essere negativo.");
    } else if (input.unitPriceOverride > WINDOW_LIMITS.maxUnitPrice) {
      errors.push("Il prezzo unitario personalizzato è troppo alto.");
    }
  }
  if (!windowProductTypes.some((product) => product.id === input.productId)) {
    errors.push("Seleziona una tipologia di prodotto valida.");
  }
  return errors;
}

/** Computes dimensions, unit price, total price, and technical quote line for windows/showers/railings. */
export function calculateWindowConfig(input: WindowConfigInput): WindowConfigResult {
  const spec = windowProductTypes.find((p) => p.id === input.productId) ?? windowProductTypes[0];
  const widthM = Math.max(0.2, input.widthMm / 1000);
  const heightM = Math.max(0.2, input.heightMm / 1000);
  const qty = Math.max(1, Math.floor(input.quantity));
  const areaMq = Number((widthM * heightM).toFixed(2));
  const linearMeters = Number(widthM.toFixed(2));

  const baseUnit =
    input.unitPriceOverride && input.unitPriceOverride > 0
      ? input.unitPriceOverride
      : spec.baseUnitPrice;

  const measureFactor =
    spec.unitMode === "mq"
      ? Math.max(1, areaMq)
      : spec.unitMode === "ml"
        ? Math.max(1, linearMeters)
        : 1;

  const materialUnit = Math.round(baseUnit * measureFactor);
  const installUnit = input.includeInstall ? spec.installFee : 0;
  const unitTotal = materialUnit + installUnit;
  const totalPrice = Math.round(unitTotal * qty);
  const estimatedCost = Math.round(totalPrice * 0.62);

  const summaryLine = `${qty}x ${spec.label} (${input.widthMm}×${input.heightMm} mm, ${areaMq} mq) · Finitura: ${input.finish || "Standard"} · Vetro: ${input.glass || "Standard"} · ${input.includeInstall ? "Posa inclusa" : "Solo fornitura"} — ${money(totalPrice)}`;

  return {
    productLabel: spec.label,
    category: spec.category,
    areaMq,
    linearMeters,
    unitTotal,
    totalPrice,
    estimatedCost,
    summaryLine,
  };
}

export interface CategoryMetric {
  category: string;
  jobsCount: number;
  totalAmount: number;
  acceptedAmount: number;
}

export interface EconomicsReport {
  pipelineOpen: number;
  acceptedAndActive: number;
  closedTotal: number;
  invoicedPaid: number;
  invoicedPending: number;
  overdueAmount: number;
  overdueCount: number;
  estimatedDirectCost: number;
  estimatedMargin: number;
  marginPercent: number;
  byCategory: CategoryMetric[];
}

/** Computes economic, pipeline, receivables, and margin KPIs from office records. */
export function computeEconomicsReport(
  office: OfficeData,
  today: string,
  extraDirectCosts = 0,
): EconomicsReport {
  const jobs = office.items.lavori;
  const invoices = office.items.fatture;

  const pipelineOpen = jobs
    .filter((j) => j.status === "Preventivo" || j.status === "Inviato")
    .reduce((s, j) => s + j.amount, 0);

  const acceptedStatuses = new Set(["Accettato", "Ordinato", "In produzione", "Posato"]);
  const acceptedAndActive = jobs
    .filter((j) => acceptedStatuses.has(j.status))
    .reduce((s, j) => s + j.amount, 0);

  const closedTotal = jobs.filter((j) => j.status === "Chiuso").reduce((s, j) => s + j.amount, 0);

  const invoicedPaid = invoices
    .filter((f) => f.status === "Pagata")
    .reduce((s, f) => s + f.amount, 0);

  const invoicedPending = invoices
    .filter((f) => f.status !== "Pagata")
    .reduce((s, f) => s + f.amount, 0);

  const overdueItems = invoices.filter((f) => isOverdue(f, today));
  const overdueAmount = overdueItems.reduce((s, f) => s + f.amount, 0);

  const activeRevenueBase = acceptedAndActive + closedTotal;
  const estimatedDirectCost =
    extraDirectCosts > 0 ? extraDirectCosts : Math.round(activeRevenueBase * 0.62);
  const estimatedMargin = Math.max(0, activeRevenueBase - estimatedDirectCost);
  const marginPercent =
    activeRevenueBase > 0 ? Math.round((estimatedMargin / activeRevenueBase) * 100) : 0;

  const catMap = new Map<string, CategoryMetric>();
  for (const j of jobs) {
    const cat = j.category || "Altro";
    const existing = catMap.get(cat) ?? {
      category: cat,
      jobsCount: 0,
      totalAmount: 0,
      acceptedAmount: 0,
    };
    existing.jobsCount += 1;
    if (j.status !== "Perso") existing.totalAmount += j.amount;
    if (acceptedStatuses.has(j.status) || j.status === "Chiuso") {
      existing.acceptedAmount += j.amount;
    }
    catMap.set(cat, existing);
  }

  return {
    pipelineOpen,
    acceptedAndActive,
    closedTotal,
    invoicedPaid,
    invoicedPending,
    overdueAmount,
    overdueCount: overdueItems.length,
    estimatedDirectCost,
    estimatedMargin,
    marginPercent,
    byCategory: Array.from(catMap.values()),
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Builds a clean printable HTML quote/order sheet ready for browser print-to-PDF. */
export function buildQuotePrintHtml(office: OfficeData, job: Entry, client?: Entry): string {
  const settings = office.settings;
  const statusLabel = statusOptions.lavori.includes(job.status) ? job.status : "Preventivo";
  const notesHtml = escapeHtml(job.notes || "Nessuna nota aggiuntiva.").replaceAll("\n", "<br/>");

  return `<!doctype html>
<html lang="it">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(job.title)} — ${escapeHtml(settings.name)}</title>
    <style>
      body { font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #17191c; margin: 0; padding: 36px; background: #fff; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #17191c; padding-bottom: 18px; margin-bottom: 24px; }
      h1 { margin: 0 0 4px; font-size: 22px; }
      .muted { color: #5c636e; font-size: 13px; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 24px; }
      .box { border: 1px solid #e5e2d9; border-radius: 8px; padding: 14px; background: #faf9f5; }
      .box h2 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #5c636e; }
      .total-box { border: 2px solid #17191c; border-radius: 8px; padding: 16px; display: flex; justify-content: space-between; align-items: center; margin-top: 24px; }
      .total-box strong { font-size: 22px; }
      .footer { margin-top: 36px; padding-top: 14px; border-top: 1px solid #e5e2d9; font-size: 12px; color: #6b7280; }
      @media print { body { padding: 16px; } }
    </style>
  </head>
  <body>
    <div class="header">
      <div>
        <h1>${escapeHtml(settings.name)}</h1>
        <div class="muted">${escapeHtml(settings.sector)}</div>
        <div class="muted">${escapeHtml([settings.owner_name, settings.email, settings.phone].filter(Boolean).join(" · "))}</div>
      </div>
      <div style="text-align:right">
        <div style="font-weight:700;text-transform:uppercase;font-size:12px;">${escapeHtml(statusLabel)}</div>
        <div class="muted">Data documento: ${escapeHtml(new Date().toLocaleDateString("it-IT"))}</div>
        ${job.date ? `<div class="muted">Consegna / scadenza: ${escapeHtml(job.date)}</div>` : ""}
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h2>Cliente</h2>
        <strong>${escapeHtml(job.detail || client?.title || "Cliente da definire")}</strong>
        ${client?.detail ? `<div class="muted">${escapeHtml(client.detail)}</div>` : ""}
        ${client?.phone ? `<div class="muted">Tel: ${escapeHtml(client.phone)}</div>` : ""}
        ${client?.email ? `<div class="muted">Email: ${escapeHtml(client.email)}</div>` : ""}
      </div>
      <div class="box">
        <h2>Oggetto lavoro</h2>
        <strong>${escapeHtml(job.title)}</strong>
        <div class="muted">Categoria: ${escapeHtml(job.category || "Serramenti")}</div>
        <div class="muted">Stato attuale: ${escapeHtml(statusLabel)}</div>
      </div>
    </div>

    <div class="box">
      <h2>Dettagli tecnici, misure e condizioni</h2>
      <div>${notesHtml}</div>
    </div>

    <div class="total-box">
      <span>Totale indicato (IVA inclusa)</span>
      <strong>${escapeHtml(money(job.amount))}</strong>
    </div>

    <div class="footer">
      Documento generato dall'ufficio virtuale ${escapeHtml(settings.name)}. Validità e condizioni secondo accordi scritti.
    </div>
  </body>
</html>`;
}

/** Builds a portable JSON backup object of the current office state. */
export function buildOfficeBackupPayload(office: OfficeData, extensions?: unknown): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: "impiegata-v2",
      settings: office.settings,
      summary: office.summary,
      skills: office.skills,
      items: office.items,
      extensions: extensions ?? null,
    },
    null,
    2,
  );
}

/** Exports any office section entries as an RFC-4180 CSV string. */
export function buildCsvExport(kind: Kind, entries: Entry[]): string {
  const headers = [
    "id",
    "titolo",
    "dettaglio",
    "importo",
    "data",
    "ora",
    "stato",
    "categoria",
    "telefono",
    "email",
    "luogo",
    "note",
  ];
  const cell = (val: string | number) => `"${String(val).replaceAll('"', '""')}"`;

  const lines = [headers.join(",")];
  for (const e of entries) {
    lines.push(
      [
        e.id,
        e.title,
        e.detail,
        e.amount,
        e.date,
        kind === "agenda" ? e.time : "",
        e.status,
        e.category,
        e.phone,
        e.email,
        e.location,
        e.notes,
      ]
        .map(cell)
        .join(","),
    );
  }
  return lines.join("\n");
}
