import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileText, Image as ImageIcon, Paperclip, Sparkles, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { analyzeSurvey } from "@/lib/survey.functions";
import { validateSurveyFiles, type SurveyAttachment } from "@/lib/office/attachments";
import { emptyEntry, type EntryInput } from "@/lib/office/model";

const BUCKET = "survey-attachments";
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,text/plain";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-120);
}

export function SurveyAttachmentsPanel({
  entry,
  demo,
  onAppendNotes,
  onNotice,
  onAttachmentsChange,
}: {
  entry: EntryInput;
  demo: boolean;
  onAppendNotes: (text: string) => void;
  onNotice: (text: string, tone?: "success" | "error") => void;
  onAttachmentsChange?: (attachments: SurveyAttachment[]) => void;
}) {
  const analyzeFn = useServerFn(analyzeSurvey);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadedRef = useRef(new Map<File, SurveyAttachment>());
  const [files, setFiles] = useState<File[]>([]);
  const [request, setRequest] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const currentAttachments = (nextFiles: File[]) =>
    nextFiles
      .map((file) => uploadedRef.current.get(file))
      .filter((item): item is SurveyAttachment => Boolean(item));

  const addFiles = (selected: FileList | null) => {
    if (!selected?.length || pending) return;
    const incoming = Array.from(selected);
    try {
      validateSurveyFiles(
        incoming.map((file) => ({ size: file.size, type: file.type })),
        files.length,
      );
    } catch (validationError) {
      onNotice(
        validationError instanceof Error ? validationError.message : "File non validi.",
        "error",
      );
      return;
    }
    setFiles((current) => [...current, ...incoming]);
  };

  const removeFile = (index: number) => {
    if (pending) return;
    const removed = files[index];
    if (!removed) return;
    const nextFiles = files.filter((_, position) => position !== index);
    setFiles(nextFiles);
    const attachment = uploadedRef.current.get(removed);
    if (!attachment || nextFiles.includes(removed)) return;
    uploadedRef.current.delete(removed);
    onAttachmentsChange?.(currentAttachments(nextFiles));
    if (demo) return;
    void supabase.storage
      .from(BUCKET)
      .remove([attachment.path])
      .then(({ error: removeError }) => {
        if (removeError) console.warn("Survey attachment cleanup failed", removeError.message);
      })
      .catch((cleanupError) => {
        console.warn("Survey attachment cleanup failed", cleanupError);
      });
  };

  const analyze = async () => {
    if (pending) return;
    if (!files.length) {
      setError("Allega almeno una foto, un PDF o una nota del sopralluogo.");
      return;
    }
    if (!request.trim()) {
      setError("Indica cosa deve estrarre l’impiegata (misure, voci, dubbi).");
      return;
    }
    if (demo) {
      setError(
        "Il caricamento su Storage è disponibile nel tuo ufficio autenticato, non nella demo.",
      );
      return;
    }
    setError("");
    setPending(true);
    const uploaded: SurveyAttachment[] = [];
    const newlyUploaded: SurveyAttachment[] = [];
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      if (authError || !userId) throw new Error("Accedi al tuo ufficio per caricare gli allegati.");
      for (const file of files) {
        const cached = uploadedRef.current.get(file);
        if (cached) {
          uploaded.push(cached);
          continue;
        }
        const path = `${userId}/${crypto.randomUUID()}-${safeName(file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from(BUCKET)
          .upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) {
          throw new Error(`Caricamento di «${file.name}» non riuscito: ${uploadError.message}`);
        }
        const attachment: SurveyAttachment = {
          name: file.name,
          path,
          type: file.type as SurveyAttachment["type"],
          size: file.size,
        };
        uploadedRef.current.set(file, attachment);
        uploaded.push(attachment);
        newlyUploaded.push(attachment);
      }
      onAttachmentsChange?.(uploaded);
      const result = await analyzeFn({
        data: {
          entry: { ...entry, kind: "lavori" },
          attachments: uploaded,
          request: request.trim(),
          assistantId: "marta",
        },
      });
      if (result.error) {
        setError(result.error);
        onNotice(result.error, "error");
        return;
      }
      setAnalysis(result.text);
      onNotice("Analisi tecnica completata: controlla i dati mancanti prima di confermare.");
    } catch (analysisError) {
      if (newlyUploaded.length > 0) {
        const paths = newlyUploaded.map((file) => file.path);
        try {
          const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths);
          if (removeError) console.warn("Survey attachment cleanup failed", removeError.message);
          else {
            for (const [file, attachment] of uploadedRef.current) {
              if (paths.includes(attachment.path)) uploadedRef.current.delete(file);
            }
            onAttachmentsChange?.(currentAttachments(files));
          }
        } catch (cleanupError) {
          console.warn("Survey attachment cleanup failed", cleanupError);
        }
      }
      setError(analysisError instanceof Error ? analysisError.message : "Analisi non riuscita.");
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="quote-assistant" aria-label="Allegati e analisi sopralluogo">
      <div className="quote-assistant-body" style={{ paddingTop: "0.9rem" }}>
        <strong>
          <Paperclip size={15} /> Carica file o foto del sopralluogo
        </strong>
        <p className="muted" style={{ margin: 0 }}>
          JPG, PNG, WebP, PDF o TXT · massimo 6 file, 10 MB ciascuno. L’impiegata tecnica estrae
          misure documentate e propone le voci, senza inventare quote.
        </p>
        <div className="quote-dropzone">
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            accept={ACCEPT}
            multiple
            aria-label="Seleziona file o foto del sopralluogo"
            disabled={pending}
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
          >
            <Paperclip size={15} />
            Scegli file
          </button>
        </div>
        {files.length > 0 && (
          <ul className="quote-attachment-list" aria-label="File selezionati">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                {file.type.startsWith("image/") ? <ImageIcon size={18} /> : <FileText size={18} />}
                <span>
                  <strong>{file.name}</strong>
                  <small>
                    {formatBytes(file.size)} · {file.type || "file"}
                  </small>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Rimuovi ${file.name}`}
                  disabled={pending}
                  onClick={() => removeFile(index)}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label>
          Cosa deve estrarre l’impiegata
          <textarea
            rows={2}
            value={request}
            onChange={(event) => setRequest(event.target.value)}
            placeholder="Es. Misure dei vani, tipo di serramento e voci di listino per il preventivo."
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {analysis && (
          <div className="confirmation-summary">
            <strong>Analisi dell’impiegata tecnica</strong>
            <p className="preserve-lines">{analysis}</p>
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                onClick={() => {
                  onAppendNotes(analysis);
                  onNotice("Analisi aggiunta alle note del rilievo.");
                }}
              >
                <CheckIcon /> Aggiungi alle note del rilievo
              </button>
              <button type="button" className="button" onClick={() => setAnalysis("")}>
                <X size={14} /> Chiudi analisi
              </button>
            </div>
          </div>
        )}
        <button
          type="button"
          className="button primary"
          disabled={pending}
          onClick={() => void analyze()}
        >
          <Sparkles size={15} />
          {pending ? "Analisi in corso…" : "Analizza con Impiegata Tecnica"}
        </button>
      </div>
    </section>
  );
}

function CheckIcon() {
  return <Sparkles size={14} />;
}
