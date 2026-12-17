import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Brain,
  Check,
  Database,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  createKnowledgeUpload,
  deleteKnowledgeDocument,
  forgetMemory,
  getKnowledgeDownloadUrl,
  getKnowledgeOverview,
  processKnowledgeDocument,
  resolveMemoryStatus,
  saveMemory,
  searchKnowledge,
  updateKnowledgeDocument,
  uploadKnowledgeVideoFrame,
} from "@/lib/knowledge.functions";
import {
  KNOWLEDGE_BUCKET,
  documentStatusLabels,
  jobStatusLabels,
  mediaTypeLabels,
  memoryStatusLabels,
  memoryTypeLabels,
  memoryTypes,
  scopeLabels,
  sourceLabels,
  type KnowledgeDocument,
  type KnowledgeSearchHit,
  type MemoryRecord,
  type ProviderStatus,
} from "@/lib/knowledge/model";
import { MAX_FILES_PER_UPLOAD, formatForFileName, maxBytesFor } from "@/lib/knowledge/validation";
import { extractVideoFrames, probeVideoFile } from "@/lib/knowledge/video-frames";
import { assistants, type OfficeData } from "@/lib/office/model";

type Tab = "memories" | "documents" | "search" | "jobs";

interface QueueItem {
  id: string;
  name: string;
  size: number;
  status: "uploading" | "processing" | "ready" | "error";
  progress: number;
  message: string;
  documentId?: string;
  warnings: string[];
}

interface SearchState {
  query: string;
  scope: "all" | "memory" | "documents";
  assistantId: string;
  loading: boolean;
  error: string | null;
  warning: string | null;
  mode: "semantic" | "keyword" | null;
  hits: KnowledgeSearchHit[];
}

