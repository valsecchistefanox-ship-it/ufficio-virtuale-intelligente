import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { readOffice, tables } from "@/lib/office/data.server";
import type { Kind } from "@/lib/office/model";
import { buildOfficeBackupPayload } from "@/lib/office/workflows";
import { emptyWorkspaceExtensions } from "@/lib/office/workspace-store";

const USER_ID = "user-1";

type QueryResult = {
  data: unknown;
  error: null;
  count?: number | null;
};

type Row = Record<string, unknown>;

function makeRows(kind: Kind, count: number): Row[] {
  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    switch (kind) {
      case "clienti":
        return { id: `c-${n}`, name: `Cliente ${n}`, address: "", phone: "", email: "", notes: "" };
      case "lavori":
        return {
          id: `l-${n}`,
          title: `Lavoro ${n}`,
          client_name: "",
          category: "Serramenti",
          status: "Preventivo",
          amount: 100,
          due_date: null,
          notes: "",
        };
      case "listino":
        return {
          id: `p-${n}`,
          title: `Prezzo ${n}`,
          supplier: "",
          category: "Serramenti",
          price: 100,
          notes: "",
        };
      case "agenda":
        return {
          id: `a-${n}`,
          title: `Appuntamento ${n}`,
          client_name: "",
          category: "Sopralluogo",
          status: "Da fare",
          appointment_date: "2026-12-15",
          appointment_time: "09:00",
          location: "",
          notes: "",
        };
      case "fatture":
        return {
          id: `f-${n}`,
          title: `Fattura ${n}`,
          client_name: "",
          status: "Da incassare",
          amount: 100,
          due_date: "2026-12-15",
          notes: "",
        };
      case "email":
        return { id: `e-${n}`, subject: `Bozza ${n}`, recipient: "", body: "" };
    }
  });
}

class FakeQuery implements PromiseLike<QueryResult> {
  private from: number | null = null;
  private to: number | null = null;
  private countExact = false;

  constructor(
    private readonly db: FakeDb,
    private readonly table: string,
  ) {}

  select(_columns: string, options?: { count?: string }) {
    this.countExact = options?.count === "exact";
    return this;
  }

  eq(_column: string, _value: unknown) {
    return this;
  }

  order(_column: string, _options?: unknown) {
    return this;
  }

  range(from: number, to: number) {
    this.from = from;
    this.to = to;
    return this;
  }

  or(_filter: string) {
    return this;
  }

  maybeSingle(): Promise<QueryResult> {
    return Promise.resolve(
      this.db.execute(this.table, {
        from: this.from,
        to: this.to,
        countExact: this.countExact,
        maybeSingle: true,
      }),
    );
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(
      this.db.execute(this.table, {
        from: this.from,
        to: this.to,
        countExact: this.countExact,
        maybeSingle: false,
      }),
    ).then(onfulfilled, onrejected);
  }
}

class FakeDb {
  private readonly records: Record<string, Row[]>;
  private readonly skillsRows: Row[];
  private readonly settingsRow: Row | null;

  constructor(
    counts: Partial<Record<Kind, number>>,
    extras: { skills?: Row[]; settings?: Row | null } = {},
  ) {
    this.records = {};
    for (const kind of Object.keys(tables) as Kind[]) {
      this.records[tables[kind]] = makeRows(kind, counts[kind] ?? 0);
    }
    this.skillsRows = extras.skills ?? [];
    this.settingsRow = extras.settings ?? null;
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }

  rpc(_name: string) {
    return Promise.resolve({
      data: {
        clients: 0,
        jobs: 0,
        quotes: 0,
        receivables: 0,
        overdue: 0,
        today: 0,
      },
      error: null,
    });
  }

  execute(
    table: string,
    options: {
      from: number | null;
      to: number | null;
      countExact: boolean;
      maybeSingle: boolean;
    },
  ): QueryResult {
    if (table === "office_settings") {
      return { data: options.maybeSingle ? this.settingsRow : [], error: null };
    }
    if (table === "assistant_skills") {
      return { data: this.skillsRows, error: null };
    }
    const rows = this.records[table] ?? [];
    const from = options.from ?? 0;
    const to = options.to ?? rows.length - 1;
    return {
      data: rows.slice(from, to + 1),
      error: null,
      count: options.countExact ? rows.length : null,
    };
  }
}

