import { z } from "zod";

/**
 * The company profile extends the `office_settings` record with the data a
 * real business needs on quotes and invoices (VAT number, registered address,
 * IBAN, payment terms, document notes).
 *
 * The database table `office_settings` is managed by Lovable and currently
 * exposes only `name`, `sector`, `owner_name`, `email` and `phone`. Until the
 * dedicated columns are applied through Lovable Cloud, the extended profile is
 * persisted as a reserved JSON record in `assistant_skills`, which already has
 * per-user RLS. `readOffice` removes this record from the assistants list, so
 * it never reaches the UI or the AI prompts.
 */
export const COMPANY_PROFILE_SKILL_ID = "__company_profile__";

export const connectorSchema = z.object({
  google_account: z.string().trim().max(200).default(""),
  calendar_id: z.string().trim().max(200).default(""),
  whatsapp_number: z.string().trim().max(40).default(""),
  twilio_sender: z.string().trim().max(40).default(""),
});
export type ConnectorSettings = z.infer<typeof connectorSchema>;

export const emptyConnectors = (): ConnectorSettings => ({
  google_account: "",
  calendar_id: "",
  whatsapp_number: "",
  twilio_sender: "",
});

export const companyProfileSchema = z.object({
  vat: z.string().trim().max(40).default(""),
  address: z.string().trim().max(300).default(""),
  logo: z.string().trim().max(16).default(""),
  iban: z.string().trim().max(34).default(""),
  payment_terms: z.string().trim().max(300).default(""),
  document_notes: z.string().trim().max(1000).default(""),
  connectors: connectorSchema.default(emptyConnectors()),
  onboarding_completed: z.boolean().default(false),
});
export type CompanyProfile = z.infer<typeof companyProfileSchema>;

export const emptyCompanyProfile = (): CompanyProfile => ({
  vat: "",
  address: "",
  logo: "",
  iban: "",
  payment_terms: "",
  document_notes: "",
  connectors: emptyConnectors(),
  onboarding_completed: false,
});

/** Reads the reserved profile record, falling back to safe defaults. */
export function parseCompanyProfile(raw: string | null | undefined): CompanyProfile {
  if (!raw) return emptyCompanyProfile();
  try {
    const parsed = companyProfileSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyCompanyProfile();
  } catch {
    return emptyCompanyProfile();
  }
}

/** Serializes a validated profile before it is written to the database. */
export function serializeCompanyProfile(profile: CompanyProfile): string {
  return JSON.stringify(companyProfileSchema.parse(profile));
}

export const sectorOptions = [
  {
    id: "serramenti",
    label: "Serramenti e infissi",
    description: "Finestre, porte-finestre, oscuranti e schermature solari.",
  },
  {
    id: "porte",
    label: "Porte e portoni",
    description: "Porte interne, blindate, sezionali e basculanti.",
  },
  {
    id: "box-doccia",
    label: "Box doccia e vetro",
    description: "Box doccia su misura, specchi, vetri e parapetti.",
  },
  {
    id: "carpenteria",
    label: "Carpenteria generica",
    description: "Lavorazioni metalliche, ringhiere, scale e strutture.",
  },
  {
    id: "servizi",
    label: "Servizi e installazioni",
    description: "Posa, manutenzione, assistenza e piccoli interventi.",
  },
] as const;

/** Formats an IBAN in groups of four characters for readability. */
export function formatIban(value: string): string {
  const clean = value.replace(/\s+/g, "").toUpperCase();
  return clean.replace(/(.{4})/g, "$1 ").trim();
}
