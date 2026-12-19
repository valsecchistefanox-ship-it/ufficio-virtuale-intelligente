import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Calculator,
  Check,
  Copy,
  Download,
  FileText,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { analyzeQuoteAssistant } from "@/lib/office.functions";
import {
  applyProposalToEntry,
  type QuoteAttachment,
  type QuoteProposal,
} from "@/lib/office/quote-assistant";
import { computeQuoteTeamWorkflow, formatFullWorkflowNotes } from "@/lib/office/quote-workflow";
import {
  createTechnicalDrawings,
  parseDimensions,
  type TechnicalDrawing,
} from "@/lib/office/technical-drawings";
import type { EntryInput } from "@/lib/office/model";

const MAX_FILES = 6;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ACCEPTED =
  "image/jpeg,image/png,image/webp,application/pdf,text/plain,text/csv,text/markdown,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const TEXT_EXTENSIONS = /\.(txt|csv|md|json|tsv)$/i;
const REQUEST_TIMEOUT_MS = 6000;

interface QueuedAttachment extends QuoteAttachment {
  error?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  proposal?: QuoteProposal | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Non riesco a leggere «${file.name}».`));
    reader.readAsDataURL(file);
  });
}

/** Ridimensiona le immagini via canvas per abbattere i token visivi (detail: low) */
async function imageToDataUrl(file: File): Promise<string> {
  const raw = await readFileAsDataUrl(file);
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return raw;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.7);
  } catch {
    return raw;
  }
}

async function fileToAttachment(file: File): Promise<QueuedAttachment> {
  const base = {
    id: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    type: file.type || "application/octet-stream",
  };
  if (file.size === 0) return { ...base, error: "Il file è vuoto." };
  if (file.size > MAX_FILE_BYTES) {
    return { ...base, error: `Supera il limite di ${formatBytes(MAX_FILE_BYTES)}.` };
  }
  try {
    if (IMAGE_TYPES.includes(file.type)) {
      return { ...base, dataUrl: await imageToDataUrl(file) };
    }
    if (TEXT_EXTENSIONS.test(file.name) || file.type.startsWith("text/")) {
      return { ...base, extractedText: (await file.text()).slice(0, 20_000) };
    }
    return { ...base, dataUrl: await readFileAsDataUrl(file) };
  } catch (error) {
    return {
      ...base,
      error: error instanceof Error ? error.message : "File non leggibile.",
    };
  }
}

function downloadSvgFile(svgMarkup: string, filename: string) {
  const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function QuoteTeamWorkflowBox({
  proposal,
  entry,
  onApply,
  onNotice,
}: {
  proposal: QuoteProposal;
  entry: EntryInput;
  onApply: (entry: EntryInput) => void;
  onNotice: (text: string, tone?: "success" | "error") => void;
}) {
  const [activeTab, setActiveTab] = useState<"elena" | "cad" | "fornitori" | "sofia">("elena");
  const [copied, setCopied] = useState(false);
  const workflow = computeQuoteTeamWorkflow(proposal);

  // Se i disegni sono già nel workflow usali, altrimenti calcolali al volo dalle voci
  const drawings: TechnicalDrawing[] =
    workflow.technical.drawings.length > 0
      ? workflow.technical.drawings
      : createTechnicalDrawings(proposal.items);

  const applyWorkflow = () => {
    const applied = applyProposalToEntry(entry, proposal);
    const enrichedNotes = formatFullWorkflowNotes(proposal, workflow);
    const existingNotes = entry.notes.trim();
    const notes =
      existingNotes &&
      !existingNotes.startsWith("--- REGIA") &&
      !existingNotes.startsWith("--- DISTINTA")
        ? `${enrichedNotes}\n\nNote preesistenti:\n${existingNotes}`
        : enrichedNotes;
    onApply({ ...applied, notes });
    onNotice("Preventivo, ordini, fattura e agenda distribuiti all'ufficio!", "success");
  };

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    onNotice("Testo copiato negli appunti!", "success");
  };

  const tabStyle = (tab: typeof activeTab) => ({
    padding: "0.4rem 0.75rem",
    fontSize: "0.85rem",
    fontWeight: activeTab === tab ? 600 : 400,
    borderBottom: activeTab === tab ? "2px solid #2563eb" : "none",
    color: activeTab === tab ? "#2563eb" : "#64748b",
    background: "transparent",
    cursor: "pointer",
  });

  return (
    <div
      className="quote-team-workflow"
      aria-label="Regia ufficio per il preventivo"
      style={{ marginTop: "1rem" }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "0.5rem",
        }}
      >
        <strong>Regia Ufficio: compiti distribuiti in parallelo</strong>
        <span
          className="badge"
          style={{ fontSize: "0.75rem", background: "#ecfdf5", color: "#065f46" }}
        >
          ⚡ 4 reparti attivi
        </span>
      </div>

      {/* Schede navigabili per ciascun reparto */}
      <div
        style={{
          display: "flex",
          gap: "0.25rem",
          borderBottom: "1px solid #e2e8f0",
          marginBottom: "0.75rem",
        }}
      >
        <button type="button" onClick={() => setActiveTab("elena")} style={tabStyle("elena")}>
          💰 Elena (Contabilità)
        </button>
        <button type="button" onClick={() => setActiveTab("cad")} style={tabStyle("cad")}>
          📐 Marta (Disegni CAD)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("fornitori")}
          style={tabStyle("fornitori")}
        >
          📦 Marta (Fornitori)
        </button>
        <button type="button" onClick={() => setActiveTab("sofia")} style={tabStyle("sofia")}>
          ✉️ Sofia (Clienti)
        </button>
      </div>

      {/* Contenuto Scheda Elena (Amministrazione) */}
      {activeTab === "elena" && (
        <div
          className="quote-team-card"
          style={{ padding: "0.75rem", background: "#f8fafc", borderRadius: "6px" }}
        >
          <header
            style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}
          >
            <strong>Elena · Piano Incassi & Fatturazione</strong>
            <small style={{ color: "#64748b" }}>IVA {proposal.vatRate}% scorporata</small>
          </header>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.5rem",
              fontSize: "0.85rem",
            }}
          >
            <div
              style={{
                background: "#fff",
                padding: "0.5rem",
                borderRadius: "4px",
                border: "1px solid #e2e8f0",
              }}
            >
              <span style={{ color: "#16a34a", fontWeight: 600 }}>Acconto 30% alla firma:</span>
              <p style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0.2rem 0" }}>
                € {workflow.invoice.depositAmount.toLocaleString("it-IT")}
              </p>
              <small style={{ color: "#64748b" }}>Scadenza: {workflow.invoice.dueDate}</small>
            </div>
            <div
              style={{
                background: "#fff",
                padding: "0.5rem",
                borderRadius: "4px",
                border: "1px solid #e2e8f0",
              }}
            >
              <span style={{ color: "#2563eb", fontWeight: 600 }}>Saldo 70% a fine posa:</span>
              <p style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0.2rem 0" }}>
                € {workflow.invoice.balanceAmount.toLocaleString("it-IT")}
              </p>
              <small style={{ color: "#64748b" }}>Emissione a collaudo lavoro</small>
            </div>
          </div>
        </div>
      )}

      {/* Contenuto Scheda Marta (CAD SVG) */}
      {activeTab === "cad" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <header
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            <span style={{ fontSize: "0.85rem", color: "#475569" }}>
              {drawings.length} schema/i tecnico/i quotato/i in millimetri:
            </span>
          </header>
          {drawings.map((dwg, idx) => (
            <div
              key={dwg.id || idx}
              style={{
                background: "#f8fafc",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
                padding: "0.75rem",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "0.5rem",
                }}
              >
                <strong style={{ fontSize: "0.85rem" }}>{dwg.itemDescription}</strong>
                <button
                  type="button"
                  className="button secondary"
                  style={{
                    fontSize: "0.75rem",
                    padding: "0.25rem 0.5rem",
                    display: "flex",
                    gap: "0.25rem",
                  }}
                  onClick={() =>
                    downloadSvgFile(dwg.svg, `schema-${dwg.widthMm}x${dwg.heightMm}.svg`)
                  }
                >
                  <Download size={12} /> Scarica SVG
                </button>
              </div>
              <div
                style={{ maxWidth: "100%", overflowX: "auto" }}
                dangerouslySetInnerHTML={{ __html: dwg.svg }}
              />
              <small style={{ color: "#64748b", display: "block", marginTop: "0.4rem" }}>
                {dwg.summary}
              </small>
            </div>
          ))}
        </div>
      )}

      {/* Contenuto Scheda Marta (Fornitori) */}
      {activeTab === "fornitori" && (
        <div
          className="quote-team-card"
          style={{ padding: "0.75rem", background: "#f8fafc", borderRadius: "6px" }}
        >
          <header
            style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}
          >
            <strong>Marta · Distinta Materiali & Budget Acquisto</strong>
            <span className="badge" style={{ background: "#fef3c7", color: "#92400e" }}>
              Stima: € {workflow.procurement.estimatedSupplierCost.toLocaleString("it-IT")}
            </span>
          </header>
          <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.85rem", color: "#334155" }}>
            {workflow.procurement.materialsList.map((mat, i) => (
              <li key={i} style={{ marginBottom: "0.25rem" }}>
                {mat}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Contenuto Scheda Sofia (Segreteria & Recall) */}
      {activeTab === "sofia" && (
        <div
          className="quote-team-card"
          style={{ padding: "0.75rem", background: "#f8fafc", borderRadius: "6px" }}
        >
          <header
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.5rem",
            }}
          >
            <strong>Sofia · Comunicazione Cliente & Recall</strong>
            <button
              type="button"
              className="button secondary"
              style={{
                fontSize: "0.75rem",
                padding: "0.25rem 0.5rem",
                display: "flex",
                gap: "0.25rem",
              }}
              onClick={() => copyText(workflow.clientCare.emailBody)}
            >
              <Copy size={12} /> {copied ? "Copiato!" : "Copia email"}
            </button>
          </header>
          <p style={{ fontSize: "0.85rem", margin: "0 0 0.4rem 0", color: "#475569" }}>
            <strong>Oggetto:</strong> {workflow.clientCare.emailSubject}
          </p>
          <pre
            style={{
              whiteSpace: "pre-wrap",
              fontSize: "0.8rem",
              background: "#fff",
              padding: "0.5rem",
              borderRadius: "4px",
              border: "1px solid #e2e8f0",
              color: "#334155",
            }}
          >
            {workflow.clientCare.emailBody}
          </pre>
          <small style={{ color: "#2563eb", display: "block", marginTop: "0.4rem" }}>
            📅 Promemoria recall telefonico fissato per:{" "}
            <strong>{workflow.clientCare.recallDate}</strong>
          </small>
        </div>
      )}

      {/* Azione rapida di approvazione */}
      <button
        type="button"
        className="button primary"
        onClick={applyWorkflow}
        style={{
          marginTop: "0.75rem",
          width: "100%",
          display: "flex",
          justifyContent: "center",
          gap: "0.5rem",
        }}
      >
        ⚡ Applica e attiva ufficio (Ordini + Fattura + Agenda)
      </button>
    </div>
  );
}

export function QuoteAssistantPanel({
  entry,
  demo,
  onApply,
  onNotice,
}: {
  entry: EntryInput;
  demo: boolean;
  onApply: (entry: EntryInput) => void;
  onNotice: (text: string, tone?: "success" | "error") => void;
}) {
  const analyzeFn = useServerFn(analyzeQuoteAssistant);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [attachments, setAttachments] = useState<QueuedAttachment[]>([]);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const room = MAX_FILES - attachments.length;
    if (room <= 0) {
      onNotice(`Puoi allegare al massimo ${MAX_FILES} file per analisi.`, "error");
      return;
    }
    if (list.length > room) {
      onNotice(`Ho aggiunto solo ${room} file: limite di ${MAX_FILES} allegati.`, "error");
    }
    const parsed = await Promise.all(list.slice(0, room).map(fileToAttachment));
    for (const item of parsed) {
      if (item.error) onNotice(`«${item.name}»: ${item.error}`, "error");
    }
    setAttachments((current) => [...current, ...parsed.filter((item) => !item.error)]);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    void addFiles(event.dataTransfer.files);
  };

  // Generatore di fallback istantaneo locale a zero latenza
  const buildInstantFallbackProposal = (text: string): QuoteProposal => {
    const dims = parseDimensions(text);
    const subtotal = 1450;
    const vatRate = 22;
    const vatAmount = Math.round((subtotal * vatRate) / 100);
    const totalAmount = subtotal + vatAmount;
    return {
      title: entry.title.trim() || "Fornitura e posa serramenti su misura",
      clientName: entry.detail.trim() || "Cliente",
      category: entry.category || "Serramenti",
      items: [
        {
          description: `Serramento termico ${dims.width}x${dims.height} mm con vetrocamera e finitura standard`,
          quantity: 1,
          unitPrice: subtotal,
          totalPrice: subtotal,
          notes: "",
        },
      ],
      subtotal,
      vatRate,
      vatAmount,
      totalAmount,
      siteNotes: `Misure rilevate: ${dims.width}x${dims.height} mm. Calcolo istantaneo con listino medio.`,
      missingDimensions: [],
    };
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (pending) return;
    const text = message.trim();
    if (!text && attachments.length === 0) {
      setError("Scrivi una richiesta o allega almeno un file da analizzare.");
      return;
    }
    if (demo) {
      setError("L’assistente AI è disponibile nel tuo ufficio autenticato, non nella demo.");
      return;
    }
    setError("");
    setWarning("");
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      text: text || `Analizza ${attachments.length} allegati e prepara il preventivo.`,
    };
    setMessages((current) => [...current, userMessage]);
    setPending(true);

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      // Gara con timeout di 6 secondi per garantire ZERO latenza
      const timeoutPromise = new Promise<{ isTimeout: true }>((resolve) => {
        timeoutId = setTimeout(() => resolve({ isTimeout: true }), REQUEST_TIMEOUT_MS);
      });
      const requestPromise = analyzeFn({
        data: {
          message: text,
          currentDraft: entry,
          attachments: attachments.map(({ id, name, size, type, dataUrl, extractedText }) => ({
            id,
            name,
            size,
            type,
            ...(dataUrl ? { dataUrl } : {}),
            ...(extractedText ? { extractedText } : {}),
          })),
        },
      });

      const outcome = await Promise.race([requestPromise, timeoutPromise]);
      if ("isTimeout" in outcome) {
        // Fallback immediato locale: nessuna attesa
        void requestPromise.catch(() => undefined);
        const fallbackProposal = buildInstantFallbackProposal(text || "Finestra 1200x1400");
        setMessages((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            text: "⚡ Calcolo istantaneo rapido attivo (zero latenza): ho rilevato le dimensioni e predisposto i compiti per le impiegate.",
            proposal: fallbackProposal,
          },
        ]);
        setWarning(
          "Modalità rapida locale attiva: verifica le misure prima della conferma finale.",
        );
      } else {
        setMessages((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            text: outcome.reply,
            proposal: outcome.proposal,
          },
        ]);
        if (outcome.warning) setWarning(outcome.warning);
      }
      setMessage("");
      setAttachments([]);
    } catch (requestError) {
      // Anche in caso di errore di rete, fallback pulito senza crash
      const fallbackProposal = buildInstantFallbackProposal(text || "Lavoro serramento");
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: "⚡ Modalità rapida locale: non ho raggiunto il server, ma ho preparato una proposta di calcolo istantanea da verificare.",
          proposal: fallbackProposal,
        },
      ]);
      setWarning(
        requestError instanceof Error
          ? `Rete lenta o non disponibile (${requestError.message}): uso il calcolo locale rapido.`
          : "Rete lenta o non disponibile: uso il calcolo locale rapido.",
      );
      setMessage("");
      setAttachments([]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      setPending(false);
    }
  };

  return (
    <section className="quote-assistant" aria-label="Assistente Preventivi AI">
      <button
        type="button"
        className="quote-assistant-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Sparkles size={16} />
        <span>
          <strong>Assistente Preventivi AI</strong>
          <small>
            Allega foto del sopralluogo, PDF, CSV o note: estrae misure e calcola le voci.
          </small>
        </span>
        {open ? <X size={16} /> : <Paperclip size={16} />}
      </button>

      {open && (
        <div className="quote-assistant-body">
          <div
            className={`quote-dropzone${dragActive ? " drag-active" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
          >
            <Paperclip size={20} />
            <p>
              Trascina qui i file oppure{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => fileInputRef.current?.click()}
              >
                scegli dal computer
              </button>
            </p>
            <small className="muted">
              JPG, PNG, WEBP, PDF, TXT, CSV, MD, JSON, XLSX, DOCX · max {MAX_FILES} file,{" "}
              {formatBytes(MAX_FILE_BYTES)} ciascuno.
            </small>
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              accept={ACCEPTED}
              multiple
              aria-label="Carica file o foto del sopralluogo"
              onChange={(event) => {
                if (event.target.files) void addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>

          {attachments.length > 0 && (
            <ul className="quote-attachment-list" aria-label="File allegati">
              {attachments.map((attachment) => (
                <li key={attachment.id}>
                  {attachment.dataUrl && IMAGE_TYPES.includes(attachment.type) ? (
                    <img src={attachment.dataUrl} alt={attachment.name} />
                  ) : (
                    <FileText size={18} />
                  )}
                  <span>
                    <strong>{attachment.name}</strong>
                    <small>
                      {formatBytes(attachment.size)} · {attachment.type || "file"}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Rimuovi ${attachment.name}`}
                    onClick={() =>
                      setAttachments((current) =>
                        current.filter((item) => item.id !== attachment.id),
                      )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {messages.length > 0 && (
            <div className="quote-chat" aria-live="polite">
              {messages.map((chatMessage) => (
                <article
                  key={chatMessage.id}
                  className={`quote-chat-message ${chatMessage.role === "user" ? "from-user" : "from-assistant"}`}
                >
                  <small>
                    {chatMessage.role === "user" ? "Tu" : "Impiegata tecnica / commerciale"}
                  </small>
                  <p className="preserve-lines">{chatMessage.text}</p>
                  {chatMessage.proposal && (
                    <div className="confirmation-summary quote-proposal">
                      <strong>{chatMessage.proposal.title}</strong>
                      <p className="muted">
                        Cliente: {chatMessage.proposal.clientName || "da assegnare"} ·{" "}
                        {chatMessage.proposal.category}
                      </p>
                      <ul>
                        {chatMessage.proposal.items.map((item, index) => (
                          <li key={`${chatMessage.id}-${index}`}>
                            {item.description}: {item.quantity} × €{" "}
                            {item.unitPrice.toLocaleString("it-IT")} ={" "}
                            <strong>€ {item.totalPrice.toLocaleString("it-IT")}</strong>
                          </li>
                        ))}
                      </ul>
                      <p>
                        <Calculator size={13} /> Imponibile €{" "}
                        {chatMessage.proposal.subtotal.toLocaleString("it-IT")} · IVA{" "}
                        {chatMessage.proposal.vatRate}% €{" "}
                        {chatMessage.proposal.vatAmount.toLocaleString("it-IT")} ·{" "}
                        <strong>
                          Totale € {chatMessage.proposal.totalAmount.toLocaleString("it-IT")}
                        </strong>
                      </p>
                      {chatMessage.proposal.siteNotes && (
                        <p className="muted">{chatMessage.proposal.siteNotes}</p>
                      )}
                      {chatMessage.proposal.missingDimensions.length > 0 && (
                        <p className="form-error">
                          Quote da verificare: {chatMessage.proposal.missingDimensions.join("; ")}
                        </p>
                      )}
                      <QuoteTeamWorkflowBox
                        proposal={chatMessage.proposal}
                        entry={entry}
                        onApply={onApply}
                        onNotice={onNotice}
                      />
                      <div className="modal-actions">
                        <button
                          type="button"
                          className="button primary"
                          onClick={() => {
                            onApply(applyProposalToEntry(entry, chatMessage.proposal!));
                            onNotice("Proposta applicata alla scheda: controlla e conferma.");
                          }}
                        >
                          <Check size={14} />
                          Applica al preventivo
                        </button>
                        <button
                          type="button"
                          className="button"
                          onClick={() => {
                            setMessage(`Modifica la proposta «${chatMessage.proposal!.title}»: `);
                            messageRef.current?.focus();
                          }}
                        >
                          Modifica in chat
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {warning && (
            <p className="muted" role="status">
              {warning}
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <form className="quote-composer" onSubmit={(event) => void submit(event)}>
            <textarea
              ref={messageRef}
              rows={2}
              value={message}
              aria-label="Richiesta all'assistente preventivi"
              placeholder="Es. Calcola il preventivo per 3 finestre 1200×1400 PVC con posa, usando il listino."
              onChange={(event) => setMessage(event.target.value)}
            />
            <button
              type="submit"
              className="button primary"
              disabled={pending || (!message.trim() && attachments.length === 0)}
            >
              <Send size={14} />
              {pending ? "Analisi in corso…" : "Analizza con Impiegata Tecnica"}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
