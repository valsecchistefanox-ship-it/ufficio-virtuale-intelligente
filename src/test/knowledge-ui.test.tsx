import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KnowledgeSection } from "@/components/office/KnowledgeSection";
import { demoData } from "@/lib/office/demo";
import type { KnowledgeOverview } from "@/lib/knowledge/model";

const api = vi.hoisted(() => ({
  getKnowledgeOverview: vi.fn(),
  saveMemory: vi.fn(),
  forgetMemory: vi.fn(),
  resolveMemoryStatus: vi.fn(),
  searchKnowledge: vi.fn(),
  createKnowledgeUpload: vi.fn(),
  processKnowledgeDocument: vi.fn(),
  uploadKnowledgeVideoFrame: vi.fn(),
  getKnowledgeDownloadUrl: vi.fn(),
  deleteKnowledgeDocument: vi.fn(),
  updateKnowledgeDocument: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        uploadToSignedUrl: vi.fn(async () => ({ error: null })),
      }),
    },
  },
}));

vi.mock("@/lib/knowledge.functions", () => api);

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

const NOW = "2026-12-17T10:00:00.000Z";

function overview(): KnowledgeOverview {
  return {
    memories: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        user_id: "user-1",
        scope: "workspace",
        assistant_id: null,
        memory_type: "preference",
        title: "Preferenze cliente Rossi",
        content: "Il cliente preferisce vetro satinato.",
        source_type: "verified",
        source_ref: {},
        confidence: 0.9,
        status: "active",
        fingerprint: "fp",
        version: 1,
        supersedes_id: null,
        conflict_group: null,
        client_id: null,
        job_id: null,
        source_document_id: null,
        created_at: NOW,
        updated_at: NOW,
        deleted_at: null,
      },
    ],
    documents: [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        user_id: "user-1",
        title: "Preventivo Rossi",
        file_name: "preventivo-rossi.txt",
        sanitized_name: "preventivo-rossi.txt",
        mime_type: "text/plain",
        detected_mime: "text/plain",
        media_type: "document",
        size_bytes: 1200,
        sha256: "abc123def4567890",
        storage_path: "user-1/doc/preventivo-rossi.txt",
        status: "ready",
        processing_stage: "completato",
        progress: 100,
        error_message: null,
        extracted_text: "Finestra in PVC 1200 x 1500 mm",
        extracted_metadata: { warnings: ["Embedding AI non creati: LOVABLE_API_KEY assente."] },
        client_id: null,
        job_id: null,
        assistant_id: null,
        analysis_mode: "auto",
        parent_document_id: null,
        frame_timestamp_seconds: null,
        embedding_status: "unavailable",
        indexed_at: NOW,
        attempts: 1,
        created_at: NOW,
        updated_at: NOW,
        deleted_at: null,
      },
    ],
    jobs: [
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        user_id: "user-1",
        document_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        job_type: "process_document",
        status: "completed",
        progress: 100,
        attempts: 1,
        max_attempts: 3,
        payload: {},
        result: {},
        error_message: null,
        next_attempt_at: null,
        started_at: NOW,
        completed_at: NOW,
        created_at: NOW,
        updated_at: NOW,
      },
    ],
    analyses: [],
    counts: {
      memories: 1,
      documents: 1,
      images: 0,
      audio: 0,
      video: 0,
      processing: 0,
      failed: 0,
      indexedChunks: 3,
    },
    provider: {
      aiConfigured: false,
      chatModel: "openai/gpt-6-astra",
      visionModel: "google/gemini-3.8-flash",
      embeddingModel: "openai/text-embedding-3-small",
      transcriptionModel: "google/gemini-3.5-transcribe",
      message: "Provider AI non configurato in questo ambiente (LOVABLE_API_KEY assente).",
    },
  };
}

function renderSection(demo: boolean, onNotice = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <KnowledgeSection demo={demo} office={demoData} onNotice={onNotice} />
    </QueryClientProvider>,
  );
}

describe("Memory & Knowledge Base UI", () => {
  it("renders an honest demo state without fake upload or save controls", () => {
    renderSection(true);
    expect(screen.getByText(/Memoria e Knowledge Base/i)).toBeInTheDocument();
    expect(screen.getByText(/dati sono salvati su Lovable Cloud/i)).toBeInTheDocument();
    expect(screen.getByText(/Nella demo non vengono simulati caricamenti/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Scegli file/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Salva memoria/i })).not.toBeInTheDocument();
  });

  it("shows memory CRUD, document status, search citations and warnings when authenticated", async () => {
    api.getKnowledgeOverview.mockResolvedValue(overview());
    api.saveMemory.mockResolvedValue({
      memory: overview().memories[0],
      duplicate: false,
      conflict: false,
    });
    api.searchKnowledge.mockResolvedValue({
      hits: [
        {
          type: "chunk",
          id: "chunk-1",
          documentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          title: "Preventivo Rossi",
          snippet: "Finestra in PVC 1200 x 1500 mm",
          score: 0.82,
          provenance: "Documento · frammento 1",
          createdAt: NOW,
        },
      ],
      mode: "keyword",
      embeddingUsed: false,
      warning: "Embedding AI non configurati: ricerca testuale locale.",
    });
    const onNotice = vi.fn();
    renderSection(false, onNotice);

    expect(await screen.findByText("Preferenze cliente Rossi")).toBeInTheDocument();
    expect(screen.getByText(/LOVABLE_API_KEY assente/i)).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();

    // Create memory via the form.
    fireEvent.change(screen.getByLabelText(/Titolo/i), {
      target: { value: "Nuova procedura" },
    });
    fireEvent.change(screen.getByLabelText(/Contenuto/i), {
      target: { value: "Controllare sempre le misure prima del preventivo." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salva memoria/i }));
    await waitFor(() => expect(api.saveMemory).toHaveBeenCalledTimes(1));
    const savedPayload = api.saveMemory.mock.calls[0]?.[0]?.data as Record<string, unknown>;
    expect(savedPayload["title"]).toBe("Nuova procedura");
    expect(savedPayload["scope"]).toBe("workspace");

    // Documents tab shows media status, warnings and OCR/unavailable analysis state.
    fireEvent.click(screen.getByRole("tab", { name: /Documenti e media/i }));
    expect(await screen.findByText("Preventivo Rossi")).toBeInTheDocument();
    expect(screen.getByText(/Embedding AI non creati/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Scegli file/i })).toBeInTheDocument();
    expect(screen.getByText(/Stato indice|Frammenti indicizzati/i)).toBeTruthy();

    // RAG search renders citations with [Fonte N].
    fireEvent.click(screen.getByRole("tab", { name: /Ricerca RAG/i }));
    fireEvent.change(screen.getByLabelText(/Domanda per la ricerca RAG/i), {
      target: { value: "finestra PVC" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Cerca$/ }));
    await waitFor(() => expect(api.searchKnowledge).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/\[Fonte 1\] Preventivo Rossi/i)).toBeInTheDocument();
    expect(screen.getByText(/Modalità: testuale locale/i)).toBeInTheDocument();
  });

  it("shows the setup hint when the cloud migration is missing", async () => {
    api.getKnowledgeOverview.mockRejectedValue(
      new Error("Archivio Memoria e Knowledge Base non ancora inizializzato in Lovable Cloud."),
    );
    renderSection(false);
    expect(
      await screen.findByText(/non ancora inizializzato in Lovable Cloud/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Riprova/i })).toBeInTheDocument();
  });
});
