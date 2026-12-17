/** Detects PostgREST/Postgres errors caused by a column missing from the schema. */
export function isMissingColumnError(error: unknown, column?: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: string;
    message?: string;
    details?: string;
  };
  const haystack = `${candidate.message ?? ""} ${candidate.details ?? ""}`.toLowerCase();
  if (!haystack) return false;
  if (column && !haystack.includes(column.toLowerCase())) return false;
  return (
    candidate.code === "42703" ||
    candidate.code === "PGRST204" ||
    haystack.includes("does not exist") ||
    haystack.includes("could not find")
  );
}

export const PROPOSAL_COLUMN_HINT =
  "La cronologia chat richiede la colonna «proposal» (migrazione 0001_office_customization). Chiedi di applicarla al database prima di usare la chat.";

/** Detects PostgREST/Postgres errors caused by a missing table or relation. */
export function isMissingRelationError(error: unknown, relation?: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: string;
    message?: string;
    details?: string;
  };
  const haystack = `${candidate.message ?? ""} ${candidate.details ?? ""}`.toLowerCase();
  if (!haystack) return false;
  if (relation && !haystack.includes(relation.toLowerCase())) return false;
  return (
    candidate.code === "42P01" ||
    candidate.code === "PGRST205" ||
    (haystack.includes("relation") && haystack.includes("does not exist")) ||
    haystack.includes("could not find the table") ||
    (haystack.includes("schema cache") && haystack.includes("table"))
  );
}
