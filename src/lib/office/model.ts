import { attachmentSchema } from "./attachments";
import { z } from "zod";
import { emptyCompanyProfile, type CompanyProfile } from "./company-profile";
import secretary from "@/office-skills/segreteria.skill.md?raw";
import sales from "@/office-skills/commerciale.skill.md?raw";
import accounting from "@/office-skills/amministrazione.skill.md?raw";
import technical from "@/office-skills/tecnica.skill.md?raw";

export const sections = [
  "panoramica",
  "impiegate",
  "clienti",
  "lavori",
  "listino",
  "agenda",
  "fatture",
  "email",
  "operazioni",
  "controllo",
  "memoria",
  "collegamenti",
  "impostazioni",
] as const;
export type Section = (typeof sections)[number];
export const kinds = ["clienti", "lavori", "listino", "agenda", "fatture", "email"] as const;
export type Kind = (typeof kinds)[number];
export const isSection = (value: string): value is Section => sections.some((s) => s === value);
export const isKind = (value: string): value is Kind => kinds.some((s) => s === value);
export const titles: Record<Section, string> = {
  panoramica: "Panoramica",
  impiegate: "Le tue impiegate",
  clienti: "Clienti",
  lavori: "Preventivi e ordini",
  listino: "Listino prezzi",
  agenda: "Agenda",
  fatture: "Fatture e incassi",
  email: "Email",
  operazioni: "Commesse, Rilievi e Posa",
  controllo: "Documenti, Report e Controllo",
  memoria: "Memoria e Knowledge Base",
  collegamenti: "Collegamenti",
  impostazioni: "Il tuo ufficio",
};
export const subtitles: Record<Section, string> = {
  panoramica: "Tutto sotto controllo, in un unico posto.",
  impiegate: "Quattro specializzazioni. Un solo ufficio, il tuo.",
  clienti: "Le persone, le informazioni, le relazioni.",
  lavori: "Dal primo preventivo alla posa finale.",
  listino: "I tuoi prodotti e i prezzi di riferimento.",
  agenda: "Sopralluoghi, pose e appuntamenti.",
  fatture: "Scadenze chiare, incassi sotto controllo.",
  email: "Prepara le risposte. Decidi tu quando inviarle.",
  operazioni: "Configuratore serramenti, rilievi, fornitori, magazzino, posa e assistenza.",
  controllo: "Archivio documentale, marginalità, automazioni, portale clienti e backup.",
  memoria:
    "Memoria condivisa tra le tue impiegate, archivio cloud di documenti, immagini, audio e video con ricerca RAG.",
  collegamenti: "I tuoi strumenti, insieme nel tuo ufficio.",
  impostazioni: "Un ufficio diverso per ogni attività.",
};
export const assistants = [
  {
    id: "sofia",
    name: "Sofia",
    role: "Segreteria",
    initials: "SO",
    color: "sage",
    icon: "calendar",
    description: "Organizzo la giornata, gli appuntamenti e le richieste dei clienti.",
    tags: ["Agenda", "Clienti", "Email"],
    skill: secretary,
  },
  {
    id: "giulia",
    name: "Giulia",
    role: "Commerciale",
    initials: "GI",
    color: "blue",
    icon: "file",
    description: "Preparo preventivi e seguo ogni lavoro, dal contatto alla conferma.",
    tags: ["Preventivi", "Ordini", "Listino"],
    skill: sales,
  },
  {
    id: "elena",
    name: "Elena",
    role: "Amministrazione",
    initials: "EL",
    color: "peach",
    icon: "wallet",
    description: "Tengo in ordine fatture, scadenze e incassi. Nessun dettaglio perso.",
    tags: ["Fatture", "Incassi", "Solleciti"],
    skill: accounting,
  },
  {
    id: "marta",
    name: "Marta",
    role: "Ufficio tecnico",
    initials: "MA",
    color: "lavender",
    icon: "ruler",
    description: "Ti aiuto con distinte materiali, rilievi e checklist di posa.",
    tags: ["Materiali", "Rilievi", "Posa"],
    skill: technical,
  },
] as const;
export type AssistantId = (typeof assistants)[number]["id"];
export const assistantSchema = z.enum(["sofia", "giulia", "elena", "marta"]);
export const entrySchema = z.object({
  attachments: z.array(attachmentSchema).max(6).optional(),
  id: z.string().uuid().optional(),
  kind: z.enum(kinds),
  title: z.string().trim().min(1, "Inserisci un nome o un titolo.").max(180),
  detail: z.string().max(500).default(""),
  amount: z.number().finite().min(0).max(999999999).default(0),
  date: z
    .string()
    .regex(/^$|^\d{4}-\d{2}-\d{2}$/)
    .default(""),
  status: z.string().max(40).default(""),
  category: z.string().max(80).default(""),
  notes: z.string().max(10000).default(""),
  phone: z.string().max(60).default(""),
  email: z.union([z.email(), z.literal("")]).default(""),
  time: z
    .string()
    .regex(/^$|^\d{2}:\d{2}$/)
    .default("09:00"),
  location: z.string().max(300).default(""),
});
export type EntryInput = z.infer<typeof entrySchema>;
export type Entry = EntryInput & { id: string };
export const statusOptions: Record<Kind, string[]> = {
  clienti: ["Attivo"],
  lavori: [
    "Preventivo",
    "Inviato",
    "Accettato",
    "Ordinato",
    "In produzione",
    "Posato",
    "Chiuso",
    "Perso",
  ],
  listino: ["Disponibile"],
  agenda: ["Da fare", "Fatto"],
  fatture: ["Da incassare", "Pagata"],
  email: ["Bozza"],
};
export function validateStatus(entry: EntryInput) {
  if (entry.status && !statusOptions[entry.kind].includes(entry.status))
    throw new Error("Stato non valido per questa sezione.");
  return entry.status || statusOptions[entry.kind][0] || "";
}
export const emptyEntry = (kind: Kind): EntryInput => ({
  kind,
  title: "",
  detail: "",
  amount: 0,
  date: "",
  status: statusOptions[kind][0] ?? "",
  category: kind === "agenda" ? "Sopralluogo" : "Serramenti",
  notes: "",
  phone: "",
  email: "",
  time: "09:00",
  location: "",
});
export const money = (n: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(n);

/** Case-insensitive search across every user-visible field of an entry. */
export function matchesEntryQuery(entry: EntryInput, query: string): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  return [
    entry.title,
    entry.detail,
    entry.notes,
    entry.category,
    entry.status,
    entry.phone,
    entry.email,
    entry.location,
    entry.date,
    entry.time,
    String(entry.amount),
    money(entry.amount),
  ]
    .join(" ")
    .toLowerCase()
    .includes(term);
}
export const dateLabel = (date: string) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString("it-IT", { day: "numeric", month: "short" })
    : "Da definire";
export const isOverdue = (entry: EntryInput, today: string) =>
  entry.kind === "fatture" && entry.status !== "Pagata" && !!entry.date && entry.date < today;
export type Summary = {
  clients: number;
  jobs: number;
  quotes: number;
  receivables: number;
  overdue: number;
  today: number;
};
export type Settings = {
  name: string;
  sector: string;
  owner_name: string;
  email: string;
  phone: string;
  profile: CompanyProfile;
};
export type OfficeData = {
  items: Record<Kind, Entry[]>;
  summary: Summary;
  skills: { assistant_id: string; content: string }[];
  settings: Settings;
  total: number;
};
export const baseSettings: Settings = {
  name: "Il mio ufficio",
  sector: "Serramenti, box doccia e parapetti",
  owner_name: "Stefano",
  email: "",
  phone: "",
  profile: emptyCompanyProfile(),
};
export const querySchema = z.object({ q: z.string().optional(), page: z.number().optional() });
export const pageNumber = (p?: number) => Math.max(1, Math.min(10000, Math.floor(p || 1)));
