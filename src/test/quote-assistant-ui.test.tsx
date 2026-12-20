import type { SupabaseClient } from "@supabase/supabase-js";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { QuoteAssistantPanel } from "@/components/office/QuoteAssistantPanel";
import { demoData } from "@/lib/office/demo";
import { emptyEntry, type EntryInput } from "@/lib/office/model";
import {
  analyzeQuoteDeterministic,
  analyzeQuoteAssistant,
} from "@/lib/office/quote-assistant.server";
import type { QuoteAssistantRequest } from "@/lib/office/quote-assistant";

const api = vi.hoisted(() => ({ analyzeQuoteAssistant: vi.fn() }));
const gateway = vi.hoisted(() => ({ generateChatCompletion: vi.fn() }));

vi.mock("@/lib/office.functions", () => ({ analyzeQuoteAssistant: api.analyzeQuoteAssistant }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@lovable.dev/ai-gateway", () => ({
  generateChatCompletion: gateway.generateChatCompletion,
}));

const DEMO_TEXT = `Preventivo demo - Cliente: Marco Rossi
Fornitura e posa n. 3 finestre PVC 1200x1400 mm
Posa inclusa. Totale indicato: € 1.800`;

const DEMO_REQUEST: QuoteAssistantRequest = {
  message: "Prepara il preventivo dal file allegato",
  currentDraft: { ...emptyEntry("lavori"), title: "Preventivo demo", detail: "Marco Rossi" },
  attachments: [
    {
      id: "att-1",
      name: "preventivo-demo.txt",
      size: DEMO_TEXT.length,
      type: "text/plain",
      extractedText: DEMO_TEXT,
    },
  ],
};

function fakeClient(): SupabaseClient<Database> {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: () => query,
    or: () => query,
    maybeSingle: async () => ({ data: null, error: null }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null, count: 0 }).then(resolve),
  };
  return {
    from: () => query,
    rpc: async () => ({
      data: { clients: 0, jobs: 0, quotes: 0, receivables: 0, overdue: 0, today: 0 },
      error: null,
    }),
  } as unknown as SupabaseClient<Database>;
}

const AI_JSON = {
  reply: "Ho letto il preventivo demo e calcolato le voci.",
  proposal: {
    title: "Preventivo Serramenti - Marco Rossi",
    clientName: "Marco Rossi",
    category: "Serramenti",
    subtotal: 1,
    vatRate: 22,
    vatAmount: 1,
    totalAmount: 2,
    items: [
      { description: "Finestra PVC", quantity: 3, unitPrice: 500, totalPrice: 1500, notes: "" },
      { description: "Posa", quantity: 3, unitPrice: 85, totalPrice: 255, notes: "" },
    ],
    siteNotes: "Verificare il vano.",
    missingDimensions: [],
  },
};

beforeAll(() => {
  process.env["LOVABLE_API_KEY"] = "test-key";
});

afterAll(() => {
  delete process.env["LOVABLE_API_KEY"];
});

beforeEach(() => {
  api.analyzeQuoteAssistant.mockReset();
  gateway.generateChatCompletion.mockReset();
});

