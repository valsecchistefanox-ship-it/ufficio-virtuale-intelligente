import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Calculator, Check, FileText, Paperclip, Send, Sparkles, Trash2, X } from "lucide-react";
import { analyzeQuoteAssistant } from "@/lib/office.functions";
import {
  applyProposalToEntry,
  type QuoteAttachment,
  type QuoteProposal,
} from "@/lib/office/quote-assistant";
import {
  computeQuoteTeamWorkflow,
  formatFullWorkflowNotes,
} from "@/lib/office/quote-workflow";
import type { EntryInput } from "@/lib/office/model";

const MAX_FILES = 6;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ACCEPTED =
  "image/jpeg,image/png,image/webp,application/pdf,text/plain,text/csv,text/markdown,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const TEXT_EXTENSIONS = /\.(txt|csv|md|json|tsv)$/i;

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

/** Downscales images before upload so vision tokens stay small (detail: low). */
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
    // Some browsers/tests cannot decode the image: send the original.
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
      return { ...base, extractedText: await file.text() };
    }
    return { ...base, dataUrl: await readFileAsDataUrl(file) };
  } catch (error) {
    return {
      ...base,
      error: error instanceof Error ? error.message : "File non leggibile.",
    };
  }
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
  const workflow = computeQuoteTeamWorkflow(proposal);

  const applyWorkflow = () => {
    const applied = applyProposalToEntry(entry, proposal);
    const enrichedNotes = formatFullWorkflowNotes(proposal, workflow);
    const existingNotes = entry.notes.trim();
    const notes =
      existingNotes && !existingNotes.startsWith("--- DISTINTA")
        ? `${enrichedNotes}\n\nNote preesistenti:\n${existingNotes}`
        : enrichedNotes;
    onApply({ ...applied, notes });
    onNotice(
      "Preventivo, ordini, fattura e agenda calcolati e distribuiti alle impiegate!",
    );
  };

  return (
    <div className="quote-team-workflow" aria-label="Regia ufficio per il preventivo">
      <strong>Regia ufficio: ogni impiegata riceve il suo incarico</strong>
      <div className="quote-team-workflow-grid">
        <div className="quote-team-card">
          <header>
            <span>Elena</span>
            <small>Amministrazione</small>
          </header>
          <p>
            Acconto 30%: <strong>€ {workflow.invoice.depositAmount.toLocaleString("it-IT")}</strong>
          </p>
          <small>Scadenza acconto: {workflow.invoice.dueDate}</small>
        </div>
        <div className="quote-team-card">
          <header>
            <span>Marta</span>
            <small>Ufficio tecnico</small>
          </header>
          <p>
            Distinta: <strong>{workflow.procurement.itemsCount} voci</strong>
          </p>
          <small>
            Stima fornitori: € {workflow.procurement.estimatedSupplierCost.toLocaleString("it-IT")}
          </small>
        </div>
        <div className="quote-team-card">
          <header>
            <span>Sofia</span>
            <small>Segreteria</small>
          </header>
          <p>
            Email pronta: <strong>{workflow.clientCare.emailSubject}</strong>
          </p>
          <small>Recall cliente: {workflow.clientCare.recallDate}</small>
        </div>
      </div>
      <button type="button" className="button primary" onClick={applyWorkflow}>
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
    try {
      const response = await analyzeFn({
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
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: response.reply,
          proposal: response.proposal,
        },
      ]);
      if (response.warning) setWarning(response.warning);
      setMessage("");
      setAttachments([]);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "L’analisi non è riuscita. Riprova con meno allegati.",
      );
    } finally {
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