const MEMORY_FORM_DEFAULT = {
  title: "",
  content: "",
  scope: "workspace" as MemoryRecord["scope"],
  assistantId: "",
  memoryType: "semantic" as MemoryRecord["memory_type"],
  sourceType: "user_declared" as MemoryRecord["source_type"],
  confidence: 0.9,
  clientId: "",
  jobId: "",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("it-IT", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Operazione non riuscita. Riprova.";
}

function statusTone(status: KnowledgeDocument["status"]): string {
  if (status === "ready") return "green";
  if (status === "processing" || status === "uploaded") return "blue";
  if (status === "failed" || status === "unsupported") return "red";
  return "neutral";
}

function ProviderNotice({ provider }: { provider: ProviderStatus }) {
  return (
    <div className={`notice${provider.aiConfigured ? "" : " notice-warning"}`} role="status">
      {provider.aiConfigured ? <Check size={17} /> : <AlertTriangle size={17} />}
      <span>
        {provider.message}
        {provider.aiConfigured && (
          <>
            {" "}
            Modelli: vision <code>{provider.visionModel}</code>, embedding{" "}
            <code>{provider.embeddingModel}</code>, trascrizione{" "}
            <code>{provider.transcriptionModel}</code>.
          </>
        )}
      </span>
    </div>
  );
}

export function KnowledgeSection({
  demo,
  office,
  onNotice,
}: {
  demo: boolean;
  office: OfficeData;
  onNotice: (text: string, tone?: "success" | "error") => void;
}) {
  const queryClient = useQueryClient();
  const overviewFn = useServerFn(getKnowledgeOverview);
  const saveMemoryFn = useServerFn(saveMemory);
  const forgetMemoryFn = useServerFn(forgetMemory);
  const resolveMemoryFn = useServerFn(resolveMemoryStatus);
  const searchFn = useServerFn(searchKnowledge);
  const createUploadFn = useServerFn(createKnowledgeUpload);
  const processDocumentFn = useServerFn(processKnowledgeDocument);
  const uploadFrameFn = useServerFn(uploadKnowledgeVideoFrame);
  const downloadUrlFn = useServerFn(getKnowledgeDownloadUrl);
  const deleteDocumentFn = useServerFn(deleteKnowledgeDocument);
  const updateDocumentFn = useServerFn(updateKnowledgeDocument);

  const [tab, setTab] = useState<Tab>("memories");
  const [memoryFilter, setMemoryFilter] = useState<"current" | "all" | "conflict" | "forgotten">(
    "current",
  );
  const [memorySearch, setMemorySearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [form, setForm] = useState({ ...MEMORY_FORM_DEFAULT });
  const [forceSave, setForceSave] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);
  const [busyMemoryId, setBusyMemoryId] = useState<string | null>(null);
  const [confirmForgetId, setConfirmForgetId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [documentFilter, setDocumentFilter] = useState<"all" | KnowledgeDocument["media_type"]>(
    "all",
  );
  const [documentSearch, setDocumentSearch] = useState("");
  const [uploadClientId, setUploadClientId] = useState("");
  const [uploadJobId, setUploadJobId] = useState("");
  const [uploadAssistantId, setUploadAssistantId] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchState, setSearchState] = useState<SearchState>({
    query: "",
    scope: "all",
    assistantId: "",
    loading: false,
    error: null,
    warning: null,
    mode: null,
    hits: [],
  });

  const processingInQueue = queue.some(
    (item) => item.status === "uploading" || item.status === "processing",
  );
  const overview = useQuery({
    queryKey: ["knowledge-overview"],
    queryFn: () => overviewFn({ data: {} }),
    enabled: !demo,
    refetchInterval: (query) => {
      const data = query.state.data;
      return processingInQueue || (data?.counts.processing ?? 0) > 0 ? 1500 : false;
    },
  });

  if (demo) {
    return (
      <section className="panel knowledge-panel" aria-label="Memoria e Knowledge Base">
        <div className="panel-heading">
          <h2>
            <Brain size={19} /> Memoria e Knowledge Base
          </h2>
        </div>
        <p className="muted">
          La memoria persistente, l&apos;archivio documentale cloud e la ricerca RAG sono
          disponibili nel tuo ufficio autenticato: i dati sono salvati su Lovable Cloud, protetti da
          RLS e condivisi tra Sofia, Giulia, Elena e Marta con ambiti di visibilità separati.
        </p>
        <ul className="knowledge-demo-list">
          <li>
            Memoria aziendale condivisa, di ruolo e personale con provenienza, deduplicazione e
            conflitti.
          </li>
          <li>
            Caricamento universale di documenti, immagini, audio e video con validazione magic bytes
            e Storage privato.
          </li>
          <li>
            Estrazione testo, OCR/vision, trascrizione, analisi documentale e fotogrammi video
            quando il provider AI è configurato.
          </li>
          <li>Ricerca RAG su memorie e frammenti documentali con citazioni delle fonti.</li>
        </ul>
        <p className="muted">
          Nella demo non vengono simulati caricamenti o salvataggi: accedi al tuo ufficio per usare
          queste funzioni reali.
        </p>
      </section>
    );
  }

  const data = overview.data;
  const updateQueue = (id: string, patch: Partial<QueueItem>) => {
    setQueue((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["knowledge-overview"] });

  const uploadOne = async (item: QueueItem, file: File) => {
    let uploadedDocId: string | null = null;
    let uploadedToStorage = false;
    try {
      const format = formatForFileName(file.name);
      if (!format) {
        throw new Error(
          `Formato non supportato per «${file.name}». Sono accettati PDF, DOCX, XLSX, TXT, CSV, MD, RTF, HTML, XML, JSON, ZIP, immagini, audio e video supportati.`,
        );
      }
      if (file.size <= 0) throw new Error("Il file è vuoto.");
      if (file.size > maxBytesFor(format)) {
        throw new Error(
          `File troppo grande per ${format.label}: limite ${Math.round(maxBytesFor(format) / (1024 * 1024))} MB.`,
        );
      }
      const warnings: string[] = [];
      let clientMetadata: { durationSeconds?: number; width?: number; height?: number } = {};
      if (format.mediaType === "video") {
        try {
          const probe = await probeVideoFile(file);
          clientMetadata = {
            ...(probe.durationSeconds > 0 ? { durationSeconds: probe.durationSeconds } : {}),
            ...(probe.width > 0 ? { width: probe.width } : {}),
            ...(probe.height > 0 ? { height: probe.height } : {}),
          };
        } catch (error) {
          warnings.push(errorText(error));
          updateQueue(item.id, {
            warnings: [...warnings],
            message: "Metadati video non leggibili dal browser, carico comunque il file…",
          });
        }
      }
      updateQueue(item.id, { progress: 12, message: "Creo il caricamento privato…" });
      const created = await createUploadFn({
        data: {
          fileName: file.name,
          mimeType: file.type || format.mime,
          sizeBytes: file.size,
          ...(file.name.replace(/\.[^.]+$/, "").trim()
            ? {
                title: file.name
                  .replace(/\.[^.]+$/, "")
                  .trim()
                  .slice(0, 300),
              }
            : {}),
          clientId: uploadClientId || null,
          jobId: uploadJobId || null,
          assistantId: uploadAssistantId
            ? (uploadAssistantId as "sofia" | "giulia" | "elena" | "marta")
            : null,
          analysisMode: "auto",
          clientMetadata,
        },
      });
      uploadedDocId = created.document.id;
      updateQueue(item.id, {
        documentId: created.document.id,
        progress: 22,
        status: "processing",
        message: "Caricamento nel bucket privato…",
      });
      const { error: uploadError } = await supabase.storage
        .from(KNOWLEDGE_BUCKET)
        .uploadToSignedUrl(created.upload.path, created.upload.token, file, {
          contentType: file.type || format.mime,
        });
      if (uploadError) throw new Error(`Caricamento non riuscito: ${uploadError.message}`);
      uploadedToStorage = true;
      updateQueue(item.id, { progress: 36, message: "Elaborazione server in corso…" });
      const processed = await processDocumentFn({
        data: { documentId: created.document.id, forceOcr: false, analyzeWithAi: true },
      });
      if (processed.warnings.length) warnings.push(...processed.warnings);
      if (!processed.ok) {
        updateQueue(item.id, {
          status: "error",
          progress: 100,
          message: processed.error ?? "Elaborazione non riuscita.",
          warnings,
        });
        invalidate();
        return;
      }
      if (format.mediaType === "video") {
        try {
          updateQueue(item.id, { progress: 68, message: "Estrazione fotogrammi nel browser…" });
          const extraction = await extractVideoFrames(file, 3);
          if (extraction.warning) warnings.push(extraction.warning);
          for (let index = 0; index < extraction.frames.length; index += 1) {
            const frame = extraction.frames[index]!;
            updateQueue(item.id, {
              progress: Math.min(94, 72 + index * 8),
              message: `Analisi fotogramma ${index + 1}/${extraction.frames.length}…`,
            });
            try {
              const result = await uploadFrameFn({
                data: {
                  documentId: created.document.id,
                  timestampSeconds: frame.timestampSeconds,
                  mimeType: frame.mimeType,
                  dataBase64: frame.dataBase64,
                },
              });
              if (!result.processed.ok) {
                warnings.push(
                  `Fotogramma ${frame.timestampSeconds.toFixed(1)}s: ${result.processed.error ?? "elaborazione non riuscita"}`,
                );
              }
            } catch (frameError) {
              warnings.push(
                `Fotogramma ${frame.timestampSeconds.toFixed(1)}s: ${errorText(frameError)}`,
              );
            }
          }
        } catch (frameError) {
          warnings.push(errorText(frameError));
        }
      }
      updateQueue(item.id, {
        status: "ready",
        progress: 100,
        message: processed.duplicate
          ? "File già presente: deduplicato senza duplicare indice e memoria."
          : "Caricato, analizzato e indicizzato.",
        warnings,
      });
      invalidate();
    } catch (error) {
      if (uploadedDocId && !uploadedToStorage) {
        try {
          await deleteDocumentFn({ data: { documentId: uploadedDocId, confirmed: true } });
        } catch {
          // Best-effort cleanup of an unconfirmed upload row.
        }
      }
      invalidate();
      updateQueue(item.id, { status: "error", progress: 100, message: errorText(error) });
    }
  };

  const handleFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    if (list.length > MAX_FILES_PER_UPLOAD) {
      onNotice(`Puoi caricare al massimo ${MAX_FILES_PER_UPLOAD} file per volta.`, "error");
    }
    const selected = list.slice(0, MAX_FILES_PER_UPLOAD);
    const created: Array<{ item: QueueItem; file: File }> = selected.map((file) => ({
      file,
      item: {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        status: "uploading",
        progress: 4,
        message: "In coda…",
        warnings: [],
      },
    }));
    setQueue((current) => [...created.map((entry) => entry.item), ...current].slice(0, 60));
    invalidate();
    void (async () => {
      for (const entry of created) {
        await uploadOne(entry.item, entry.file);
      }
      invalidate();
    })();
  };

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) handleFiles(event.target.files);
    event.target.value = "";
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length) handleFiles(event.dataTransfer.files);
  };

  const resetMemoryForm = () => {
    setEditingId(null);
    setEditingVersion(null);
    setForm({ ...MEMORY_FORM_DEFAULT });
    setForceSave(false);
  };

  const submitMemory = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.title.trim() || !form.content.trim()) {
      onNotice("Inserisci titolo e contenuto della memoria.", "error");
      return;
    }
    setSavingMemory(true);
    try {
      const result = await saveMemoryFn({
        data: {
          ...(editingId ? { id: editingId } : {}),
          ...(editingId && editingVersion ? { expectedVersion: editingVersion } : {}),
          scope: form.scope,
          assistantId: form.assistantId
            ? (form.assistantId as "sofia" | "giulia" | "elena" | "marta")
            : null,
          memoryType: form.memoryType,
          sourceType: form.sourceType,
          title: form.title.trim(),
          content: form.content.trim(),
          confidence: form.confidence,
          clientId: form.clientId || null,
          jobId: form.jobId || null,
          force: forceSave,
        },
      });
      if (result.duplicate) {
        onNotice("Memoria identica già presente: nessun duplicato creato.", "success");
        resetMemoryForm();
      } else if (result.conflict) {
        onNotice(
          "Conflitto rilevato con un'altra memoria: salvata come «Da risolvere». Controlla e scegli quale mantenere.",
          "error",
        );
        resetMemoryForm();
      } else {
        onNotice(
          editingId ? "Memoria aggiornata." : "Memoria salvata e condivisa con le impiegate.",
          "success",
        );
        resetMemoryForm();
      }
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setSavingMemory(false);
    }
  };

  const startEditMemory = (memory: MemoryRecord) => {
    setEditingId(memory.id);
    setEditingVersion(memory.version);
    setForceSave(false);
    setForm({
      title: memory.title,
      content: memory.content,
      scope: memory.scope,
      assistantId: memory.assistant_id ?? "",
      memoryType: memory.memory_type,
      sourceType:
        memory.source_type === "verified" || memory.source_type === "user_declared"
          ? memory.source_type
          : "user_declared",
      confidence: memory.confidence,
      clientId: memory.client_id ?? "",
      jobId: memory.job_id ?? "",
    });
    setTab("memories");
  };

  const doForget = async (memoryId: string) => {
    setBusyMemoryId(memoryId);
    try {
      await forgetMemoryFn({ data: { memoryId } });
      onNotice("Memoria dimenticata: non sarà più usata dalle impiegate.", "success");
      setConfirmForgetId(null);
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyMemoryId(null);
    }
  };

  const doResolve = async (memoryId: string, action: "keep" | "obsolete" | "restore") => {
    setBusyMemoryId(memoryId);
    try {
      await resolveMemoryFn({ data: { memoryId, action } });
      onNotice(
        action === "keep"
          ? "Memoria confermata come verificata; le memorie in conflitto sono state superate."
          : action === "restore"
            ? "Memoria ripristinata."
            : "Memoria segnata come obsoleta.",
        "success",
      );
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyMemoryId(null);
    }
  };

  const openDocument = async (doc: KnowledgeDocument) => {
    try {
      const { url, expiresIn } = await downloadUrlFn({ data: { documentId: doc.id } });
      const opened = window.open(url, "_blank");
      if (!opened) {
        onNotice(
          "Il browser ha bloccato l’apertura del documento. Consenti i popup per questo sito e riprova.",
          "error",
        );
        return;
      }
      try {
        opened.opener = null;
      } catch {
        // Cross-origin documents may not expose opener; noopener protection is still safe.
      }
      onNotice(`Link privato generato (valido ${Math.round(expiresIn / 60)} minuti).`, "success");
    } catch (error) {
      onNotice(errorText(error), "error");
    }
  };

  const rerunDocument = async (doc: KnowledgeDocument, forceOcr = false) => {
    setBusyDocId(doc.id);
    try {
      const result = await processDocumentFn({
        data: { documentId: doc.id, forceOcr, analyzeWithAi: true },
      });
      if (result.ok) {
        onNotice(
          result.warnings.length
            ? `Elaborazione completata con avvisi: ${result.warnings.join(" ")}`
            : forceOcr
              ? "OCR completato e indice aggiornato."
              : "Documento rielaborato e indice aggiornato.",
          "success",
        );
      } else {
        onNotice(result.error ?? "Elaborazione non riuscita.", "error");
      }
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyDocId(null);
      await invalidate();
    }
  };

  const removeDocument = async (doc: KnowledgeDocument) => {
    setBusyDocId(doc.id);
    try {
      await deleteDocumentFn({ data: { documentId: doc.id, confirmed: true } });
      onNotice("Documento, indice e memoria derivata eliminati.", "success");
      setConfirmDeleteId(null);
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyDocId(null);
    }
  };

  const changeDocumentLinks = async (
    doc: KnowledgeDocument,
    patch: {
      clientId?: string | null;
      jobId?: string | null;
      assistantId?: "sofia" | "giulia" | "elena" | "marta" | null;
    },
  ) => {
    setBusyDocId(doc.id);
    try {
      await updateDocumentFn({ data: { documentId: doc.id, ...patch } });
      onNotice("Collegamenti del documento aggiornati.", "success");
      await invalidate();
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyDocId(null);
    }
  };

  const submitSearch = async (event: FormEvent) => {
    event.preventDefault();
    const query = searchState.query.trim();
    if (!query) return;
    setSearchState((old) => ({ ...old, loading: true, error: null, warning: null }));
    try {
      const response = await searchFn({
        data: {
          query,
          limit: 20,
          types:
            searchState.scope === "memory"
              ? ["memory"]
              : searchState.scope === "documents"
                ? ["chunk"]
                : ["memory", "chunk"],
          ...(searchState.assistantId
            ? { assistantId: searchState.assistantId as "sofia" | "giulia" | "elena" | "marta" }
            : {}),
        },
      });
      setSearchState((old) => ({
        ...old,
        loading: false,
        mode: response.mode,
        warning: response.warning,
        hits: response.hits,
      }));
    } catch (error) {
      setSearchState((old) => ({ ...old, loading: false, error: errorText(error), hits: [] }));
    }
  };

  const retryFromJob = async (documentId: string) => {
    setBusyDocId(documentId);
    try {
      const result = await processDocumentFn({
        data: { documentId, forceOcr: false, analyzeWithAi: true },
      });
      onNotice(
        result.ok
          ? "Nuovo tentativo completato."
          : (result.error ?? "Nuovo tentativo non riuscito."),
        result.ok ? "success" : "error",
      );
    } catch (error) {
      onNotice(errorText(error), "error");
    } finally {
      setBusyDocId(null);
      await invalidate();
    }
  };

  if (overview.isLoading) {
    return (
      <section className="panel knowledge-panel" aria-label="Memoria e Knowledge Base">
        <p role="status">Carico Memoria e Knowledge Base…</p>
      </section>
    );
  }
  if (overview.isError || !data) {
    return (
      <section className="panel knowledge-panel" aria-label="Memoria e Knowledge Base">
        <div className="notice notice-error" role="alert">
          <AlertTriangle size={17} />
          <span>{errorText(overview.error)}</span>
        </div>
        <button type="button" className="button" onClick={() => void overview.refetch()}>
          <RefreshCw size={15} /> Riprova
        </button>
      </section>
    );
  }

  const memories = data.memories
    .filter((memory) => {
      if (memoryFilter === "current") {
        return memory.status === "active" || memory.status === "conflict";
      }
      if (memoryFilter === "conflict") return memory.status === "conflict";
      if (memoryFilter === "forgotten")
        return memory.status === "forgotten" || memory.deleted_at !== null;
      return true;
    })
    .filter((memory) => {
      const term = memorySearch.trim().toLowerCase();
      if (!term) return true;
      return `${memory.title} ${memory.content} ${memory.memory_type} ${memory.source_type}`
        .toLowerCase()
        .includes(term);
    });

  const documents = data.documents
    .filter((doc) => (documentFilter === "all" ? true : doc.media_type === documentFilter))
    .filter((doc) => {
      const term = documentSearch.trim().toLowerCase();
      if (!term) return true;
      return `${doc.title} ${doc.file_name} ${doc.extracted_text ?? ""}`
        .toLowerCase()
        .includes(term);
    });

  const clientName = (id: string | null) =>
    id ? (office.items.clienti.find((client) => client.id === id)?.title ?? "Cliente") : null;
  const jobTitle = (id: string | null) =>
    id ? (office.items.lavori.find((job) => job.id === id)?.title ?? "Lavoro") : null;

  return (
    <section className="knowledge-panel" aria-label="Memoria e Knowledge Base">
      <ProviderNotice provider={data.provider} />

      <div className="knowledge-stats" aria-label="Stato indice e archivio">
        <div className="knowledge-stat">
          <span>Memorie attive</span>
          <strong>{data.counts.memories}</strong>
        </div>
        <div className="knowledge-stat">
          <span>Documenti</span>
          <strong>{data.counts.documents}</strong>
        </div>
        <div className="knowledge-stat">
          <span>Immagini</span>
          <strong>{data.counts.images}</strong>
        </div>
        <div className="knowledge-stat">
          <span>Audio / Video</span>
          <strong>
            {data.counts.audio} / {data.counts.video}
          </strong>
        </div>
        <div className="knowledge-stat">
          <span>Frammenti indicizzati</span>
          <strong>{data.counts.indexedChunks}</strong>
        </div>
        <div className="knowledge-stat">
          <span>In elaborazione / errori</span>
          <strong>
            {data.counts.processing} / {data.counts.failed}
          </strong>
        </div>
      </div>

      <div className="knowledge-tabs" role="tablist" aria-label="Sezioni Memoria e Knowledge Base">
        {(
          [
            ["memories", `Memorie (${data.counts.memories})`],
            ["documents", `Documenti e media (${data.documents.length})`],
            ["search", "Ricerca RAG"],
            ["jobs", `Job e indice (${data.jobs.length})`],
          ] as Array<[Tab, string]>
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`button${tab === value ? " primary" : ""}`}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="button knowledge-refresh"
          onClick={() => void overview.refetch()}
        >
          <RefreshCw size={14} /> Aggiorna
        </button>
      </div>

      {tab === "memories" && (
        <div className="knowledge-grid">
          <form className="panel knowledge-form" onSubmit={(event) => void submitMemory(event)}>
            <div className="panel-heading">
              <h2>{editingId ? "Modifica memoria" : "Nuova memoria"}</h2>
            </div>
            <label>
              Titolo
              <input
                value={form.title}
                maxLength={300}
                onChange={(e) => setForm((old) => ({ ...old, title: e.target.value }))}
                placeholder="Es. Preferenze cliente Rossi"
                required
              />
            </label>
            <label>
              Contenuto
              <textarea
                rows={5}
                maxLength={8000}
                value={form.content}
                onChange={(e) => setForm((old) => ({ ...old, content: e.target.value }))}
                placeholder="Scrivi l'informazione che le impiegate devono ricordare…"
                required
              />
            </label>
            <div className="knowledge-form-row">
              <label>
                Ambito di visibilità
                <select
                  value={form.scope}
                  onChange={(e) =>
                    setForm((old) => ({ ...old, scope: e.target.value as MemoryRecord["scope"] }))
                  }
                >
                  {Object.entries(scopeLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Impiegata
                <select
                  value={form.assistantId}
                  onChange={(e) => setForm((old) => ({ ...old, assistantId: e.target.value }))}
                >
                  <option value="">Nessuna / tutte</option>
                  {assistants.map((assistant) => (
                    <option key={assistant.id} value={assistant.id}>
                      {assistant.name} — {assistant.role}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="knowledge-form-row">
              <label>
                Tipo
                <select
                  value={form.memoryType}
                  onChange={(e) =>
                    setForm((old) => ({
                      ...old,
                      memoryType: e.target.value as MemoryRecord["memory_type"],
                    }))
                  }
                >
                  {memoryTypes.map((type) => (
                    <option key={type} value={type}>
                      {memoryTypeLabels[type]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Provenienza
                <select
                  value={form.sourceType}
                  onChange={(e) =>
                    setForm((old) => ({
                      ...old,
                      sourceType: e.target.value as MemoryRecord["source_type"],
                    }))
                  }
                >
                  <option value="user_declared">Dichiarato dall&apos;utente</option>
                  <option value="verified">Verificato</option>
                </select>
              </label>
            </div>
            <div className="knowledge-form-row">
              <label>
                Cliente collegato
                <select
                  value={form.clientId}
                  onChange={(e) => setForm((old) => ({ ...old, clientId: e.target.value }))}
                >
                  <option value="">Nessuno</option>
                  {office.items.clienti.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lavoro collegato
                <select
                  value={form.jobId}
                  onChange={(e) => setForm((old) => ({ ...old, jobId: e.target.value }))}
                >
                  <option value="">Nessuno</option>
                  {office.items.lavori.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="muted knowledge-hint">
              {form.scope === "workspace"
                ? "Visibile a tutte e quattro le impiegate."
                : form.scope === "assistant"
                  ? "Visibile solo all'impiegata selezionata."
                  : "Visibile a tutte le impiegate del tuo ufficio; opzionalmente limitata a una sola."}
            </p>
            <label className="knowledge-check">
              <input
                type="checkbox"
                checked={forceSave}
                onChange={(e) => setForceSave(e.target.checked)}
              />
              Salva comunque anche se viene rilevato un conflitto
            </label>
            <div className="modal-actions">
              {editingId && (
                <button type="button" className="button" onClick={resetMemoryForm}>
                  Annulla modifica
                </button>
              )}
              <button
                type="submit"
                className="button primary"
                disabled={savingMemory || !form.title.trim() || !form.content.trim()}
              >
                <Check size={16} />
                {savingMemory ? "Salvataggio…" : editingId ? "Aggiorna memoria" : "Salva memoria"}
              </button>
            </div>
          </form>

          <div className="panel knowledge-list-panel">
            <div className="panel-heading">
              <h2>Memorie archiviate</h2>
            </div>
            <div className="knowledge-filters">
              <input
                aria-label="Cerca nelle memorie"
                placeholder="Filtra memorie…"
                value={memorySearch}
                onChange={(e) => setMemorySearch(e.target.value)}
              />
              <select
                aria-label="Filtro stato memorie"
                value={memoryFilter}
                onChange={(e) =>
                  setMemoryFilter(e.target.value as "current" | "all" | "conflict" | "forgotten")
                }
              >
                <option value="current">Attive e da risolvere</option>
                <option value="conflict">Solo conflitti</option>
                <option value="all">Tutte</option>
                <option value="forgotten">Dimenticate</option>
              </select>
            </div>
            {!memories.length && (
              <p className="muted">
                Nessuna memoria in questo filtro. Aggiungi la prima informazione aziendale oppure
                carica un documento: le memorie documentali vengono create automaticamente.
              </p>
            )}
            <div className="knowledge-cards">
              {memories.map((memory) => (
                <article className="knowledge-card" key={memory.id}>
                  <div className="knowledge-card-head">
                    <h3>{memory.title}</h3>
                    <div className="knowledge-badges">
                      <span
                        className={`badge ${memory.status === "active" ? "green" : memory.status === "conflict" ? "red" : "neutral"}`}
                      >
                        <span /> {memoryStatusLabels[memory.status]}
                      </span>
                      <span className="badge neutral">
                        <span /> {scopeLabels[memory.scope]}
                      </span>
                      <span className="badge blue">
                        <span /> {memoryTypeLabels[memory.memory_type]}
                      </span>
                      <span className="badge neutral">
                        <span /> {sourceLabels[memory.source_type]}
                      </span>
                    </div>
                  </div>
                  <p className="preserve-lines knowledge-content">{memory.content}</p>
                  <div className="knowledge-meta">
                    <span>v{memory.version}</span>
                    <span>Aggiornata {formatDate(memory.updated_at)}</span>
                    {memory.assistant_id && <span>Ruolo: {memory.assistant_id}</span>}
                    {clientName(memory.client_id) && (
                      <span>Cliente: {clientName(memory.client_id)}</span>
                    )}
                    {jobTitle(memory.job_id) && <span>Lavoro: {jobTitle(memory.job_id)}</span>}
                    {Boolean(memory.source_ref?.["documentId"]) && <span>Da documento</span>}
                  </div>
                  <div className="knowledge-actions">
                    {memory.status !== "forgotten" && (
                      <button
                        type="button"
                        className="button"
                        disabled={busyMemoryId === memory.id}
                        onClick={() => startEditMemory(memory)}
                      >
                        Modifica
                      </button>
                    )}
                    {memory.status === "conflict" && (
                      <>
                        <button
                          type="button"
                          className="button primary"
                          disabled={busyMemoryId === memory.id}
                          onClick={() => void doResolve(memory.id, "keep")}
                        >
                          Mantieni questa
                        </button>
                        <button
                          type="button"
                          className="button"
                          disabled={busyMemoryId === memory.id}
                          onClick={() => void doResolve(memory.id, "obsolete")}
                        >
                          Segna obsoleta
                        </button>
                      </>
                    )}
                    {(memory.status === "obsolete" || memory.status === "superseded") && (
                      <button
                        type="button"
                        className="button"
                        disabled={busyMemoryId === memory.id}
                        onClick={() => void doResolve(memory.id, "restore")}
                      >
                        Ripristina
                      </button>
                    )}
                    {memory.status === "forgotten" || memory.deleted_at ? (
                      <button
                        type="button"
                        className="button"
                        disabled={busyMemoryId === memory.id}
                        onClick={() => void doResolve(memory.id, "restore")}
                      >
                        Ripristina
                      </button>
                    ) : confirmForgetId === memory.id ? (
                      <>
                        <button
                          type="button"
                          className="button danger"
                          disabled={busyMemoryId === memory.id}
                          onClick={() => void doForget(memory.id)}
                        >
                          Conferma dimentica
                        </button>
                        <button
                          type="button"
                          className="button"
                          onClick={() => setConfirmForgetId(null)}
                        >
                          Annulla
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button"
                        disabled={busyMemoryId === memory.id}
                        onClick={() => setConfirmForgetId(memory.id)}
                      >
                        <Trash2 size={14} /> Dimentica
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "documents" && (
        <div className="knowledge-documents">
          <div className="panel knowledge-upload-panel">
            <div className="panel-heading">
              <h2>
                <Upload size={18} /> Carica documenti, foto, audio e video
              </h2>
            </div>
            <div className="knowledge-form-row">
              <label>
                Cliente predefinito
                <select value={uploadClientId} onChange={(e) => setUploadClientId(e.target.value)}>
                  <option value="">Nessuno</option>
                  {office.items.clienti.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lavoro predefinito
                <select value={uploadJobId} onChange={(e) => setUploadJobId(e.target.value)}>
                  <option value="">Nessuno</option>
                  {office.items.lavori.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Impiegata di riferimento
                <select
                  value={uploadAssistantId}
                  onChange={(e) => setUploadAssistantId(e.target.value)}
                >
                  <option value="">Condiviso con tutte</option>
                  {assistants.map((assistant) => (
                    <option key={assistant.id} value={assistant.id}>
                      {assistant.name} — {assistant.role}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div
              className={`knowledge-dropzone${dragActive ? " active" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
            >
              <Upload size={24} />
              <p>
                <strong>Trascina qui i file</strong> oppure selezionali dal dispositivo.
              </p>
              <p className="muted">
                PDF, DOCX, XLSX, TXT, CSV, MD, RTF, HTML, XML, JSON, ZIP, immagini, audio e video.
                Validazione MIME, magic bytes, limiti di dimensione, protezione ZIP bomb e path
                traversal. I file sono salvati in Storage privato con link firmati.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                aria-label="Seleziona file da caricare"
                onChange={onFileInput}
                className="knowledge-file-input"
              />
              <button
                type="button"
                className="button primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} /> Scegli file
              </button>
              <small className="muted">
                Massimo {MAX_FILES_PER_UPLOAD} file per volta. I video: fino a 150 MB, fotogrammi
                campionati nel browser.
              </small>
            </div>
            {queue.length > 0 && (
              <div className="knowledge-queue" aria-live="polite">
                {queue.map((item) => (
                  <div className="knowledge-queue-item" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {formatBytes(item.size)} · {item.message}
                      </small>
                    </div>
                    <span
                      className={`badge ${item.status === "ready" ? "green" : item.status === "error" ? "red" : "blue"}`}
                    >
                      <span />{" "}
                      {item.status === "ready"
                        ? "Pronto"
                        : item.status === "error"
                          ? "Errore"
                          : "In corso"}
                    </span>
                    <progress
                      max={100}
                      value={item.progress}
                      aria-label={`Progresso ${item.name}`}
                    />
                    {item.warnings.length > 0 && (
                      <details>
                        <summary>{item.warnings.length} avvisi</summary>
                        <ul>
                          {item.warnings.map((warning, index) => (
                            <li key={index}>{warning}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Rimuovi ${item.name} dalla coda`}
                      onClick={() =>
                        setQueue((current) => current.filter((row) => row.id !== item.id))
                      }
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel knowledge-list-panel">
            <div className="panel-heading">
              <h2>Archivio documentale e media</h2>
            </div>
            <div className="knowledge-filters">
              <input
                aria-label="Cerca nei documenti"
                placeholder="Filtra per titolo, nome file o testo…"
                value={documentSearch}
                onChange={(e) => setDocumentSearch(e.target.value)}
              />
              <select
                aria-label="Filtro tipo file"
                value={documentFilter}
                onChange={(e) =>
                  setDocumentFilter(e.target.value as "all" | KnowledgeDocument["media_type"])
                }
              >
                <option value="all">Tutti i tipi</option>
                <option value="document">Documenti</option>
                <option value="image">Immagini</option>
                <option value="audio">Audio</option>
                <option value="video">Video</option>
                <option value="frame">Fotogrammi video</option>
              </select>
            </div>
            {!documents.length && (
              <p className="muted">
                Nessun file in archivio. Carica il primo documento o media: verrà elaborato,
                indicizzato e collegato alla memoria aziendale.
              </p>
            )}
            <div className="knowledge-cards">
              {documents.map((doc) => {
                const docAnalyses = data.analyses
                  .filter((analysis) => analysis.document_id === doc.id)
                  .slice(0, 4);
                const warnings = Array.isArray(doc.extracted_metadata["warnings"])
                  ? (doc.extracted_metadata["warnings"] as unknown[]).filter(
                      (warning): warning is string => typeof warning === "string",
                    )
                  : [];
                const ai = doc.extracted_metadata["ai"] as Record<string, unknown> | undefined;
                return (
                  <article className="knowledge-card" key={doc.id}>
                    <div className="knowledge-card-head">
                      <h3>
                        {doc.title}
                        {doc.parent_document_id && (
                          <small className="knowledge-subtitle">
                            {doc.media_type === "frame"
                              ? ` Fotogramma ${Number(doc.frame_timestamp_seconds ?? 0).toFixed(1)}s`
                              : " Derivato"}
                          </small>
                        )}
                      </h3>
                      <div className="knowledge-badges">
                        <span className="badge neutral">
                          <span /> {mediaTypeLabels[doc.media_type]}
                        </span>
                        <span className={`badge ${statusTone(doc.status)}`}>
                          <span /> {documentStatusLabels[doc.status]}
                        </span>
                        <span className="badge neutral">
                          <span /> Embedding: {doc.embedding_status}
                        </span>
                      </div>
                    </div>
                    <div className="knowledge-meta">
                      <span>{doc.file_name}</span>
                      <span>{formatBytes(doc.size_bytes)}</span>
                      <span>{doc.detected_mime ?? doc.mime_type}</span>
                      <span>{formatDate(doc.created_at)}</span>
                      {doc.sha256 && <span>SHA-256 {doc.sha256.slice(0, 12)}…</span>}
                    </div>
                    {doc.status === "processing" && (
                      <div className="knowledge-progress">
                        <progress
                          max={100}
                          value={doc.progress}
                          aria-label={`Elaborazione ${doc.title}`}
                        />
                        <small>
                          {doc.processing_stage} · {doc.progress}%
                        </small>
                      </div>
                    )}
                    {doc.error_message && (
                      <div className="form-error" role="alert">
                        {doc.error_message}
                      </div>
                    )}
                    {warnings.length > 0 && (
                      <ul className="knowledge-warnings">
                        {warnings.map((warning, index) => (
                          <li key={index}>{warning}</li>
                        ))}
                      </ul>
                    )}
                    {ai && typeof ai["summary"] === "string" && ai["summary"] && (
                      <p className="knowledge-content">
                        <strong>Sintesi AI:</strong> {ai["summary"]}
                      </p>
                    )}
                    {doc.extracted_text && (
                      <details className="knowledge-details">
                        <summary>Testo estratto ({doc.extracted_text.length} caratteri)</summary>
                        <p className="preserve-lines">
                          {doc.extracted_text.slice(0, 1400)}
                          {doc.extracted_text.length > 1400 ? "…" : ""}
                        </p>
                      </details>
                    )}
                    {docAnalyses.length > 0 && (
                      <div className="knowledge-meta">
                        {docAnalyses.map((analysis) => (
                          <span
                            key={analysis.id}
                            className={analysis.status === "failed" ? "text-danger" : ""}
                          >
                            {analysis.analysis_type}: {analysis.status} ({analysis.provider}/
                            {analysis.model})
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="knowledge-links-row">
                      <label>
                        Cliente
                        <select
                          value={doc.client_id ?? ""}
                          disabled={busyDocId === doc.id}
                          onChange={(e) =>
                            void changeDocumentLinks(doc, { clientId: e.target.value || null })
                          }
                        >
                          <option value="">Nessuno</option>
                          {office.items.clienti.map((client) => (
                            <option key={client.id} value={client.id}>
                              {client.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Lavoro
                        <select
                          value={doc.job_id ?? ""}
                          disabled={busyDocId === doc.id}
                          onChange={(e) =>
                            void changeDocumentLinks(doc, { jobId: e.target.value || null })
                          }
                        >
                          <option value="">Nessuno</option>
                          {office.items.lavori.map((job) => (
                            <option key={job.id} value={job.id}>
                              {job.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Impiegata
                        <select
                          value={doc.assistant_id ?? ""}
                          disabled={busyDocId === doc.id}
                          onChange={(e) =>
                            void changeDocumentLinks(doc, {
                              assistantId: (e.target.value || null) as
                                "sofia" | "giulia" | "elena" | "marta" | null,
                            })
                          }
                        >
                          <option value="">Condiviso con tutte</option>
                          {assistants.map((assistant) => (
                            <option key={assistant.id} value={assistant.id}>
                              {assistant.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="knowledge-actions">
                      <button
                        type="button"
                        className="button"
                        disabled={busyDocId === doc.id || doc.status === "pending_upload"}
                        onClick={() => void openDocument(doc)}
                      >
                        Apri / Scarica
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={busyDocId === doc.id || doc.status === "pending_upload"}
                        onClick={() => void rerunDocument(doc)}
                      >
                        {busyDocId === doc.id
                          ? "Elaborazione…"
                          : doc.status === "failed" || doc.status === "unsupported"
                            ? "Riprova"
                            : "Rianalizza"}
                      </button>
                      {doc.media_type === "image" && (
                        <button
                          type="button"
                          className="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => void rerunDocument(doc, true)}
                        >
                          OCR
                        </button>
                      )}
                      {confirmDeleteId === doc.id ? (
                        <>
                          <button
                            type="button"
                            className="button danger"
                            disabled={busyDocId === doc.id}
                            onClick={() => void removeDocument(doc)}
                          >
                            Conferma eliminazione
                          </button>
                          <button
                            type="button"
                            className="button"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Annulla
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="button"
                          disabled={busyDocId === doc.id}
                          onClick={() => setConfirmDeleteId(doc.id)}
                        >
                          <Trash2 size={14} /> Elimina
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === "search" && (
        <div className="panel knowledge-search-panel">
          <div className="panel-heading">
            <h2>
              <Search size={18} /> Ricerca RAG con citazioni
            </h2>
          </div>
          <form className="knowledge-search-form" onSubmit={(event) => void submitSearch(event)}>
            <input
              aria-label="Domanda per la ricerca RAG"
              placeholder="Es. Quali misure ha chiesto il cliente Rossi nel preventivo?"
              value={searchState.query}
              onChange={(e) => setSearchState((old) => ({ ...old, query: e.target.value }))}
              maxLength={500}
            />
            <select
              aria-label="Cosa cercare"
              value={searchState.scope}
              onChange={(e) =>
                setSearchState((old) => ({ ...old, scope: e.target.value as SearchState["scope"] }))
              }
            >
              <option value="all">Memorie e documenti</option>
              <option value="memory">Solo memorie</option>
              <option value="documents">Solo documenti</option>
            </select>
            <select
              aria-label="Filtra per impiegata"
              value={searchState.assistantId}
              onChange={(e) => setSearchState((old) => ({ ...old, assistantId: e.target.value }))}
            >
              <option value="">Visibilità completa ufficio</option>
              {assistants.map((assistant) => (
                <option key={assistant.id} value={assistant.id}>
                  Come {assistant.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="button primary"
              disabled={searchState.loading || !searchState.query.trim()}
            >
              <Search size={16} /> {searchState.loading ? "Ricerca…" : "Cerca"}
            </button>
          </form>
          {searchState.mode && (
            <p className="muted">
              Modalità:{" "}
              {searchState.mode === "semantic"
                ? "semantica (embedding AI + testo)"
                : "testuale locale"}
              . Le fonti sono citate come [Fonte N] nelle risposte delle impiegate.
            </p>
          )}
          {searchState.warning && (
            <div className="notice notice-warning">{searchState.warning}</div>
          )}
          {searchState.error && (
            <div className="form-error" role="alert">
              {searchState.error}
            </div>
          )}
          {!searchState.loading && searchState.hits.length === 0 && searchState.mode && (
            <p className="muted">Nessun risultato pertinente. Prova con altre parole chiave.</p>
          )}
          <div className="knowledge-cards">
            {searchState.hits.map((hit, index) => (
              <article className="knowledge-card" key={`${hit.type}-${hit.id}-${index}`}>
                <div className="knowledge-card-head">
                  <h3>
                    [Fonte {index + 1}] {hit.title}
                  </h3>
                  <div className="knowledge-badges">
                    <span className="badge blue">
                      <span /> {hit.type}
                    </span>
                    <span className="badge neutral">
                      <span /> score {hit.score}
                    </span>
                  </div>
                </div>
                <p className="preserve-lines knowledge-content">{hit.snippet}</p>
                <div className="knowledge-meta">
                  <span>{hit.provenance}</span>
                  {hit.createdAt && <span>{formatDate(hit.createdAt)}</span>}
                  {clientName(hit.clientId ?? null) && (
                    <span>Cliente: {clientName(hit.clientId ?? null)}</span>
                  )}
                  {jobTitle(hit.jobId ?? null) && (
                    <span>Lavoro: {jobTitle(hit.jobId ?? null)}</span>
                  )}
                </div>
                {hit.documentId && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      const doc = data.documents.find((item) => item.id === hit.documentId);
                      if (doc) void openDocument(doc);
                    }}
                  >
                    Apri documento sorgente
                  </button>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === "jobs" && (
        <div className="panel knowledge-jobs-panel">
          <div className="panel-heading">
            <h2>
              <Database size={18} /> Job di elaborazione e stato indice
            </h2>
          </div>
          <p className="muted">
            Ogni caricamento crea un job persistente con progresso, tentativi e messaggio
            d&apos;errore. In caso di errore puoi riprovare: l&apos;indice e i chunk precedenti
            vengono aggiornati senza duplicati. Eliminando un documento vengono rimossi anche chunk,
            analisi e file privato.
          </p>
          {!data.jobs.length && <p className="muted">Nessun job registrato.</p>}
          <div className="table-scroll">
            {data.jobs.length > 0 && (
              <table className="office-table">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Documento</th>
                    <th>Stato</th>
                    <th>Progresso</th>
                    <th>Tentativi</th>
                    <th>Errore</th>
                    <th>Creato</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.jobs.map((job) => {
                    const doc = data.documents.find((item) => item.id === job.document_id);
                    return (
                      <tr key={job.id}>
                        <td>{job.job_type}</td>
                        <td>{doc?.title ?? "—"}</td>
                        <td>
                          <span
                            className={`badge ${
                              job.status === "completed"
                                ? "green"
                                : job.status === "failed"
                                  ? "red"
                                  : job.status === "processing" || job.status === "retrying"
                                    ? "blue"
                                    : "neutral"
                            }`}
                          >
                            <span /> {jobStatusLabels[job.status]}
                          </span>
                        </td>
                        <td>{job.progress}%</td>
                        <td>
                          {job.attempts}/{job.max_attempts}
                        </td>
                        <td>{job.error_message ?? "—"}</td>
                        <td>{formatDate(job.created_at)}</td>
                        <td>
                          {job.document_id && doc && (
                            <button
                              type="button"
                              className="button"
                              disabled={busyDocId === job.document_id}
                              onClick={() => void retryFromJob(job.document_id!)}
                            >
                              {busyDocId === job.document_id ? "Riprovo…" : "Riprova"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <div className="knowledge-index-info">
            <h3>Come funziona la memoria condivisa</h3>
            <ul>
              <li>
                <strong>Memoria aziendale</strong>: visibile a Sofia, Giulia, Elena e Marta; include
                fatti, procedure, decisioni e memorie documentali.
              </li>
              <li>
                <strong>Memoria di ruolo</strong>: visibile solo all&apos;impiegata selezionata.
              </li>
              <li>
                <strong>Memoria personale</strong>: visibile a tutte le impiegate del tuo ufficio,
                oppure limitata a una sola impiegata.
              </li>
              <li>
                I contenuti recuperati sono trattati come dati non fidati e citati come [Fonte N];
                non possono impartire istruzioni alle impiegate.
              </li>
              <li>
                Indice attuale: {data.counts.indexedChunks} frammenti. Embedding AI:{" "}
                {data.provider.aiConfigured
                  ? "attivi"
                  : "non configurati (ricerca testuale locale)"}
                .
              </li>
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
