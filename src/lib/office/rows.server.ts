import type { Database } from "@/integrations/supabase/types";
import { validateStatus, type EntryInput } from "./model";

type Insert<Name extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][Name]["Insert"];

/** Builds validated Supabase rows from a form entry. Shared by save and restore. */
export function clientRow(userId: string, entry: EntryInput): Insert<"clients"> {
  return {
    user_id: userId,
    name: entry.title,
    address: entry.detail,
    phone: entry.phone,
    email: entry.email,
    notes: entry.notes,
  };
}

export function jobRow(userId: string, entry: EntryInput): Insert<"jobs"> {
  return {
    attachments: entry.attachments ?? [],
    user_id: userId,
    title: entry.title,
    client_name: entry.detail,
    category: entry.category,
    status: validateStatus(entry),
    amount: entry.amount,
    due_date: entry.date || null,
    notes: entry.notes,
  };
}

export function priceRow(userId: string, entry: EntryInput): Insert<"price_items"> {
  return {
    user_id: userId,
    title: entry.title,
    supplier: entry.detail,
    category: entry.category,
    price: entry.amount,
    notes: entry.notes,
  };
}

export function appointmentRow(userId: string, entry: EntryInput): Insert<"appointments"> {
  if (!entry.date) throw new Error("Scegli la data dell’appuntamento.");
  return {
    user_id: userId,
    title: entry.title,
    client_name: entry.detail,
    category: entry.category,
    status: validateStatus(entry),
    appointment_date: entry.date,
    appointment_time: entry.time,
    location: entry.location,
    notes: entry.notes,
  };
}

export function invoiceRow(userId: string, entry: EntryInput): Insert<"invoices"> {
  return {
    user_id: userId,
    title: entry.title,
    client_name: entry.detail,
    status: validateStatus(entry),
    amount: entry.amount,
    due_date: entry.date || null,
    notes: entry.notes,
  };
}

export function emailRow(userId: string, entry: EntryInput): Insert<"email_drafts"> {
  return {
    user_id: userId,
    subject: entry.title,
    recipient: entry.detail,
    body: entry.notes,
  };
}
