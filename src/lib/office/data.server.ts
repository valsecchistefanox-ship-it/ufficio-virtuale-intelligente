import { attachmentSchema } from "./attachments";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import {
  emptyEntry,
  baseSettings,
  pageNumber,
  type Kind,
  type OfficeData,
  type Section,
  type Entry,
} from "./model";
import { COMPANY_PROFILE_SKILL_ID, parseCompanyProfile } from "./company-profile";
export const tables = {
  clienti: "clients",
  lavori: "jobs",
  listino: "price_items",
  agenda: "appointments",
  fatture: "invoices",
  email: "email_drafts",
} as const;

/** Columns searched by the list toolbar for each section. */
const searchableColumns: Record<Kind, readonly string[]> = {
  clienti: ["name", "address", "email", "phone", "notes"],
  lavori: ["title", "client_name", "category", "notes"],
  listino: ["title", "supplier", "category", "notes"],
  agenda: ["title", "client_name", "location", "notes"],
  fatture: ["title", "client_name", "notes"],
  email: ["subject", "recipient", "body"],
};

/**
 * Builds a safe `ilike` pattern for PostgREST `or` filters.
 * Characters that could break the filter grammar are collapsed to spaces.
 */
function buildSearchPattern(value: string): string | null {
  const cleaned = Array.from(value)
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code > 0x1f && code !== 0x7f ? char : " ";
    })
    .join("")
    .replace(/[,()*"'\\%_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned ? `%${cleaned}%` : null;
}
const rowSchema = z.object({
  attachments: z.array(attachmentSchema).optional(),
  id: z.string(),
  name: z.string().optional(),
  title: z.string().optional(),
  subject: z.string().optional(),
  address: z.string().optional(),
  client_name: z.string().optional(),
  supplier: z.string().optional(),
  recipient: z.string().optional(),
  amount: z.coerce.number().optional(),
  price: z.coerce.number().optional(),
  due_date: z.string().nullable().optional(),
  appointment_date: z.string().nullable().optional(),
  status: z.string().optional(),
  category: z.string().optional(),
  notes: z.string().optional(),
  body: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  appointment_time: z.string().optional(),
  location: z.string().optional(),
});
export async function readOffice(
  db: SupabaseClient<Database>,
  userId: string,
  section: Section,
  q = "",
  page = 1,
): Promise<OfficeData> {
  let total = 0;
  // Overview, operations and controllo build dashboards, alerts, backups and
  // reports from the whole archive, so they must not be limited to page 1.
  const loadAllRows =
    section === "controllo" || section === "panoramica" || section === "operazioni";
  async function read(kind: Kind): Promise<Entry[]> {
    const filter = section === kind ? q : "";
    const offset = section === kind ? (pageNumber(page) - 1) * 30 : 0;
    const pageSize = loadAllRows ? 500 : 30;
    const rows: Entry[] = [];
    while (true) {
      const from = offset + rows.length;
      let query = db
        .from(tables[kind])
        .select("*", { count: "exact" })
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + pageSize - 1);
      if (filter) {
        const pattern = buildSearchPattern(filter);
        if (pattern) {
          query = query.or(
            searchableColumns[kind].map((column) => `${column}.ilike.${pattern}`).join(","),
          );
        }
      }
      const response = await query;
      if (response.error) throw response.error;
      const count = response.count ?? null;
      if (section === kind) total = count ?? 0;
      const data = response.data ?? [];
      for (const raw of data) {
        const r = rowSchema.parse(raw);
        rows.push({
          ...emptyEntry(kind),
          id: r.id,
          ...(r.attachments ? { attachments: r.attachments } : {}),
          title: r.name ?? r.title ?? r.subject ?? "",
          detail: r.address ?? r.client_name ?? r.supplier ?? r.recipient ?? "",
          amount: r.amount ?? r.price ?? 0,
          date: r.due_date ?? r.appointment_date ?? "",
          status: r.status ?? emptyEntry(kind).status,
          category: r.category ?? "",
          notes: r.notes ?? r.body ?? "",
          phone: r.phone ?? "",
          email: r.email ?? "",
          time: r.appointment_time ?? "09:00",
          location: r.location ?? "",
        });
      }
      if (!data.length) break;
      if (loadAllRows) {
        if (data.length < pageSize || (count !== null && from + data.length >= count)) break;
      } else if (rows.length >= 30 || (count !== null && from + data.length >= count)) {
        break;
      }
    }
    return rows;
  }
  const [clienti, lavori, listino, agenda, fatture, email, summary, skills, settings] =
    await Promise.all([
      read("clienti"),
      read("lavori"),
      read("listino"),
      read("agenda"),
      read("fatture"),
      read("email"),
      db.rpc("office_summary"),
      db.from("assistant_skills").select("assistant_id,content").eq("user_id", userId),
      db
        .from("office_settings")
        .select("name,sector,owner_name,email,phone")
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
  if (summary.error) throw summary.error;
  if (skills.error) throw skills.error;
  if (settings.error) throw settings.error;

  const allSkills = skills.data ?? [];
  const profileRecord = allSkills.find((skill) => skill.assistant_id === COMPANY_PROFILE_SKILL_ID);
  const assistantSkills = allSkills.filter(
    (skill) => skill.assistant_id !== COMPANY_PROFILE_SKILL_ID,
  );
  const coreSettings = settings.data ?? { ...baseSettings, owner_name: "" };
  return {
    items: { clienti, lavori, listino, agenda, fatture, email },
    summary: z
      .object({
        clients: z.number(),
        jobs: z.number(),
        quotes: z.number(),
        receivables: z.number(),
        overdue: z.number(),
        today: z.number(),
      })
      .parse(summary.data),
    skills: assistantSkills,
    settings: {
      ...coreSettings,
      profile: parseCompanyProfile(profileRecord?.content),
    },
    total,
  };
}
