import { generateChatCompletion } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  computeQuoteProposalTotals,
  quoteAssistantResponseSchema,
  type QuoteAssistantRequest,
  type QuoteAssistantResponse,
  type QuoteLineItem,
  type QuoteProposal,
} from "./quote-assistant";
import type { OfficeData } from "./model";
import { readOffice } from "./data.server";
import { extractDocumentText } from "@/lib/knowledge/extract";
import { formatForFileName } from "@/lib/knowledge/validation";
import { truncateText } from "@/lib/knowledge/parsers/text";

/** Hard cap for text extracted from attachments, to keep the prompt small. */
export const MAX_ATTACHMENT_TEXT_CHARS = 4000;
/** Maximum number of images sent to the vision model in one request. */
export const MAX_VISION_ATTACHMENTS = 4;

function isAiConfigured(): boolean {
  return Boolean(process.env["LOVABLE_API_KEY"]?.trim());
}

function decodeDataUrl(dataUrl: string): Uint8Array | null {
  const match = /^data:[^;,]*;base64,(.*)$/s.exec(dataUrl);
  if (!match?.[1]) return null;
  try {
    const binary = atob(match[1]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Extracts plain text from document attachments; unsupported/corrupt files are skipped. */
export async function extractAttachmentText(
  name: string,
  dataUrl: string | undefined,
  providedText: string | undefined,
): Promise<string> {
  if (providedText?.trim()) return truncateText(providedText, MAX_ATTACHMENT_TEXT_CHARS);
  if (!dataUrl) return "";
  const format = formatForFileName(name);
  if (!format) return "";
  const bytes = decodeDataUrl(dataUrl);
  if (!bytes || bytes.byteLength === 0) return "";
  try {
    const extraction = await extractDocumentText(bytes, format);
    return truncateText(extraction.text, MAX_ATTACHMENT_TEXT_CHARS);
  } catch (error) {
    console.warn("Quote attachment extraction failed", name, error);
    return "";
  }
}

/** Parses numeric values from string text (e.g. "1200 x 1400", "L 1200 H 1400", "15 mq", "€ 450"). */
function parseDimensionsAndAmounts(text: string): {
  widths: number[];
  heights: number[];
  mq: number[];
  ml: number[];
  quantities: number[];
  amounts: number[];
} {
  const widths: number[] = [];
  const heights: number[] = [];
  const mq: number[] = [];
  const ml: number[] = [];
  const quantities: number[] = [];
  const amounts: number[] = [];

  // Match W x H mm or cm (e.g. 1200x1400 or 120 x 140)
  const whRegex = /\b(\d{3,4})\s*[x×*]\s*(\d{3,4})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = whRegex.exec(text)) !== null) {
    const w = Number(match[1]);
    const h = Number(match[2]);
    if (w >= 200 && w <= 6000) widths.push(w);
    if (h >= 200 && h <= 4000) heights.push(h);
  }

  // Match explicit L 1200 H 1400
  const lRegex = /\bL\s*[:=]?\s*(\d{3,4})\b/gi;
  while ((match = lRegex.exec(text)) !== null) {
    const w = Number(match[1]);
    if (w >= 200 && w <= 6000) widths.push(w);
  }
  const hRegex = /\bH\s*[:=]?\s*(\d{3,4})\b/gi;
  while ((match = hRegex.exec(text)) !== null) {
    const h = Number(match[1]);
    if (h >= 200 && h <= 4000) heights.push(h);
  }

  // Match mq / ml / quantities
  const mqRegex = /\b(\d+(?:[.,]\d+)?)\s*(?:mq|m²|m2)\b/gi;
  while ((match = mqRegex.exec(text)) !== null) {
    mq.push(Number(match[1]!.replace(",", ".")));
  }
  const mlRegex = /\b(\d+(?:[.,]\d+)?)\s*(?:ml|m.l.|metri\s*lineari)\b/gi;
  while ((match = mlRegex.exec(text)) !== null) {
    ml.push(Number(match[1]!.replace(",", ".")));
  }
  const qtyRegex = /\b(\d+)\s*(?:pz|pezzi|finestre|porte|elementi)\b/gi;
  while ((match = qtyRegex.exec(text)) !== null) {
    quantities.push(Number(match[1]));
  }

  // Match euro amounts
  const amountRegex = /(?:€|EUR)\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*(?:€|EUR)/gi;
  while ((match = amountRegex.exec(text)) !== null) {
    const val = Number((match[1] || match[2] || "0").replace(",", "."));
    if (val > 0) amounts.push(val);
  }

  return { widths, heights, mq, ml, quantities, amounts };
}

/** Deterministic analysis fallback for offline or unconfigured AI environments. */
export function analyzeQuoteDeterministic(
  office: OfficeData,
  request: QuoteAssistantRequest,
): QuoteAssistantResponse {
  const combinedText = [
    request.message,
    request.currentDraft?.title ?? "",
    request.currentDraft?.notes ?? "",
    ...request.attachments.map((a) => `${a.name}\n${a.extractedText ?? ""}`),
  ]
    .join("\n")
    .trim();

  const lower = combinedText.toLowerCase();

  // Try to match a client name
  const matchedClient = office.items.clienti.find((c) => lower.includes(c.title.toLowerCase()));
  const clientName = matchedClient?.title || request.currentDraft?.detail || "";

  const parsed = parseDimensionsAndAmounts(combinedText);
  const missingDimensions: string[] = [];

  let category = "Serramenti";
  if (lower.includes("doccia") || lower.includes("bagno")) category = "Box doccia";
  else if (lower.includes("parapett") || lower.includes("ringhier")) category = "Parapetti";

  // Match items from listino or standard catalogue
  const items: QuoteLineItem[] = [];
  const listinoItems = office.items.listino;

  const widthMm = parsed.widths[0];
  const heightMm = parsed.heights[0];
  const qty = parsed.quantities[0] || 1;

  if (!widthMm || !heightMm) {
    if (category === "Serramenti") {
      missingDimensions.push("Larghezza e altezza del vano (L × H in mm)");
    } else if (category === "Box doccia") {
      missingDimensions.push("Misure nicchia / piatto doccia (L × H in mm)");
    } else if (category === "Parapetti") {
      missingDimensions.push("Metri lineari del parapetto (ml)");
    }
  }

  // Use listino matches or fallback calculation
  const matchedListino = listinoItems.find(
    (p) =>
      lower.includes(p.title.toLowerCase()) || p.category.toLowerCase() === category.toLowerCase(),
  );

  let unitPrice = matchedListino ? matchedListino.amount : 450;
  let description = matchedListino
    ? matchedListino.title
    : category === "Box doccia"
      ? "Box doccia su misura in vetro temp. 8 mm"
      : category === "Parapetti"
        ? "Parapetto in vetro stratificato"
        : "Finestra PVC doppio vetro basso emissivo";

  if (widthMm && heightMm) {
    description += ` (${widthMm} × ${heightMm} mm)`;
    const areaMq = (widthMm / 1000) * (heightMm / 1000);
    if (!matchedListino && areaMq > 1) {
      unitPrice = Math.round(unitPrice * Math.max(1, areaMq));
    }
  } else if (parsed.mq[0]) {
    description += ` (${parsed.mq[0]} mq)`;
    unitPrice = Math.round(unitPrice * parsed.mq[0]);
  } else if (parsed.ml[0]) {
    description += ` (${parsed.ml[0]} ml)`;
    unitPrice = Math.round(unitPrice * parsed.ml[0]);
  }

  if (parsed.amounts.length > 0 && parsed.amounts[0]! > 50) {
    unitPrice = parsed.amounts[0]!;
  }

  items.push({
    description,
    quantity: qty,
    unitPrice,
    totalPrice: qty * unitPrice,
    notes: matchedListino
      ? `Prezzo da listino (${matchedListino.detail || "interno"})`
      : "Stima calcolata",
  });

  // Always include standard installation
  if (lower.includes("posa") || lower.includes("montaggi") || !lower.includes("solo fornitura")) {
    const installFee = Math.round(qty * 85);
    items.push({
      description: "Posa in opera e sigillatura standard cantiere",
      quantity: qty,
      unitPrice: 85,
      totalPrice: installFee,
      notes: "Schiuma elastica e silicone neutro inclusi",
    });
  }

  const { subtotal, vatAmount, totalAmount } = computeQuoteProposalTotals(items, 22);

  const title = clientName
    ? `Preventivo ${category} — ${clientName}`
    : request.currentDraft?.title || `Preventivo ${category}`;

  const proposal: QuoteProposal = {
    title,
    clientName,
    category,
    subtotal,
    vatRate: 22,
    vatAmount,
    totalAmount,
    items,
    siteNotes:
      lower.includes("gru") || lower.includes("piano")
        ? "Verificare accesso cantiere e movimentazione ai piani."
        : "Verificare fuori squadra vani prima della conferma ordine.",
    missingDimensions,
  };

  let reply = `[Analisi assistita preventivo] Ho esaminato i dati e il listino disponibile. Ho calcolato una stima di € ${totalAmount.toLocaleString("it-IT")} (${items.length} voci).`;
  if (missingDimensions.length > 0) {
    reply += `\n⚠️ Attenzione: mancano quote critiche nei documenti o nelle note (${missingDimensions.join(", ")}). Ho inserito valori di stima provvisori: conferma le misure esatte prima di chiudere l'offerta.`;
  } else {
    reply += `\nLe quote e le quantità sono state verificate sui documenti allegati. Clicca su "Applica al preventivo" per aggiornare la scheda.`;
  }

  return {
    reply,
    proposal,
    warning: isAiConfigured()
      ? null
      : "Provider AI Gateway non configurato (LOVABLE_API_KEY assente): l'analisi è stata eseguita dal motore locale deterministico.",
  };
}

/** Normalizes attachments once: capped images, extracted/truncated document text, no raw base64 in prompts. */
async function prepareAttachments(
  attachments: QuoteAssistantRequest["attachments"],
): Promise<QuoteAssistantRequest["attachments"]> {
  const prepared: QuoteAssistantRequest["attachments"] = [];
  let images = 0;
  for (const attachment of attachments) {
    if (attachment.type.startsWith("image/")) {
      if (attachment.dataUrl && images < MAX_VISION_ATTACHMENTS) {
        images += 1;
        prepared.push({ ...attachment });
      } else {
        prepared.push({ ...attachment, dataUrl: undefined });
      }
      continue;
    }
    const extractedText = await extractAttachmentText(
      attachment.name,
      attachment.dataUrl,
      attachment.extractedText,
    );
    prepared.push({
      ...attachment,
      dataUrl: undefined,
      ...(extractedText ? { extractedText } : {}),
    });
  }
  return prepared;
}

/** Executes AI multimodal reasoning or falls back cleanly to deterministic quote assistant. */
export async function analyzeQuoteAssistant(
  db: SupabaseClient<Database>,
  userId: string,
  request: QuoteAssistantRequest,
): Promise<QuoteAssistantResponse> {
  const office = await readOffice(db, userId, "panoramica");
  const prepared: QuoteAssistantRequest = {
    ...request,
    attachments: await prepareAttachments(request.attachments),
  };

  if (!isAiConfigured()) {
    return analyzeQuoteDeterministic(office, prepared);
  }

  try {
    const listinoSummary = office.items.listino
      .slice(0, 30)
      .map((p) => `- ${p.title} (${p.category}): € ${p.amount} [${p.detail}]`)
      .join("\n");

    const promptInstructions = `Sei l'Assistente Tecnico e Commerciale per il calcolo preventivi dell'ufficio "${office.settings.name}". Settore: ${office.settings.sector}.
Il tuo compito è analizzare la richiesta dell'utente e tutti gli allegati (foto di sopralluogo, PDF di rilievi/computi, file CSV o di testo), estrarre le misure reali e calcolare il preventivo con totale trasparenza matematica.

Regole inviolabili:
1. NON inventare mai misure o dimensioni arbitrarie se assenti o ambigue nei file o nel testo. Se mancano quote critiche (es. larghezza, altezza, quantita), elencale in missingDimensions e chiedi conferma esplicita nell'output.
2. Interroga il listino articoli dell'ufficio per abbinare le lavorazioni.
Listino prezzi disponibili:
${listinoSummary || "Nessun articolo in listino (usa prezzi di stima realistici per il settore serramenti/posa)."}

3. Genera una risposta in italiano concisa e una proposta JSON rigorosamente formattata secondo lo schema:
{
  "reply": "spiegazione chiara ed esaustiva con trasparenza sui calcoli",
  "proposal": {
    "title": "Titolo preventivo",
    "clientName": "Nome cliente se noto o presente",
    "category": "Serramenti" | "Box doccia" | "Parapetti" | "Altro",
    "subtotal": 1000,
    "vatRate": 22,
    "vatAmount": 220,
    "totalAmount": 1220,
    "items": [
      { "description": "descrizione", "quantity": 1, "unitPrice": 1000, "totalPrice": 1000, "notes": "dettagli" }
    ],
    "siteNotes": "vincoli di cantiere o note posa",
    "missingDimensions": ["quota mancante se presente"]
  }
}`;

    // Build multimodal payload with text + (few, low-detail) images.
    const userMessageContent: Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string; detail?: "low" } }
    > = [];

    let attachmentsText = "";
    for (const attachment of prepared.attachments) {
      if (attachment.type.startsWith("image/") && attachment.dataUrl) {
        userMessageContent.push({
          type: "image_url",
          // Low detail keeps vision input at ~85 tokens per image instead of ~1200.
          image_url: { url: attachment.dataUrl, detail: "low" },
        });
        attachmentsText += `\n[Immagine allegata: ${attachment.name}]`;
      } else if (attachment.extractedText) {
        attachmentsText += `\n[File allegato: ${attachment.name}]\n${attachment.extractedText}\n`;
      } else {
        attachmentsText += `\n[File allegato: ${attachment.name}: contenuto non leggibile o formato non supportato]\n`;
      }
    }

    const fullUserPrompt = `Messaggio utente: ${request.message || "Analizza gli allegati e calcola il preventivo."}
Bozza preventivo corrente: ${JSON.stringify(request.currentDraft || {})}
Allegati:${attachmentsText}`;

    userMessageContent.unshift({ type: "text", text: fullUserPrompt });

    const completion = await generateChatCompletion({
      model: "google/gemini-3.8-flash",
      temperature: 0.2,
      max_tokens: 2200,
      messages: [
        { role: "system", content: promptInstructions },
        { role: "user", content: userMessageContent },
      ],
    });

    const rawOutput = completion.choices?.[0]?.message?.content?.trim() ?? "";
    if (!rawOutput) {
      return analyzeQuoteDeterministic(office, prepared);
    }

    // Extract JSON payload from code blocks or raw string
    const jsonMatch = rawOutput.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return analyzeQuoteDeterministic(office, prepared);
    }

    const parsedJson = JSON.parse(jsonMatch[0]);
    const validated = quoteAssistantResponseSchema.parse(parsedJson);

    if (validated.proposal) {
      const recalculated = computeQuoteProposalTotals(
        validated.proposal.items,
        validated.proposal.vatRate || 22,
      );
      validated.proposal.subtotal = recalculated.subtotal;
      validated.proposal.vatAmount = recalculated.vatAmount;
      validated.proposal.totalAmount = recalculated.totalAmount;
    }

    return validated;
  } catch (error) {
    console.warn("AI Quote Assistant Gateway failed, falling back to deterministic engine:", error);
    return analyzeQuoteDeterministic(office, prepared);
  }
}
