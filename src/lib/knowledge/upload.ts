/** Builds a collision-proof, traversal-safe storage object file name. */
export function generateUploadFileName(id: string, sanitized: string): string {
  const safe = sanitized
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(-120);
  return `${id.slice(0, 36)}_${safe || "file"}`;
}
