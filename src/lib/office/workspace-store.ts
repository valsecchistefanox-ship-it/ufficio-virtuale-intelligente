import { z } from "zod";
import { attachmentSchema } from "./attachments";
import { type TeamHandoff } from "./collaboration";
import { assistantSchema } from "./model";

export const supplierSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  category: z.string().default("Serramenti"),
  contact: z.string().default(""),
  phone: z.string().default(""),
  email: z.string().default(""),
  leadTimeDays: z.number().min(0).default(15),
  notes: z.string().default(""),
});

export const inventorySchema = z.object({
  id: z.string(),
  sku: z.string().min(1),
  name: z.string().min(1),
  category: z.string().default("Ferramenta"),
  supplier: z.string().default(""),
  quantity: z.number().min(0).default(0),
  minQuantity: z.number().min(0).default(2),
  unit: z.string().default("pz"),
});

export const surveySchema = z.object({
  id: z.string(),
  jobTitle: z.string().min(1),
  clientName: z.string().default(""),
  date: z.string().default(""),
  dimensions: z.string().default(""),
  status: z.enum(["Da eseguire", "Eseguito", "Verificato"]).default("Da eseguire"),
  photoRefs: z.string().default(""),
  attachments: z.array(attachmentSchema).max(6).optional(),
  notes: z.string().default(""),
});

export const installationSchema = z.object({
  id: z.string(),
  jobTitle: z.string().min(1),
  clientName: z.string().default(""),
  date: z.string().default(""),
  crew: z.string().default("Squadra A"),
  status: z.enum(["Pianificata", "In corso", "Collaudata"]).default("Pianificata"),
  notes: z.string().default(""),
});

/** Only empty values and explicit http(s) links are allowed as document URLs. */
export function isSafeHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const documentSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  category: z
    .enum(["Preventivo PDF", "Rilievo", "Ordine fornitore", "Fattura interna", "Garanzia", "Altro"])
    .default("Altro"),
  relatedTo: z.string().default(""),
  createdAt: z.string(),
  notes: z.string().default(""),
  url: z
    .string()
    .max(2000)
    .default("")
    .transform((value) => (isSafeHttpUrl(value) ? value.trim() : ""))
    .catch(""),
});

export const afterSalesSchema = z.object({
  id: z.string(),
  clientName: z.string().min(1),
  jobTitle: z.string().default(""),
  issue: z.string().min(1),
  priority: z.enum(["Normale", "Alta"]).default("Normale"),
  status: z.enum(["Aperto", "Programmato", "Risolto"]).default("Aperto"),
  openedAt: z.string(),
});

export const automationSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  trigger: z.string().min(1),
  action: z.string().min(1),
  assistantId: assistantSchema,
  enabled: z.boolean().default(true),
  requiresConfirmation: z.literal(true).default(true),
});

export const handoffSchema = z.object({
  id: z.string(),
  from: assistantSchema,
  to: assistantSchema,
  title: z.string().min(1),
  context: z.string().default(""),
  relatedClient: z.string().optional(),
  relatedJob: z.string().optional(),
  status: z
    .enum(["Da prendere in carico", "In lavorazione", "Completato"])
    .default("Da prendere in carico"),
  createdAt: z.string(),
});

export const activitySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.string(),
  action: z.string(),
  detail: z.string(),
});

export const workspaceExtensionsSchema = z.object({
  suppliers: z.array(supplierSchema).default([]),
  inventory: z.array(inventorySchema).default([]),
  surveys: z.array(surveySchema).default([]),
  installations: z.array(installationSchema).default([]),
  documents: z.array(documentSchema).default([]),
  afterSales: z.array(afterSalesSchema).default([]),
  automations: z.array(automationSchema).default([]),
  handoffs: z.array(handoffSchema).default([]),
  activities: z.array(activitySchema).default([]),
});

/** Local calendar date (YYYY-MM-DD) offset from today, used for realistic demo data. */
export function demoDate(dayOffset = 0): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + dayOffset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Local ISO-like timestamp for demo records, relative to today. */
export function demoDateTime(dayOffset: number, time: string): string {
  return `${demoDate(dayOffset)}T${time}:00`;
}

/** Short Italian date label (dd/mm) for dynamically generated demo copy. */
export function demoShortDate(dayOffset = 0): string {
  const [year, month, day] = demoDate(dayOffset).split("-");
  return `${day}/${month}/${year}`;
}

