import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isMissingColumnError, PROPOSAL_COLUMN_HINT } from "@/lib/office/db-errors";

const MIGRATION = resolve(process.cwd(), "drizzle/migrations/0001_office_customization.sql");
const TYPES = resolve(process.cwd(), "src/integrations/supabase/types.ts");

describe("Chat schema compatibility", () => {
  it("keeps the proposal column in the migration and generated types", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    expect(sql).toContain("ADD COLUMN proposal jsonb");
    const types = readFileSync(TYPES, "utf8");
    expect(types).toContain("proposal: Json | null");
  });

  it("recognizes a missing proposal column without masking other errors", () => {
    expect(
      isMissingColumnError(
        {
          code: "PGRST204",
          message: "Could not find the 'proposal' column of 'office_messages'",
        },
        "proposal",
      ),
    ).toBe(true);
    expect(
      isMissingColumnError(
        {
          code: "PGRST204",
          message: "Could not find the 'url' column of 'documents'",
        },
        "proposal",
      ),
    ).toBe(false);
    expect(isMissingColumnError(null)).toBe(false);
    expect(PROPOSAL_COLUMN_HINT).toContain("proposal");
  });
});
