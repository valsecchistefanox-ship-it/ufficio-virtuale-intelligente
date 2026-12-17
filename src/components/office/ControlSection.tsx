import { useRef, useState, type FormEvent } from "react";
import {
  Activity,
  BarChart3,
  Download,
  ExternalLink,
  FileArchive,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
} from "lucide-react";
import { money, type OfficeData } from "@/lib/office/model";
import {
  buildCsvExport,
  buildOfficeBackupPayload,
  computeEconomicsReport,
  getClientHistory,
} from "@/lib/office/workflows";
import { parseOfficeBackup, type OfficeBackup, type RestoreOutcome } from "@/lib/office/backup";
import {
  isSafeHttpUrl,
  type OfficeDocument,
  type WorkspaceExtensions,
} from "@/lib/office/workspace-store";

interface ControlSectionProps {
  office: OfficeData;
  extensions: WorkspaceExtensions;
  today: string;
  onUpdateExtensions: (
    updater: (prev: WorkspaceExtensions) => WorkspaceExtensions,
    activity?: { actor: string; action: string; detail: string },
  ) => boolean;
  onNotice: (msg: string, tone?: "success" | "error") => void;
  onRestoreBackup: (backup: OfficeBackup) => Promise<RestoreOutcome>;
}

type ControlTab = "economia" | "documenti" | "automazioni";

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Revoke on the next task: some browsers cancel a download revoked too early.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ControlSection({
  office,
  extensions,
  today,
  onUpdateExtensions,
  onNotice,
  onRestoreBackup,
}: ControlSectionProps) {
  const [tab, setTab] = useState<ControlTab>("economia");
  const [docTitle, setDocTitle] = useState("");
  const [docCat, setDocCat] = useState<OfficeDocument["category"]>("Preventivo PDF");
  const [docRelated, setDocRelated] = useState(office.items.clienti[0]?.title ?? "");
  const [docNotes, setDocNotes] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docQuery, setDocQuery] = useState("");
  const [portalClientId, setPortalClientId] = useState(office.items.clienti[0]?.id ?? "");
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [restorePreview, setRestorePreview] = useState<{
    backup: OfficeBackup;
    fileName: string;
    total: number;
  } | null>(null);
  const [restorePending, setRestorePending] = useState(false);

  const report = computeEconomicsReport(office, today);
  const selectedClient = office.items.clienti.find((c) => c.id === portalClientId);
  const portalHistory = selectedClient ? getClientHistory(office, selectedClient) : null;

  const addDocument = (e: FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    const url = docUrl.trim();
    if (url && !isSafeHttpUrl(url)) {
      onNotice("Inserisci un link valido che inizi con http:// o https://.", "error");
      return;
    }
    const item: OfficeDocument = {
      id: crypto.randomUUID(),
      title: docTitle.trim(),
      category: docCat,
      relatedTo: docRelated.trim(),
      createdAt: today,
      notes: docNotes.trim(),
      url,
    };
    const saved = onUpdateExtensions(
      (prev) => ({ ...prev, documents: [item, ...prev.documents] }),
      {
        actor: "Archivio documentale",
        action: "Registrato documento",
        detail: `${item.category}: ${item.title}`,
      },
    );
    if (!saved) return;
    setDocTitle("");
    setDocNotes("");
    setDocUrl("");
    onNotice("Documento registrato nell’archivio locale.");
  };

  const removeDocument = (doc: OfficeDocument) => {
    const saved = onUpdateExtensions(
      (prev) => ({
        ...prev,
        documents: prev.documents.filter((item) => item.id !== doc.id),
      }),
      {
        actor: "Archivio documentale",
        action: "Rimosso documento",
        detail: `${doc.category}: ${doc.title}`,
      },
    );
    if (!saved) return;
    onNotice("Documento rimosso dall’archivio locale.");
  };

  const handleBackupFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const backup = parseOfficeBackup(await file.text());
      const total = Object.values(backup.items).reduce((sum, list) => sum + list.length, 0);
      setRestorePreview({ backup, fileName: file.name, total });
    } catch (error) {
      setRestorePreview(null);
      onNotice(error instanceof Error ? error.message : "Backup non valido.", "error");
    }
  };

  const runRestore = async () => {
    if (!restorePreview) return;
    setRestorePending(true);
    try {
      const outcome = await onRestoreBackup(restorePreview.backup);
      const parts: string[] = [];
      if (outcome.imported) {
        parts.push(
          outcome.imported === 1 ? "1 scheda importata" : `${outcome.imported} schede importate`,
        );
      }
      if (outcome.duplicates) {
        parts.push(
          outcome.duplicates === 1
            ? "1 scheda già presente"
            : `${outcome.duplicates} schede già presenti`,
        );
      }
      if (outcome.failed) {
        parts.push(
          outcome.failed === 1
            ? "1 scheda non importata"
            : `${outcome.failed} schede non importate`,
        );
      }
      if (outcome.extensions) {
        parts.push(
          outcome.extensions === 1
            ? "1 voce locale ripristinata"
            : `${outcome.extensions} voci locali ripristinate`,
        );
      }
      const summary = parts.length
        ? `Ripristino completato: ${parts.join(", ")}.`
        : "Ripristino completato: nessuna scheda da importare.";
      const warningText = outcome.warnings.length
        ? ` ${outcome.warnings.slice(0, 2).join(" ")}`
        : "";
      onNotice(
        `${summary}${warningText}`,
        outcome.failed || outcome.warnings.length ? "error" : "success",
      );
      for (const warning of outcome.warnings) {
        console.warn("Office restore", warning);
      }
      setRestorePreview(null);
      if (backupInputRef.current) backupInputRef.current.value = "";
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Ripristino non riuscito.", "error");
    } finally {
      setRestorePending(false);
    }
  };

  const visibleDocuments = extensions.documents.filter((doc) => {
    const term = docQuery.trim().toLowerCase();
    if (!term) return true;
    return [doc.title, doc.category, doc.relatedTo, doc.notes]
      .join(" ")
      .toLowerCase()
      .includes(term);
  });

  return (
    <div className="ops-stack">
      <div className="subtabs" role="tablist" aria-label="Controllo e documenti">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "economia"}
          className={`subtab ${tab === "economia" ? "active" : ""}`}
          onClick={() => setTab("economia")}
        >
          <BarChart3 size={15} />
          Economia &amp; Marginalità
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "documenti"}
          className={`subtab ${tab === "documenti" ? "active" : ""}`}
          onClick={() => setTab("documenti")}
        >
          <FileArchive size={15} />
          Documenti &amp; Portale Cliente
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "automazioni"}
          className={`subtab ${tab === "automazioni" ? "active" : ""}`}
          onClick={() => setTab("automazioni")}
        >
          <Activity size={15} />
          Automazioni, Registro &amp; Backup
        </button>
      </div>

      {tab === "economia" && (
        <div className="ops-stack">
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-top">
                <span>Pipeline preventivi</span>
              </div>
              <strong>{money(report.pipelineOpen)}</strong>
              <div className="kpi-bottom">
                <span>In preparazione o inviati</span>
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-top">
                <span>Commesse attive &amp; chiuse</span>
              </div>
              <strong>{money(report.acceptedAndActive + report.closedTotal)}</strong>
              <div className="kpi-bottom">
                <span>Margine stimato: {report.marginPercent}%</span>
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-top">
                <span>Margine lordo stimato</span>
              </div>
              <strong>{money(report.estimatedMargin)}</strong>
              <div className="kpi-bottom">
                <span>Costi stimati: {money(report.estimatedDirectCost)}</span>
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-top">
                <span>Incassato vs Scaduto</span>
              </div>
              <strong>{money(report.invoicedPaid)}</strong>
              <div className={`kpi-bottom ${report.overdueCount ? "warning-text" : ""}`}>
                <span>
                  Scaduto: {money(report.overdueAmount)} ({report.overdueCount})
                </span>
              </div>
            </div>
          </div>

          <section className="panel ops-card">
            <h2>Ripartizione per categoria lavori</h2>
            <div className="table-scroll">
              <table className="office-table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>Numero lavori</th>
                    <th>Volume totale (esclusi persi)</th>
                    <th>Confermato / Chiuso</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byCategory.map((c) => (
                    <tr key={c.category}>
                      <td>
                        <strong>{c.category}</strong>
                      </td>
                      <td>{c.jobsCount}</td>
                      <td className="amount-cell">{money(c.totalAmount)}</td>
                      <td className="amount-cell">{money(c.acceptedAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === "documenti" && (
        <div className="dashboard-columns">
          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>Archivio documentale ({extensions.documents.length})</h2>
            </div>
            <div className="office-form" style={{ marginBottom: "0.75rem" }}>
              <label>
                Cerca nell’archivio
                <input
                  value={docQuery}
                  onChange={(e) => setDocQuery(e.target.value)}
                  placeholder="Titolo, categoria, cliente o note…"
                />
              </label>
            </div>
            <div className="ops-list">
              {visibleDocuments.length === 0 ? (
                <p className="muted">
                  {extensions.documents.length === 0
                    ? "Nessun documento registrato. Aggiungi il primo riferimento qui sotto."
                    : "Nessun documento corrisponde alla ricerca."}
                </p>
              ) : (
                visibleDocuments.map((doc) => (
                  <article key={doc.id} className="ops-item">
                    <div>
                      <strong>{doc.title}</strong>
                      <p className="muted">
                        {doc.category} · {doc.relatedTo || "Generale"} · {doc.createdAt}
                      </p>
                      {doc.notes && <small>{doc.notes}</small>}
                    </div>
                    <div className="ops-item-actions">
                      {doc.url && isSafeHttpUrl(doc.url) && (
                        <a
                          className="button"
                          href={doc.url.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={14} />
                          Apri file
                        </a>
                      )}
                      <button type="button" className="button" onClick={() => removeDocument(doc)}>
                        Rimuovi
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
            <form className="office-form ops-subform" onSubmit={addDocument}>
              <h3>Registra documento</h3>
              <p className="muted">
                L’archivio conserva i riferimenti e il link al file: nessun documento viene caricato
                sui server.
              </p>
              <label>
                Titolo documento
                <input required value={docTitle} onChange={(e) => setDocTitle(e.target.value)} />
              </label>
              <div className="form-grid">
                <label>
                  Tipologia
                  <select
                    value={docCat}
                    onChange={(e) => setDocCat(e.target.value as OfficeDocument["category"])}
                  >
                    <option>Preventivo PDF</option>
                    <option>Rilievo</option>
                    <option>Ordine fornitore</option>
                    <option>Fattura interna</option>
                    <option>Garanzia</option>
                    <option>Altro</option>
                  </select>
                </label>
                <label>
                  Cliente / Lavoro
                  <input value={docRelated} onChange={(e) => setDocRelated(e.target.value)} />
                </label>
              </div>
              <label>
                Link al file (opzionale)
                <input
                  type="url"
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  placeholder="https://…"
                />
              </label>
              <label>
                Note / Percorso riferimento
                <input value={docNotes} onChange={(e) => setDocNotes(e.target.value)} />
              </label>
              <button type="submit" className="button">
                <Plus size={15} />
                Registra documento
              </button>
            </form>
          </section>

          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <UserCheck size={18} />
                Portale Cliente (Anteprima isolata)
              </h2>
            </div>
            <p className="muted">
              Seleziona un cliente per generare il riepilogo dedicato dei suoi lavori, appuntamenti
              e scadenze, senza mostrare dati di altri clienti.
            </p>
            <div className="office-form">
              <label>
                Cliente
                <select value={portalClientId} onChange={(e) => setPortalClientId(e.target.value)}>
                  {office.items.clienti.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {portalHistory && (
              <div className="confirmation-summary" style={{ marginTop: "1rem" }}>
                <strong>Area riservata — {portalHistory.client.title}</strong>
                <p className="muted">
                  Lavori collegati: {portalHistory.jobs.length} · Appuntamenti:{" "}
                  {portalHistory.appointments.length} · Da saldare:{" "}
                  {money(portalHistory.totalReceivable)}
                </p>
                {portalHistory.jobs.map((j) => (
                  <p key={j.id}>
                    • {j.title}: <strong>{j.status}</strong> ({money(j.amount)})
                  </p>
                ))}
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    downloadTextFile(
                      `riepilogo-${portalHistory.client.title.toLowerCase().replaceAll(/\s+/g, "-")}.txt`,
                      [
                        `Ufficio: ${office.settings.name}`,
                        `Cliente: ${portalHistory.client.title}`,
                        `Lavori: ${portalHistory.jobs.map((j) => `${j.title} [${j.status}] ${money(j.amount)}`).join("; ") || "Nessuno"}`,
                        `Appuntamenti: ${portalHistory.appointments.map((a) => `${a.date} ${a.time} ${a.title}`).join("; ") || "Nessuno"}`,
                        `Saldo aperto: ${money(portalHistory.totalReceivable)}`,
                      ].join("\n"),
                      "text/plain;charset=utf-8",
                    );
                    onNotice("Riepilogo cliente esportato.");
                  }}
                >
                  <ExternalLink size={14} />
                  Esporta riepilogo cliente
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "automazioni" && (
        <div className="dashboard-columns">
          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <Sparkles size={18} />
                Automazioni descrittive (non eseguite)
              </h2>
            </div>
            <div className="safety-note" style={{ marginBottom: "0.75rem" }}>
              <ShieldCheck size={15} />
              <span>
                Ogni automazione propone bozze o passaggi di consegne: nessuna scrittura o invio
                avviene senza la tua conferma.
              </span>
            </div>
            <div className="ops-list">
              {extensions.automations.map((rule) => (
                <article key={rule.id} className="ops-item">
                  <div>
                    <strong>{rule.name}</strong>
                    <p className="muted">
                      Quando: {rule.trigger} → Azione: {rule.action}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`button ${rule.enabled ? "primary" : ""}`}
                    aria-pressed={rule.enabled}
                    aria-label={`${rule.enabled ? "Disattiva" : "Attiva"} ${rule.name}`}
                    onClick={() => {
                      const saved = onUpdateExtensions(
                        (prev) => ({
                          ...prev,
                          automations: prev.automations.map((r) =>
                            r.id === rule.id ? { ...r, enabled: !r.enabled } : r,
                          ),
                        }),
                        {
                          actor: "Regole ufficio",
                          action: rule.enabled ? "Disattivata regola" : "Attivata regola",
                          detail: rule.name,
                        },
                      );
                      if (saved) {
                        onNotice(
                          `${rule.name}: regola ${rule.enabled ? "disattivata" : "attivata"} (solo descrittiva).`,
                        );
                      }
                    }}
                  >
                    {rule.enabled ? "Disattiva" : "Attiva"}
                  </button>
                </article>
              ))}
            </div>
            <p className="muted" style={{ marginTop: "0.75rem" }}>
              Le regole sono descrittive: nessun motore esegue azioni in autonomia. Attivarle o
              disattivarle non invia email e non modifica le schede; le proposte arrivano dalle
              segnalazioni e dall’AI, con la tua conferma.
            </p>

            <div className="ops-subform">
              <h3>Backup ed esportazione dati</h3>
              <p className="muted">
                Esporta tutti i dati del tuo ufficio in JSON oppure scarica i CSV singoli.
              </p>
              <div className="pipeline-actions">
                <button
                  type="button"
                  className="button primary"
                  onClick={() => {
                    downloadTextFile(
                      `backup-ufficio-${today}.json`,
                      buildOfficeBackupPayload(office, extensions),
                      "application/json;charset=utf-8",
                    );
                    onNotice("Backup completo dell'ufficio scaricato.");
                  }}
                >
                  <Download size={15} />
                  Backup completo JSON
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    downloadTextFile(
                      `clienti-${today}.csv`,
                      buildCsvExport("clienti", office.items.clienti),
                      "text/csv;charset=utf-8",
                    );
                    onNotice("Esportazione CSV clienti completata.");
                  }}
                >
                  CSV Clienti
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    downloadTextFile(
                      `lavori-${today}.csv`,
                      buildCsvExport("lavori", office.items.lavori),
                      "text/csv;charset=utf-8",
                    );
                    onNotice("Esportazione CSV lavori completata.");
                  }}
                >
                  CSV Lavori
                </button>
              </div>

              <h3 style={{ marginTop: "1.5rem" }}>Ripristino da backup</h3>
              <p className="muted">
                Seleziona un file JSON esportato da questo ufficio. Il ripristino aggiunge le schede
                mancanti e non sovrascrive quelle esistenti.
              </p>
              <div className="pipeline-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => backupInputRef.current?.click()}
                  disabled={restorePending}
                >
                  <Upload size={15} />
                  Scegli file di backup
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  aria-label="File di backup JSON"
                  onChange={(e) => {
                    void handleBackupFile(e.target.files?.[0]);
                  }}
                />
              </div>
              {restorePreview && (
                <div className="confirmation-summary" style={{ marginTop: "1rem" }}>
                  <strong>Backup pronto: {restorePreview.fileName}</strong>
                  <p className="muted">
                    {restorePreview.total} schede nel file
                    {restorePreview.backup.exportedAt
                      ? ` · esportato il ${restorePreview.backup.exportedAt.slice(0, 10)}`
                      : ""}
                  </p>
                  <ul className="backup-preview">
                    {(
                      Object.entries(restorePreview.backup.items) as Array<[string, unknown[]]>
                    ).map(([kind, list]) =>
                      list.length > 0 ? (
                        <li key={kind}>
                          {kind}: {list.length}
                        </li>
                      ) : null,
                    )}
                    {restorePreview.backup.extensions && (
                      <li>
                        voci locali:{" "}
                        {Object.values(restorePreview.backup.extensions).reduce(
                          (sum, list) => sum + list.length,
                          0,
                        )}
                      </li>
                    )}
                  </ul>
                  <p className="muted">
                    Le schede già presenti vengono riconosciute e saltate. Le impostazioni e le
                    istruzioni delle impiegate vengono aggiornate con i valori del backup.
                  </p>
                  <div className="pipeline-actions">
                    <button
                      type="button"
                      className="button"
                      disabled={restorePending}
                      onClick={() => {
                        setRestorePreview(null);
                        if (backupInputRef.current) {
                          backupInputRef.current.value = "";
                        }
                      }}
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      className="button primary"
                      disabled={restorePending}
                      onClick={() => void runRestore()}
                    >
                      {restorePending ? "Ripristino…" : "Ripristina ora"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <Activity size={18} />
                Registro attività ({extensions.activities.length})
              </h2>
            </div>
            {extensions.activities.length === 0 ? (
              <p className="muted">Nessuna attività registrata finora.</p>
            ) : (
              <div className="ops-list">
                {extensions.activities.slice(0, 20).map((act) => (
                  <article key={act.id} className="ops-item">
                    <div>
                      <strong>{act.action}</strong>
                      <p>{act.detail}</p>
                      <small className="muted">
                        {act.actor} · {act.at.replace("T", " ").slice(0, 16)}
                      </small>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