export type Supplier = z.infer<typeof supplierSchema>;
export type InventoryItem = z.infer<typeof inventorySchema>;
export type TechnicalSurvey = z.infer<typeof surveySchema>;
export type InstallationPlan = z.infer<typeof installationSchema>;
export type OfficeDocument = z.infer<typeof documentSchema>;
export type AfterSalesTicket = z.infer<typeof afterSalesSchema>;
export type AutomationRule = z.infer<typeof automationSchema>;
export type ActivityEvent = z.infer<typeof activitySchema>;
export type WorkspaceExtensions = z.infer<typeof workspaceExtensionsSchema>;

export function emptyWorkspaceExtensions(): WorkspaceExtensions {
  return {
    suppliers: [],
    inventory: [],
    surveys: [],
    installations: [],
    documents: [],
    afterSales: [],
    automations: [
      {
        id: "auto-1",
        name: "Preventivo accettato -> Rilievo Marta",
        trigger: "Stato lavoro passa ad Accettato",
        action: "Suggerisci appuntamento sopralluogo con Marta",
        assistantId: "marta",
        enabled: true,
        requiresConfirmation: true,
      },
      {
        id: "auto-2",
        name: "Fattura scaduta -> Sollecito Elena",
        trigger: "Data scadenza superata su fattura Da incassare",
        action: "Prepara bozza email di promemoria con Elena",
        assistantId: "elena",
        enabled: true,
        requiresConfirmation: true,
      },
      {
        id: "auto-3",
        name: "Posa completata -> Fattura saldo",
        trigger: "Stato lavoro passa a Posato",
        action: "Proponi bozza fattura di saldo con Elena",
        assistantId: "elena",
        enabled: true,
        requiresConfirmation: true,
      },
    ],
    handoffs: [],
    activities: [],
  };
}

export function demoWorkspaceExtensions(): WorkspaceExtensions {
  return {
    suppliers: [
      {
        id: "sup-1",
        name: "Vetreria Lariana Srl",
        category: "Vetri e Parapetti",
        contact: "Luca Ferri",
        phone: "0341 555120",
        email: "ordini@vetrerialariana.example",
        leadTimeDays: 12,
        notes: "Vetri stratificati 8+8 e box su misura.",
      },
      {
        id: "sup-2",
        name: "Profili & Infissi Nord",
        category: "Serramenti",
        contact: "Chiara Galli",
        phone: "031 555840",
        email: "commerciale@profilinord.example",
        leadTimeDays: 21,
        notes: "Serramenti PVC classe A e ferramenta antieffrazione.",
      },
    ],
    inventory: [
      {
        id: "inv-1",
        sku: "SIL-NEU-TR",
        name: "Silicone neutro antimuffa trasparente",
        category: "Consumabili posa",
        supplier: "Profili & Infissi Nord",
        quantity: 18,
        minQuantity: 10,
        unit: "pz",
      },
      {
        id: "inv-2",
        sku: "MOR-PAR-INOX",
        name: "Morsetti inox satinato per parapetti",
        category: "Ferramenta",
        supplier: "Vetreria Lariana Srl",
        quantity: 6,
        minQuantity: 8,
        unit: "pz",
      },
    ],
    surveys: [
      {
        id: "srv-1",
        jobTitle: "Box doccia su misura",
        clientName: "Laura Bianchi",
        date: demoDate(1),
        dimensions: "Nicchia 1185 × 2000 mm · fuori squadra 4 mm",
        status: "Da eseguire",
        photoRefs: "Foto bagno principale da caricare dopo sopralluogo",
        notes: "Verificare pendenza piatto doccia e posizione scarico.",
      },
      {
        id: "srv-2",
        jobTitle: "Serramenti villa Rossi",
        clientName: "Marco Rossi",
        date: demoDate(-7),
        dimensions: "8 vani confermati · L 1200×1400 / PF 1600×2200",
        status: "Verificato",
        photoRefs: "8 foto vani allegate in archivio cantiere",
        notes: "Controtelai già murati e controllati.",
      },
    ],
    installations: [
      {
        id: "ins-1",
        jobTitle: "Serramenti villa Rossi",
        clientName: "Marco Rossi",
        date: demoDate(6),
        crew: "Squadra 1 (Marco + Davide)",
        status: "Pianificata",
        notes: "Portare schiuma bassa espansione e nastri autoespandenti.",
      },
    ],
    documents: [
      {
        id: "doc-1",
        title: "Distinta rilievo Villa Rossi",
        category: "Rilievo",
        relatedTo: "Marco Rossi",
        createdAt: demoDate(-7),
        notes: "Misure verificate da Marta per 8 serramenti PVC.",
        url: "",
      },
      {
        id: "doc-2",
        title: "Offerta Parapetto terrazzo",
        category: "Preventivo PDF",
        relatedTo: "Studio Arch. Colombo",
        createdAt: demoDate(-3),
        notes: "Vetro stratificato 10+10 con profilo a pavimento.",
        url: "",
      },
    ],
    afterSales: [
      {
        id: "tic-1",
        clientName: "Paolo Riva",
        jobTitle: "Sostituzione 4 finestre",
        issue: "Verifica registrazione anta ribalta soggiorno post-posa",
        priority: "Normale",
        status: "Programmato",
        openedAt: demoDate(-3),
      },
    ],
    automations: emptyWorkspaceExtensions().automations,
    handoffs: [
      {
        id: "hof-1",
        from: "giulia",
        to: "marta",
        title: "Rilievo misure Box doccia su misura",
        context:
          "Laura Bianchi ha richiesto nicchia 1185 mm; verificare fuori squadra prima di ordinare il vetro.",
        relatedClient: "Laura Bianchi",
        relatedJob: "Box doccia su misura",
        status: "Da prendere in carico",
        createdAt: demoDateTime(0, "09:15"),
      },
      {
        id: "hof-2",
        from: "marta",
        to: "elena",
        title: "Verifica acconto Serramenti villa Rossi",
        context: `Materiali in produzione e posa fissata al ${demoShortDate(6)}; controllare la fattura saldo in scadenza.`,
        relatedClient: "Marco Rossi",
        relatedJob: "Serramenti villa Rossi",
        status: "In lavorazione",
        createdAt: demoDateTime(0, "10:30"),
      },
    ] satisfies TeamHandoff[],
    activities: [
      {
        id: "act-1",
        at: demoDateTime(0, "09:15"),
        actor: "Giulia -> Marta",
        action: "Passaggio incarico",
        detail: "Richiesto rilievo misure per Box doccia su misura (Laura Bianchi).",
      },
      {
        id: "act-2",
        at: demoDateTime(0, "10:30"),
        actor: "Marta -> Elena",
        action: "Segnalazione contabile",
        detail: "Verificare scadenza saldo Serramenti villa Rossi.",
      },
    ],
  };
}