describe("Demo quote upload - UI flow", () => {
  function renderPanel() {
    const onApply = vi.fn();
    const onNotice = vi.fn();
    const entry: EntryInput = { ...emptyEntry("lavori"), title: "Preventivo demo" };
    const view = render(
      <QuoteAssistantPanel entry={entry} demo={false} onApply={onApply} onNotice={onNotice} />,
    );
    return { ...view, onApply, onNotice };
  }

  it("reads a demo TXT file, sends its text to the server and shows the proposal", async () => {
    api.analyzeQuoteAssistant.mockResolvedValue({
      reply: "Ho analizzato il preventivo demo.",
      proposal: {
        title: "Preventivo demo Marco Rossi",
        clientName: "Marco Rossi",
        category: "Serramenti",
        subtotal: 1500,
        vatRate: 22,
        vatAmount: 330,
        totalAmount: 1830,
        items: [
          { description: "Finestra PVC", quantity: 3, unitPrice: 500, totalPrice: 1500, notes: "" },
        ],
        siteNotes: "",
        missingDimensions: ["Altezza vano"],
      },
      warning: null,
    });
    const { onApply } = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Assistente Preventivi AI/i }));
    const file = new File([DEMO_TEXT], "preventivo-demo.txt", { type: "text/plain" });
    // jsdom's File lacks Blob.text(); browsers implement it.
    Object.defineProperty(file, "text", { value: async () => DEMO_TEXT });
    fireEvent.change(screen.getByLabelText(/Carica file o foto/i), {
      target: { files: [file] },
    });
    expect(await screen.findByText("preventivo-demo.txt")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Richiesta all'assistente preventivi/i), {
      target: { value: "Prepara il preventivo" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i }));

    await waitFor(() => expect(api.analyzeQuoteAssistant).toHaveBeenCalledTimes(1));
    const call = api.analyzeQuoteAssistant.mock.calls[0]?.[0] as {
      data: { message: string; attachments: Array<{ extractedText?: string; name: string }> };
    };
    expect(call.data.message).toBe("Prepara il preventivo");
    expect(call.data.attachments[0]?.name).toBe("preventivo-demo.txt");
    expect(call.data.attachments[0]?.extractedText).toBe(DEMO_TEXT);

    expect(await screen.findByText("Ho analizzato il preventivo demo.")).toBeInTheDocument();
    // The test environment uses small-ICU: no thousands separator ("1830").
    expect(screen.getByText(/Totale € 1830/)).toBeInTheDocument();
    expect(screen.getByText(/Quote da verificare: Altezza vano/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Applica al preventivo/i }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0]?.[0] as EntryInput;
    expect(applied.title).toBe("Preventivo demo Marco Rossi");
    expect(applied.amount).toBe(1830);
  });

  it("rejects an empty file with a clear notice instead of sending it", async () => {
    const { onNotice } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Assistente Preventivi AI/i }));
    const empty = new File([], "vuoto.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText(/Carica file o foto/i), {
      target: { files: [empty] },
    });
    await waitFor(() => expect(onNotice).toHaveBeenCalled());
    expect(onNotice.mock.calls[0]?.[0]).toMatch(/Il file è vuoto/);
    expect(onNotice.mock.calls[0]?.[1]).toBe("error");
    expect(screen.queryByText("vuoto.txt")).not.toBeInTheDocument();
  });
});

describe("Demo quote upload - analysis engines", () => {
  it("deterministic engine extracts measures, client and listino from the demo text", () => {
    const result = analyzeQuoteDeterministic(demoData, DEMO_REQUEST);
    expect(result.proposal?.clientName).toBe("Marco Rossi");
    expect(result.proposal?.category).toBe("Serramenti");
    expect(result.proposal?.items[0]?.description).toContain("1200 × 1400");
    expect(result.proposal?.items.some((item) => item.description.includes("Posa"))).toBe(true);
    expect(result.warning).toBeNull();
  });

  it("AI path keeps model values but recomputes totals algorithmically", async () => {
    gateway.generateChatCompletion.mockResolvedValue({
      choices: [{ message: { content: JSON.stringify(AI_JSON) } }],
    });
    const result = await analyzeQuoteAssistant(fakeClient(), "user-1", DEMO_REQUEST);
    expect(result.reply).toBe(AI_JSON.reply);
    expect(result.proposal?.subtotal).toBe(1755);
    expect(result.proposal?.vatAmount).toBe(386);
    expect(result.proposal?.totalAmount).toBe(2141);
    const prompt = gateway.generateChatCompletion.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(prompt.messages[0]?.role).toBe("system");
    expect(JSON.stringify(prompt.messages[1]?.content)).toContain("preventivo-demo.txt");
    expect(JSON.stringify(prompt.messages[1]?.content)).toContain("1200x1400");
  });

  it("falls back to the deterministic engine on malformed AI output or gateway errors", async () => {
    gateway.generateChatCompletion.mockResolvedValueOnce({
      choices: [{ message: { content: "risposta non JSON" } }],
    });
    const malformed = await analyzeQuoteAssistant(fakeClient(), "user-1", DEMO_REQUEST);
    expect(malformed.reply).toMatch(/^\[Analisi assistita preventivo\]/);
    expect(malformed.proposal?.totalAmount).toBeGreaterThan(0);

    gateway.generateChatCompletion.mockRejectedValueOnce(new Error("gateway timeout"));
    const failed = await analyzeQuoteAssistant(fakeClient(), "user-1", DEMO_REQUEST);
    expect(failed.reply).toMatch(/^\[Analisi assistita preventivo\]/);
    expect(failed.proposal?.items.length).toBeGreaterThan(0);
  });
});
