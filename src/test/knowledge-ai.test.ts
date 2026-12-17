import { afterEach, describe, expect, it } from "vitest";
import {
  ProviderUnavailableError,
  analyzeDocumentText,
  analyzeImageWithVision,
  describeProviderError,
  embedTexts,
  getProviderStatus,
  providerErrorType,
  transcribeAudioFile,
} from "@/lib/knowledge/ai.server";

const originalKey = process.env["LOVABLE_API_KEY"];

afterEach(() => {
  if (originalKey === undefined) delete process.env["LOVABLE_API_KEY"];
  else process.env["LOVABLE_API_KEY"] = originalKey;
});

describe("AI provider availability without credentials", () => {
  it("reports the provider as not configured instead of simulating AI", () => {
    delete process.env["LOVABLE_API_KEY"];
    const status = getProviderStatus();
    expect(status.aiConfigured).toBe(false);
    expect(status.message).toContain("LOVABLE_API_KEY assente");
    expect(status.visionModel).toBeTruthy();
    expect(status.embeddingModel).toBeTruthy();
    expect(status.transcriptionModel).toBeTruthy();
  });

  it("rejects AI operations with explicit unavailable errors when no key is configured", async () => {
    delete process.env["LOVABLE_API_KEY"];
    await expect(embedTexts(["testo"])).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(analyzeDocumentText("Testo documento", "Titolo")).rejects.toBeInstanceOf(
      ProviderUnavailableError,
    );
    await expect(
      analyzeImageWithVision({
        dataUrl: "data:image/png;base64,AAAA",
        prompt: "OCR",
        mode: "ocr",
      }),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(
      transcribeAudioFile(new Blob(["audio"], { type: "audio/mpeg" }), "audio.mp3"),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);

    try {
      await embedTexts(["x"]);
    } catch (error) {
      expect(providerErrorType(error)).toBe("unavailable");
      expect(describeProviderError(error)).toContain("LOVABLE_API_KEY");
    }
  });

  it("reflects a configured key without making a network call", () => {
    process.env["LOVABLE_API_KEY"] = "test-key";
    const status = getProviderStatus();
    expect(status.aiConfigured).toBe(true);
    expect(status.message).toContain("Provider AI Lovable Gateway configurato");
  });

  it("classifies unknown provider failures as failed, not unavailable", () => {
    expect(providerErrorType(new Error("timeout di rete"))).toBe("failed");
    expect(describeProviderError(new Error("timeout di rete"))).toContain("timeout di rete");
    expect(providerErrorType(new ProviderUnavailableError("manca chiave"))).toBe("unavailable");
  });
});