const STORAGE_PREFIX = "ufficio_v2_ext:";

function storageKey(scopeKey: string): string {
  return `${STORAGE_PREFIX}${scopeKey}`;
}

function readRawScope(scopeKey: string): string | null {
  if (typeof window === "undefined" || !scopeKey) return null;
  try {
    return window.localStorage.getItem(storageKey(scopeKey));
  } catch {
    return null;
  }
}

function readScope(scopeKey: string): WorkspaceExtensions | null {
  const raw = readRawScope(scopeKey);
  if (!raw) return null;
  try {
    const parsed = workspaceExtensionsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Loads isolated local workspace extensions for the given office scope (`demo` or `userId`). */
export function loadWorkspaceExtensions(scopeKey: string, isDemo: boolean): WorkspaceExtensions {
  const fallback = isDemo ? demoWorkspaceExtensions() : emptyWorkspaceExtensions();
  return readScope(scopeKey) ?? fallback;
}

/**
 * Loads the workspace for an authenticated user.
 *
 * Older builds stored the workspace under the account email (or the shared
 * `personal` key). Only the email key can be safely attributed to the current
 * session, so it is migrated once to the user-id scope and then removed to
 * avoid leaving customer data in a shared browser profile.
 */
export function loadUserWorkspaceExtensions(
  userId: string,
  legacyEmail?: string,
): WorkspaceExtensions {
  const scoped = readScope(userId);
  if (scoped) return scoped;
  // If the current user's key exists but is corrupted, keep it untouched and
  // do not overwrite it with a legacy copy from a possibly different session.
  if (readRawScope(userId) !== null) return emptyWorkspaceExtensions();

  const candidates = Array.from(
    new Set(
      [legacyEmail?.trim(), legacyEmail?.trim().toLowerCase()].filter((value): value is string =>
        Boolean(value),
      ),
    ),
  );
  for (const key of candidates) {
    if (key === userId) continue;
    const legacy = readScope(key);
    if (!legacy) continue;
    if (saveWorkspaceExtensions(userId, legacy)) {
      try {
        window.localStorage.removeItem(storageKey(key));
      } catch {
        // The migrated copy is already safe; a failed cleanup is not fatal.
      }
    }
    return legacy;
  }

  return emptyWorkspaceExtensions();
}

/** Saves isolated local workspace extensions for the given office scope. */
export function saveWorkspaceExtensions(scopeKey: string, data: WorkspaceExtensions): boolean {
  if (typeof window === "undefined" || !scopeKey) return false;
  try {
    window.localStorage.setItem(storageKey(scopeKey), JSON.stringify(data));
    return true;
  } catch {
    // Ignore storage quota errors cleanly so the main app keeps running.
    return false;
  }
}
