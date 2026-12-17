import { CalendarDays, FileText, Mail, Pencil, Phone, Plus, Wallet } from "lucide-react";
import { Modal } from "./Modal";
import { dateLabel, money, type Entry, type EntryInput, type OfficeData } from "@/lib/office/model";
import { draftFromClient, getClientHistory, normalizeClientName } from "@/lib/office/workflows";
import type { WorkspaceExtensions } from "@/lib/office/workspace-store";

interface ClientDossierModalProps {
  client: Entry;
  office: OfficeData;
  extensions: WorkspaceExtensions;
  today: string;
  onClose: () => void;
  onEditEntry: (entry: EntryInput) => void;
}

export function ClientDossierModal({
  client,
  office,
  extensions,
  today,
  onClose,
  onEditEntry,
}: ClientDossierModalProps) {
  const history = getClientHistory(office, client);
  const normalizedClient = normalizeClientName(client.title);
  const clientSurveys = extensions.surveys.filter(
    (s) => normalizeClientName(s.clientName) === normalizedClient,
  );
  const clientTickets = extensions.afterSales.filter(
    (t) => normalizeClientName(t.clientName) === normalizedClient,
  );

  return (
    <Modal title={`Scheda cliente: ${client.title}`} onClose={onClose}>
      <span className="eyebrow">CRM · SCHEDA CLIENTE COMPLETA</span>
      <h2>{client.title}</h2>
      <p className="muted">{client.detail || "Indirizzo non indicato"}</p>

      <div className="dossier-contacts">
        {client.phone ? (
          <a className="button" href={`tel:${client.phone}`}>
            <Phone size={15} />
            {client.phone}
          </a>
        ) : (
          <span className="muted">Telefono assente</span>
        )}
        {client.email ? (
          <a className="button" href={`mailto:${client.email}`}>
            <Mail size={15} />
            {client.email}
          </a>
        ) : (
          <span className="muted">Email assente</span>
        )}
        <button type="button" className="button" onClick={() => onEditEntry(client)}>
          <Pencil size={15} />
          Modifica anagrafica
        </button>
      </div>

      {client.notes && (
        <div className="confirmation-summary">
          <strong>Note cliente</strong>
          <p className="preserve-lines">{client.notes}</p>
        </div>
      )}

      <div className="dossier-stats">
        <div>
          <small>Lavori / Preventivi</small>
          <strong>{money(history.totalQuoted)}</strong>
        </div>
        <div>
          <small>Da incassare</small>
          <strong>{money(history.totalReceivable)}</strong>
        </div>
        <div>
          <small>Appuntamenti</small>
          <strong>{history.appointments.length}</strong>
        </div>
        <div>
          <small>Rilievi &amp; Ticket</small>
          <strong>{clientSurveys.length + clientTickets.length}</strong>
        </div>
      </div>

      <div className="dossier-quick-actions">
        <button
          type="button"
          className="button"
          onClick={() => onEditEntry(draftFromClient(client, "lavori", today))}
        >
          <Plus size={14} />
          Preventivo
        </button>
        <button
          type="button"
          className="button"
          onClick={() => onEditEntry(draftFromClient(client, "agenda", today))}
        >
          <CalendarDays size={14} />
          Appuntamento
        </button>
        <button
          type="button"
          className="button"
          onClick={() => onEditEntry(draftFromClient(client, "fatture", today))}
        >
          <Wallet size={14} />
          Fattura interna
        </button>
        <button
          type="button"
          className="button"
          onClick={() => onEditEntry(draftFromClient(client, "email", today))}
        >
          <Mail size={14} />
          Bozza email
        </button>
      </div>

      <div className="dossier-history">
        <h3>
          <FileText size={15} /> Storico collegato ({history.jobs.length} lavori,{" "}
          {history.invoices.length} fatture, {history.appointments.length} appuntamenti)
        </h3>

        {history.jobs.length === 0 &&
        history.invoices.length === 0 &&
        history.appointments.length === 0 &&
        history.emails.length === 0 ? (
          <p className="muted">
            Nessuna scheda ancora collegata a questo cliente. Usa i pulsanti sopra per crearne una.
          </p>
        ) : (
          <ul className="dossier-list">
            {history.jobs.map((j) => (
              <li key={j.id}>
                <button type="button" className="text-link" onClick={() => onEditEntry(j)}>
                  [Lavoro · {j.status}] {j.title} — {money(j.amount)}
                </button>
              </li>
            ))}
            {history.appointments.map((a) => (
              <li key={a.id}>
                <button type="button" className="text-link" onClick={() => onEditEntry(a)}>
                  [Agenda · {dateLabel(a.date)} {a.time}] {a.title} ({a.status})
                </button>
              </li>
            ))}
            {history.invoices.map((f) => (
              <li key={f.id}>
                <button type="button" className="text-link" onClick={() => onEditEntry(f)}>
                  [Fattura · {f.status}] {f.title} — {money(f.amount)}
                </button>
              </li>
            ))}
            {history.emails.map((e) => (
              <li key={e.id}>
                <button type="button" className="text-link" onClick={() => onEditEntry(e)}>
                  [Bozza email] {e.title}
                </button>
              </li>
            ))}
            {clientSurveys.map((s) => (
              <li key={s.id} className="muted">
                [Rilievo · {s.status}] {s.jobTitle} — {s.dimensions}
              </li>
            ))}
            {clientTickets.map((t) => (
              <li key={t.id} className="muted">
                [Post-vendita · {t.status}] {t.issue}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
