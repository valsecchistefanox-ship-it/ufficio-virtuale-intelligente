import { useState, type FormEvent } from "react";
import { ArrowRight, Check, MessageSquare, Plus, Users } from "lucide-react";
import { assistants, type AssistantId } from "@/lib/office/model";
import { defaultHandoffTemplates, type TeamHandoff } from "@/lib/office/collaboration";
import type { WorkspaceExtensions } from "@/lib/office/workspace-store";

type Handoff = WorkspaceExtensions["handoffs"][number];
type HandoffStatus = TeamHandoff["status"];

interface TeamCollaborationHubProps {
  handoffs: WorkspaceExtensions["handoffs"];
  error?: string;
  onOpenChat: (target: AssistantId, prompt: string) => void;
  onAddHandoff: (handoff: Handoff) => boolean | Promise<boolean>;
  onCycleStatus: (id: string) => void | Promise<void>;
}

const statusClass: Record<HandoffStatus, string> = {
  "Da prendere in carico": "neutral",
  "In lavorazione": "blue",
  Completato: "green",
};

const nextStatusLabel: Record<HandoffStatus, string> = {
  "Da prendere in carico": "Prendi in carico",
  "In lavorazione": "Segna completato",
  Completato: "Riapri",
};

function assistantName(id: AssistantId): string {
  return assistants.find((assistant) => assistant.id === id)?.name ?? id;
}

function formatCreatedAt(value: string): string {
  const [date = "", time] = value.split("T");
  return time ? `${date} · ${time.slice(0, 5)}` : date;
}