function fakeClient(
  counts: Partial<Record<Kind, number>>,
  extras: { skills?: Row[]; settings?: Row | null } = {},
): SupabaseClient<Database> {
  return new FakeDb(counts, extras) as unknown as SupabaseClient<Database>;
}

describe("Office data loading", () => {
  const counts: Partial<Record<Kind, number>> = {
    clienti: 520,
    lavori: 35,
    listino: 40,
    agenda: 32,
    fatture: 31,
    email: 30,
  };

  it("loads every row for controllo so backups and exports are complete", async () => {
    const office = await readOffice(fakeClient(counts), USER_ID, "controllo");

    expect(office.items.clienti).toHaveLength(520);
    expect(office.items.lavori).toHaveLength(35);
    expect(office.items.listino).toHaveLength(40);
    expect(office.items.agenda).toHaveLength(32);
    expect(office.items.fatture).toHaveLength(31);
    expect(office.items.email).toHaveLength(30);

    const backup = JSON.parse(buildOfficeBackupPayload(office, emptyWorkspaceExtensions())) as {
      items: Record<Kind, unknown[]>;
    };
    expect(backup.items.clienti).toHaveLength(520);
    expect(backup.items.lavori).toHaveLength(35);
  });

  it("loads every row for overview and operations alerts and pipeline", async () => {
    const db = fakeClient(counts);
    for (const section of ["panoramica", "operazioni"] as const) {
      const office = await readOffice(db, USER_ID, section);
      expect(office.items.clienti).toHaveLength(520);
      expect(office.items.fatture).toHaveLength(31);
      expect(office.items.agenda).toHaveLength(32);
    }
  });

  it("loads the company profile from its reserved record without exposing it as a skill", async () => {
    const profile = {
      vat: "IT01234567890",
      address: "Via Roma 1, Lecco",
      logo: "RS",
      iban: "IT60X0542811101000000123456",
      payment_terms: "30% acconto, saldo alla consegna",
      document_notes: "Posa inclusa",
      connectors: {
        google_account: "info@rossi.it",
        calendar_id: "",
        whatsapp_number: "",
        twilio_sender: "",
      },
      onboarding_completed: true,
    };
    const db = fakeClient(counts, {
      settings: {
        name: "Rossi Serramenti S.r.l.",
        sector: "Serramenti e infissi",
        owner_name: "Marco Rossi",
        email: "info@rossi.it",
        phone: "+39 333 000 0000",
      },
      skills: [
        { assistant_id: "__company_profile__", content: JSON.stringify(profile) },
        {
          assistant_id: "__office_handoffs__",
          content: JSON.stringify({ version: 1, handoffs: [] }),
        },
        {
          assistant_id: "__office_extensions__",
          content: JSON.stringify({ version: 1, revision: 2, updatedAt: "2026-12-19" }),
        },
        { assistant_id: "sofia", content: "Istruzioni di segreteria" },
      ],
    });
    const office = await readOffice(db, USER_ID, "panoramica");

    expect(office.settings.name).toBe("Rossi Serramenti S.r.l.");
    expect(office.settings.profile.vat).toBe("IT01234567890");
    expect(office.settings.profile.iban).toBe("IT60X0542811101000000123456");
    expect(office.settings.profile.onboarding_completed).toBe(true);
    expect(office.settings.profile.connectors.google_account).toBe("info@rossi.it");
    expect(office.skills).toEqual([{ assistant_id: "sofia", content: "Istruzioni di segreteria" }]);
  });

  it("keeps 30-row pagination for regular list sections", async () => {
    const db = fakeClient({ clienti: 45, lavori: 45 });

    const page1 = await readOffice(db, USER_ID, "clienti", "", 1);
    expect(page1.items.clienti).toHaveLength(30);
    expect(page1.items.lavori).toHaveLength(30);
    expect(page1.total).toBe(45);

    const page2 = await readOffice(db, USER_ID, "clienti", "", 2);
    expect(page2.items.clienti).toHaveLength(15);
    expect(page2.total).toBe(45);
  });
});
