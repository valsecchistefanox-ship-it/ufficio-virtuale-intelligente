import { describe, expect, it } from "vitest";
import {
  COMPANY_PROFILE_SKILL_ID,
  companyProfileSchema,
  emptyCompanyProfile,
  formatIban,
  parseCompanyProfile,
  serializeCompanyProfile,
} from "@/lib/office/company-profile";

describe("Company profile persistence", () => {
  it("returns safe defaults for missing or invalid data", () => {
    expect(parseCompanyProfile(null)).toEqual(emptyCompanyProfile());
    expect(parseCompanyProfile("non-json")).toEqual(emptyCompanyProfile());
    expect(parseCompanyProfile(JSON.stringify({ vat: 42 }))).toEqual(emptyCompanyProfile());
    expect(parseCompanyProfile("null")).toEqual(emptyCompanyProfile());
  });

  it("merges partial payloads with defaults", () => {
    const parsed = parseCompanyProfile(
      JSON.stringify({ vat: "IT01234567890", onboarding_completed: true }),
    );
    expect(parsed.vat).toBe("IT01234567890");
    expect(parsed.onboarding_completed).toBe(true);
    expect(parsed.iban).toBe("");
    expect(parsed.connectors).toEqual(emptyCompanyProfile().connectors);
  });

  it("round-trips a complete onboarding profile", () => {
    const profile = companyProfileSchema.parse({
      vat: "IT01234567890",
      address: "Via Roma 1, Lecco",
      logo: "RS",
      iban: "IT60 X054 2811 1010 0000 0123 456",
      payment_terms: "Acconto 30% alla conferma, saldo alla consegna",
      document_notes: "Posa inclusa entro 30 km.",
      connectors: {
        google_account: "info@rossi.it",
        calendar_id: "primary",
        whatsapp_number: "+39 333 000 0000",
        twilio_sender: "UfficioRossi",
      },
      onboarding_completed: true,
    });

    const restored = parseCompanyProfile(serializeCompanyProfile(profile));
    expect(restored).toEqual(profile);
    expect(restored.onboarding_completed).toBe(true);
    expect(COMPANY_PROFILE_SKILL_ID.startsWith("__")).toBe(true);
  });

  it("rejects oversized fields during validation", () => {
    const result = companyProfileSchema.safeParse({ vat: "x".repeat(41) });
    expect(result.success).toBe(false);
  });

  it("formats IBAN in readable groups", () => {
    expect(formatIban("it60x0542811101000000123456")).toBe("IT60 X054 2811 1010 0000 0123 456");
    expect(formatIban("")).toBe("");
  });
});