export function TeamCollaborationHub({
  handoffs,
  error,
  onOpenChat,
  onAddHandoff,
  onCycleStatus,
}: TeamCollaborationHubProps) {
  const [from, setFrom] = useState<AssistantId>("sofia");
  const [to, setTo] = useState<AssistantId>("giulia");
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [relatedClient, setRelatedClient] = useState("");
  const [relatedJob, setRelatedJob] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [statusPendingId, setStatusPendingId] = useState<string | null>(null);

  const cycleStatus = async (id: string) => {
    if (statusPendingId) return;
    setStatusPendingId(id);
    try {
      await onCycleStatus(id);
    } finally {
      setStatusPendingId(null);
    }
  };

  const createFromTemplate = async (template: (typeof defaultHandoffTemplates)[number]) => {
    if (pending) return;
    setPending(true);
    try {
      await onAddHandoff({
        id: crypto.randomUUID(),
        from: template.from,
        to: template.to,
        title: template.title,
        context: template.prompt,
        status: "Da prendere in carico",
        createdAt: new Date().toISOString(),
      });
    } finally {
      setPending(false);
    }
  };

  const submitHandoff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const cleanTitle = title.trim();
    const cleanContext = context.trim();

    if (!cleanTitle) {
      setFormError("Inserisci un titolo per il passaggio di consegne.");
      return;
    }
    if (!cleanContext) {
      setFormError("Descrivi il contesto del passaggio di consegne.");
      return;
    }
    if (from === to) {
      setFormError("Scegli una collega diversa da quella che passa l’incarico.");
      return;
    }

    setPending(true);
    try {
      const created = await onAddHandoff({
        id: crypto.randomUUID(),
        from,
        to,
        title: cleanTitle,
        context: cleanContext,
        ...(relatedClient.trim() ? { relatedClient: relatedClient.trim() } : {}),
        ...(relatedJob.trim() ? { relatedJob: relatedJob.trim() } : {}),
        status: "Da prendere in carico",
        createdAt: new Date().toISOString(),
      });
      if (!created) return;
      setTitle("");
      setContext("");
      setRelatedClient("");
      setRelatedJob("");
      setFormError("");
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="panel" style={{ padding: "1.1rem" }}>
      <div className="panel-heading">
        <h2>
          <Users size={18} />
          Collaborazione tra colleghe
        </h2>
        <span className="count-pill">{handoffs.length}</span>
      </div>
      <p className="muted">
        Passa un incarico a una collega con il contesto necessario. Le impiegate inoltrano
        automaticamente alle colleghe competenti il contesto delle richieste; ogni azione resta una
        bozza in attesa della tua conferma.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "1rem",
          marginTop: "1rem",
        }}
      >
        <div>
          <h3>Passaggi di consegne</h3>
          {handoffs.length === 0 ? (
            <p className="muted">Nessun passaggio aperto al momento.</p>
          ) : (
            <div style={{ display: "grid", gap: "0.65rem" }}>
              {handoffs.map((handoff) => (
                <article
                  key={handoff.id}
                  style={{
                    border: "1px solid #e9e5dc",
                    borderRadius: "0.75rem",
                    padding: "0.8rem",
                    background: "#faf8f3",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "0.5rem",
                    }}
                  >
                    <strong>{handoff.title}</strong>
                    <span className={`badge ${statusClass[handoff.status]}`}>
                      <span />
                      {handoff.status}
                    </span>
                  </div>
                  <p className="muted" style={{ margin: "0.35rem 0" }}>
                    {assistantName(handoff.from)} <ArrowRight size={13} />{" "}
                    {assistantName(handoff.to)}
                  </p>
                  <p style={{ margin: "0.35rem 0", whiteSpace: "pre-wrap" }}>{handoff.context}</p>
                  {(handoff.relatedClient || handoff.relatedJob) && (
                    <p className="muted" style={{ margin: "0.35rem 0" }}>
                      {handoff.relatedClient ? `Cliente: ${handoff.relatedClient}` : ""}
                      {handoff.relatedClient && handoff.relatedJob ? " · " : ""}
                      {handoff.relatedJob ? `Lavoro: ${handoff.relatedJob}` : ""}
                    </p>
                  )}
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      marginTop: "0.6rem",
                    }}
                  >
                    <small className="muted">{formatCreatedAt(handoff.createdAt)}</small>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                      <button
                        type="button"
                        className="button"
                        onClick={() =>
                          onOpenChat(handoff.to, `${handoff.title}\n\n${handoff.context}`)
                        }
                      >
                        <MessageSquare size={14} />
                        Apri chat di {assistantName(handoff.to)}
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={statusPendingId === handoff.id}
                        onClick={() => void cycleStatus(handoff.id)}
                      >
                        {handoff.status === "Completato" ? (
                          <ArrowRight size={14} />
                        ) : (
                          <Check size={14} />
                        )}
                        {nextStatusLabel[handoff.status]}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div>
          <h3>Template rapidi</h3>
          <div style={{ display: "grid", gap: "0.65rem" }}>
            {defaultHandoffTemplates.map((template) => (
              <article
                key={template.title}
                style={{
                  border: "1px solid #e9e5dc",
                  borderRadius: "0.75rem",
                  padding: "0.8rem",
                  background: "#ffffff",
                }}
              >
                <strong>{template.title}</strong>
                <p className="muted" style={{ margin: "0.35rem 0" }}>
                  {assistantName(template.from)} <ArrowRight size={13} />{" "}
                  {assistantName(template.to)}
                </p>
                <p style={{ margin: "0.35rem 0" }}>{template.prompt}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                  <button
                    type="button"
                    className="button"
                    onClick={() => onOpenChat(template.to, template.prompt)}
                  >
                    <MessageSquare size={14} />
                    Apri chat di {assistantName(template.to)}
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    disabled={pending}
                    onClick={() => void createFromTemplate(template)}
                  >
                    <Plus size={14} />
                    Crea passaggio
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>

      <form className="office-form" onSubmit={submitHandoff} style={{ marginTop: "1.25rem" }}>
        <h3>Nuovo passaggio di consegne</h3>
        <div className="form-grid">
          <label>
            Da
            <select value={from} onChange={(event) => setFrom(event.target.value as AssistantId)}>
              {assistants.map((assistant) => (
                <option key={assistant.id} value={assistant.id}>
                  {assistant.name} · {assistant.role}
                </option>
              ))}
            </select>
          </label>
          <label>
            A
            <select value={to} onChange={(event) => setTo(event.target.value as AssistantId)}>
              {assistants.map((assistant) => (
                <option key={assistant.id} value={assistant.id}>
                  {assistant.name} · {assistant.role}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Titolo
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Es. Rilievo misure per Box doccia"
          />
        </label>
        <label>
          Contesto
          <textarea
            required
            rows={3}
            value={context}
            onChange={(event) => setContext(event.target.value)}
            placeholder="Indica cosa serve, i dati già raccolti e i controlli da fare."
          />
        </label>
        <div className="form-grid">
          <label>
            Cliente collegato (opzionale)
            <input
              value={relatedClient}
              onChange={(event) => setRelatedClient(event.target.value)}
              placeholder="Nome cliente"
            />
          </label>
          <label>
            Lavoro collegato (opzionale)
            <input
              value={relatedJob}
              onChange={(event) => setRelatedJob(event.target.value)}
              placeholder="Titolo lavoro o preventivo"
            />
          </label>
        </div>
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="modal-actions" style={{ justifyContent: "flex-start" }}>
          <button type="submit" className="button primary" disabled={pending}>
            <Plus size={15} />
            {pending ? "Salvataggio…" : "Crea passaggio"}
          </button>
        </div>
      </form>
    </section>
  );
}
