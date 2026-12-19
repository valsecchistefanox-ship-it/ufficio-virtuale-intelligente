import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  Hammer,
  Package,
  Plus,
  Printer,
  Ruler,
  Sparkles,
  Truck,
  Wallet,
  Wrench,
} from "lucide-react";
import {
  money,
  emptyEntry,
  type Entry,
  type EntryInput,
  type OfficeData,
} from "@/lib/office/model";
import {
  appointmentDraftFromJob,
  invoiceDraftFromJob,
  nextJobStatus,
} from "@/lib/office/workflows";
import type {
  AfterSalesTicket,
  InstallationPlan,
  InventoryItem,
  Supplier,
  TechnicalSurvey,
  WorkspaceExtensions,
} from "@/lib/office/workspace-store";
import type { SurveyAttachment } from "@/lib/office/attachments";
import { SurveyAttachmentsPanel } from "./SurveyAttachmentsPanel";

interface OperationsSectionProps {
  office: OfficeData;
  extensions: WorkspaceExtensions;
  today: string;
  demo: boolean;
  onUpdateExtensions: (
    updater: (prev: WorkspaceExtensions) => WorkspaceExtensions,
    activity?: { actor: string; action: string; detail: string },
  ) => boolean;
  onNotice: (msg: string, tone?: "success" | "error") => void;
  onReviewEntry: (entry: EntryInput) => void;
  onPrintJob: (job: Entry) => void;
  onOpenConfigurator: () => void;
}

type OpTab = "pipeline" | "rilievi" | "fornitori" | "posa";

export function OperationsSection({
  office,
  extensions,
  today,
  demo,
  onUpdateExtensions,
  onNotice,
  onReviewEntry,
  onPrintJob,
  onOpenConfigurator,
}: OperationsSectionProps) {
  const [tab, setTab] = useState<OpTab>("pipeline");

  // Survey form
  const [surveyJob, setSurveyJob] = useState(office.items.lavori[0]?.title ?? "");
  const [surveyClient, setSurveyClient] = useState(office.items.lavori[0]?.detail ?? "");
  const [surveyDate, setSurveyDate] = useState(today);
  const [surveyDims, setSurveyDims] = useState("");
  const [surveyPhotos, setSurveyPhotos] = useState("");
  const [surveyNotes, setSurveyNotes] = useState("");
  const [surveyAttachments, setSurveyAttachments] = useState<SurveyAttachment[]>([]);
  const [surveyPanelKey, setSurveyPanelKey] = useState(0);

  // Supplier form
  const [supName, setSupName] = useState("");
  const [supCat, setSupCat] = useState("Serramenti");
  const [supPhone, setSupPhone] = useState("");
  const [supLead, setSupLead] = useState(14);

  // Inventory form
  const [invSku, setInvSku] = useState("");
  const [invName, setInvName] = useState("");
  const [invQty, setInvQty] = useState(5);
  const [invMin, setInvMin] = useState(3);

  // Installation & Ticket forms
  const [insJob, setInsJob] = useState(office.items.lavori[0]?.title ?? "");
  const [insDate, setInsDate] = useState(today);
  const [insCrew, setInsCrew] = useState("Squadra 1");
  const [ticClient, setTicClient] = useState(office.items.clienti[0]?.title ?? "");
  const [ticIssue, setTicIssue] = useState("");
  const [ticPriority, setTicPriority] = useState<"Normale" | "Alta">("Normale");

  const stageGroups = [
    {
      title: "Preventivi aperti",
      statuses: ["Preventivo", "Inviato"],
    },
    {
      title: "Ordini & Produzione",
      statuses: ["Accettato", "Ordinato", "In produzione"],
    },
    {
      title: "Posa & Chiusura",
      statuses: ["Posato", "Chiuso"],
    },
  ];

  const addSurvey = (e: FormEvent) => {
    e.preventDefault();
    if (!surveyJob.trim()) return;
    const item: TechnicalSurvey = {
      id: crypto.randomUUID(),
      jobTitle: surveyJob.trim(),
      clientName: surveyClient.trim(),
      date: surveyDate,
      dimensions: surveyDims.trim() || "Misure da rilevare",
      status: "Da eseguire",
      photoRefs: surveyPhotos.trim(),
      ...(surveyAttachments.length ? { attachments: surveyAttachments } : {}),
      notes: surveyNotes.trim(),
    };
    const saved = onUpdateExtensions((prev) => ({ ...prev, surveys: [item, ...prev.surveys] }), {
      actor: "Marta (Ufficio tecnico)",
      action: "Nuovo rilievo tecnico",
      detail: `${item.jobTitle} (${item.clientName || "cliente"})`,
    });
    if (!saved) return;
    setSurveyDims("");
    setSurveyPhotos("");
    setSurveyNotes("");
    setSurveyAttachments([]);
    setSurveyPanelKey((current) => current + 1);
    onNotice(`Rilievo salvato per ${item.jobTitle}.`);
  };

  const cycleSurveyStatus = (survey: TechnicalSurvey) => {
    const order: TechnicalSurvey["status"][] = ["Da eseguire", "Eseguito", "Verificato"];
    const nextStatus = order[(order.indexOf(survey.status) + 1) % order.length] ?? "Da eseguire";
    const saved = onUpdateExtensions(
      (prev) => ({
        ...prev,
        surveys: prev.surveys.map((s) => (s.id === survey.id ? { ...s, status: nextStatus } : s)),
      }),
      {
        actor: "Marta (Ufficio tecnico)",
        action: "Aggiornato stato rilievo",
        detail: `${survey.jobTitle}: ${nextStatus}`,
      },
    );
    if (saved) onNotice(`Rilievo «${survey.jobTitle}»: ${nextStatus}.`);
  };

  const addSupplier = (e: FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    const item: Supplier = {
      id: crypto.randomUUID(),
      name: supName.trim(),
      category: supCat,
      contact: "",
      phone: supPhone.trim(),
      email: "",
      leadTimeDays: supLead,
      notes: "",
    };
    const saved = onUpdateExtensions(
      (prev) => ({ ...prev, suppliers: [item, ...prev.suppliers] }),
      {
        actor: "Ufficio acquisti",
        action: "Nuovo fornitore",
        detail: item.name,
      },
    );
    if (!saved) return;
    setSupName("");
    setSupPhone("");
    onNotice(`Fornitore ${item.name} aggiunto.`);
  };

  const addInventory = (e: FormEvent) => {
    e.preventDefault();
    if (!invName.trim()) return;
    const item: InventoryItem = {
      id: crypto.randomUUID(),
      sku: invSku.trim() || `ART-${Date.now().toString().slice(-4)}`,
      name: invName.trim(),
      category: "Materiali",
      supplier: extensions.suppliers[0]?.name ?? "",
      quantity: invQty,
      minQuantity: invMin,
      unit: "pz",
    };
    const saved = onUpdateExtensions(
      (prev) => ({ ...prev, inventory: [item, ...prev.inventory] }),
      {
        actor: "Magazzino",
        action: "Nuovo articolo magazzino",
        detail: `${item.sku} · ${item.name}`,
      },
    );
    if (!saved) return;
    setInvSku("");
    setInvName("");
    onNotice(`Articolo ${item.name} aggiunto a magazzino.`);
  };

  const adjustInventory = (item: InventoryItem, delta: number) => {
    const nextQuantity = Math.max(0, item.quantity + delta);
    const saved = onUpdateExtensions(
      (prev) => ({
        ...prev,
        inventory: prev.inventory.map((i) =>
          i.id === item.id ? { ...i, quantity: nextQuantity } : i,
        ),
      }),
      {
        actor: "Magazzino",
        action: delta > 0 ? "Carico magazzino" : "Scarico magazzino",
        detail: `${item.sku} · ${item.name}: ${nextQuantity} ${item.unit}`,
      },
    );
    if (saved) onNotice(`${item.name}: ${nextQuantity} ${item.unit} disponibili.`);
  };

  const cycleInstallationStatus = (installation: InstallationPlan) => {
    const nextStatus: InstallationPlan["status"] =
      installation.status === "Pianificata"
        ? "In corso"
        : installation.status === "In corso"
          ? "Collaudata"
          : "Pianificata";
    const saved = onUpdateExtensions(
      (prev) => ({
        ...prev,
        installations: prev.installations.map((x) =>
          x.id === installation.id ? { ...x, status: nextStatus } : x,
        ),
      }),
      {
        actor: "Posa cantieri",
        action: "Aggiornato stato posa",
        detail: `${installation.jobTitle}: ${nextStatus}`,
      },
    );
    if (saved) onNotice(`Posa «${installation.jobTitle}»: ${nextStatus}.`);
  };

  const cycleTicketStatus = (ticket: AfterSalesTicket) => {
    const nextStatus: AfterSalesTicket["status"] =
      ticket.status === "Aperto"
        ? "Programmato"
        : ticket.status === "Programmato"
          ? "Risolto"
          : "Aperto";
    const saved = onUpdateExtensions(
      (prev) => ({
        ...prev,
        afterSales: prev.afterSales.map((t) =>
          t.id === ticket.id ? { ...t, status: nextStatus } : t,
        ),
      }),
      {
        actor: "Sofia (Post-vendita)",
        action: "Aggiornato stato ticket",
        detail: `${ticket.clientName}: ${nextStatus}`,
      },
    );
    if (saved) onNotice(`Ticket per ${ticket.clientName}: ${nextStatus}.`);
  };

  const addInstallation = (e: FormEvent) => {
    e.preventDefault();
    if (!insJob.trim()) return;
    const linked = office.items.lavori.find((j) => j.title === insJob);
    const plan: InstallationPlan = {
      id: crypto.randomUUID(),
      jobTitle: insJob.trim(),
      clientName: linked?.detail ?? "",
      date: insDate,
      crew: insCrew.trim() || "Squadra 1",
      status: "Pianificata",
      notes: "",
    };
    const saved = onUpdateExtensions(
      (prev) => ({ ...prev, installations: [plan, ...prev.installations] }),
      {
        actor: "Marta / Sofia",
        action: "Pianificata posa cantiere",
        detail: `${plan.jobTitle} · ${plan.date}`,
      },
    );
    if (!saved) return;
    onNotice(`Posa pianificata per ${plan.jobTitle}${plan.date ? ` il ${plan.date}` : ""}.`);
  };

  const addTicket = (e: FormEvent) => {
    e.preventDefault();
    if (!ticClient.trim() || !ticIssue.trim()) return;
    const ticket: AfterSalesTicket = {
      id: crypto.randomUUID(),
      clientName: ticClient.trim(),
      jobTitle: "",
      issue: ticIssue.trim(),
      priority: ticPriority,
      status: "Aperto",
      openedAt: today,
    };
    const saved = onUpdateExtensions(
      (prev) => ({ ...prev, afterSales: [ticket, ...prev.afterSales] }),
      {
        actor: "Sofia (Post-vendita)",
        action: "Aperto ticket assistenza",
        detail: `${ticket.clientName}: ${ticket.issue}`,
      },
    );
    if (!saved) return;
    setTicIssue("");
    onNotice(`Ticket post-vendita aperto per ${ticket.clientName}.`);
  };

  const lowStockCount = extensions.inventory.filter((i) => i.quantity <= i.minQuantity).length;

  return (
    <div className="ops-stack">
      <div className="subtabs" role="tablist" aria-label="Moduli operativi">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "pipeline"}
          className={`subtab ${tab === "pipeline" ? "active" : ""}`}
          onClick={() => setTab("pipeline")}
        >
          <Hammer size={15} />
          Commesse &amp; Pipeline ({office.items.lavori.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rilievi"}
          className={`subtab ${tab === "rilievi" ? "active" : ""}`}
          onClick={() => setTab("rilievi")}
        >
          <Ruler size={15} />
          Rilievi tecnici ({extensions.surveys.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "fornitori"}
          className={`subtab ${tab === "fornitori" ? "active" : ""}`}
          onClick={() => setTab("fornitori")}
        >
          <Package size={15} />
          Fornitori &amp; Magazzino
          {lowStockCount > 0 && <span className="pill-warn">{lowStockCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "posa"}
          className={`subtab ${tab === "posa" ? "active" : ""}`}
          onClick={() => setTab("posa")}
        >
          <Wrench size={15} />
          Posa &amp; Post-vendita ({extensions.installations.length + extensions.afterSales.length})
        </button>
      </div>

      {tab === "pipeline" && (
        <div className="ops-stack">
          <div className="panel ops-banner">
            <div>
              <h2>Dal preventivo alla commessa posata</h2>
              <p className="muted">
                Ogni avanzamento di stato, fattura o appuntamento passa sempre dalla tua conferma
                esplicita.
              </p>
            </div>
            <button type="button" className="button primary" onClick={onOpenConfigurator}>
              <Ruler size={16} />
              Configuratore serramenti
            </button>
            <button
              type="button"
              className="button"
              onClick={() => onReviewEntry(emptyEntry("lavori"))}
            >
              <Sparkles size={16} />
              Assistente preventivi AI
            </button>
          </div>

          <div className="pipeline-grid">
            {stageGroups.map((group) => {
              const items = office.items.lavori.filter((j) => group.statuses.includes(j.status));
              return (
                <section key={group.title} className="panel pipeline-col">
                  <div className="panel-heading">
                    <h3>{group.title}</h3>
                    <span className="count-pill">{items.length}</span>
                  </div>
                  {items.length === 0 ? (
                    <p className="muted">Nessun lavoro in questa fase.</p>
                  ) : (
                    <div className="pipeline-cards">
                      {items.map((job) => {
                        const next = nextJobStatus(job.status);
                        return (
                          <article key={job.id} className="pipeline-card">
                            <div className="pipeline-card-top">
                              <strong>{job.title}</strong>
                              <span className="badge neutral">{job.status}</span>
                            </div>
                            <p className="muted">
                              {job.detail || "Cliente da definire"} · {money(job.amount)}
                            </p>
                            <div className="pipeline-actions">
                              {next && (
                                <button
                                  type="button"
                                  className="button"
                                  onClick={() => onReviewEntry({ ...job, status: next })}
                                >
                                  <ArrowRight size={13} />
                                  {next}
                                </button>
                              )}
                              <button
                                type="button"
                                className="button"
                                onClick={() => onPrintJob(job)}
                              >
                                <Printer size={13} />
                                PDF
                              </button>
                              <button
                                type="button"
                                className="button"
                                onClick={() => onReviewEntry(invoiceDraftFromJob(job, today))}
                              >
                                <Wallet size={13} />
                                Fattura
                              </button>
                              <button
                                type="button"
                                className="button"
                                onClick={() =>
                                  onReviewEntry(
                                    appointmentDraftFromJob(
                                      job,
                                      job.status === "Accettato" ? "Sopralluogo" : "Posa",
                                      today,
                                    ),
                                  )
                                }
                              >
                                <CalendarDays size={13} />
                                Agenda
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {tab === "rilievi" && (
        <div className="dashboard-columns">
          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <Ruler size={18} />
                Rilievi tecnici e misure
              </h2>
            </div>
            {extensions.surveys.length === 0 ? (
              <p className="muted">Nessun rilievo registrato.</p>
            ) : (
              <div className="ops-list">
                {extensions.surveys.map((srv) => (
                  <article key={srv.id} className="ops-item">
                    <div>
                      <strong>{srv.jobTitle}</strong>
                      <p className="muted">
                        {srv.clientName || "Cliente"} · {srv.date || "Da fissare"}
                      </p>
                      <p>{srv.dimensions}</p>
                      {srv.photoRefs && (
                        <small className="muted">Foto/allegati: {srv.photoRefs}</small>
                      )}
                      {srv.attachments?.length ? (
                        <small className="muted">
                          File caricati: {srv.attachments.map((file) => file.name).join(", ")}
                        </small>
                      ) : null}
                    </div>
                    <div className="ops-item-actions">
                      <button
                        type="button"
                        className="button"
                        onClick={() => cycleSurveyStatus(srv)}
                      >
                        <Check size={14} />
                        {srv.status}
                      </button>
                      <button
                        type="button"
                        className="button"
                        onClick={() =>
                          onReviewEntry({
                            kind: "agenda",
                            title: `Sopralluogo — ${srv.jobTitle}`,
                            detail: srv.clientName,
                            amount: 0,
                            date: srv.date || today,
                            status: "Da fare",
                            category: "Sopralluogo",
                            notes: `${srv.dimensions}\n${srv.notes}`,
                            phone: "",
                            email: "",
                            time: "09:00",
                            location: "",
                          })
                        }
                      >
                        <CalendarDays size={14} />
                        In agenda
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel ops-card">
            <h2>Nuovo rilievo tecnico</h2>
            <form className="office-form" onSubmit={addSurvey}>
              <label>
                Lavoro / Commessa
                <input
                  required
                  list="survey-jobs-list"
                  value={surveyJob}
                  onChange={(e) => setSurveyJob(e.target.value)}
                  placeholder="Es. Box doccia su misura"
                />
                <datalist id="survey-jobs-list">
                  {office.items.lavori.map((j) => (
                    <option key={j.id} value={j.title} />
                  ))}
                </datalist>
              </label>
              <div className="form-grid">
                <label>
                  Cliente
                  <input value={surveyClient} onChange={(e) => setSurveyClient(e.target.value)} />
                </label>
                <label>
                  Data rilievo
                  <input
                    type="date"
                    value={surveyDate}
                    onChange={(e) => setSurveyDate(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Misure rilevate (mm / vani / fuori squadra)
                <input
                  value={surveyDims}
                  onChange={(e) => setSurveyDims(e.target.value)}
                  placeholder="Es. L 1200 × H 1400 mm · spessore muro 300 mm"
                />
              </label>
              <label>
                Riferimenti fotografie cantiere
                <input
                  value={surveyPhotos}
                  onChange={(e) => setSurveyPhotos(e.target.value)}
                  placeholder="Es. Cartella foto vano scala + bagno"
                />
              </label>
              <label>
                Note tecniche e ferramenta
                <textarea
                  rows={3}
                  value={surveyNotes}
                  onChange={(e) => setSurveyNotes(e.target.value)}
                />
              </label>
              <button type="submit" className="button primary">
                <Plus size={16} />
                Salva rilievo
              </button>
            </form>
          </section>

          <section className="panel ops-card">
            <h2>Allegati e analisi del sopralluogo</h2>
            <SurveyAttachmentsPanel
              key={surveyPanelKey}
              entry={{
                ...emptyEntry("lavori"),
                title: surveyJob,
                detail: surveyClient,
                date: surveyDate,
                notes: surveyNotes,
              }}
              demo={demo}
              onAppendNotes={(text) =>
                setSurveyNotes((current) => (current ? `${current}\n\n${text}` : text))
              }
              onAttachmentsChange={setSurveyAttachments}
              onNotice={onNotice}
            />
          </section>
        </div>
      )}

      {tab === "fornitori" && (
        <div className="dashboard-columns">
          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <Truck size={18} />
                Fornitori ({extensions.suppliers.length})
              </h2>
            </div>
            <div className="ops-list">
              {extensions.suppliers.map((sup) => (
                <article key={sup.id} className="ops-item">
                  <div>
                    <strong>{sup.name}</strong>
                    <p className="muted">
                      {sup.category} · Consegna media {sup.leadTimeDays} gg
                    </p>
                    {sup.phone && <small>{sup.phone}</small>}
                  </div>
                </article>
              ))}
            </div>
            <form className="office-form ops-subform" onSubmit={addSupplier}>
              <h3>Aggiungi fornitore</h3>
              <div className="form-grid">
                <label>
                  Ragione sociale
                  <input required value={supName} onChange={(e) => setSupName(e.target.value)} />
                </label>
                <label>
                  Categoria
                  <select value={supCat} onChange={(e) => setSupCat(e.target.value)}>
                    <option>Serramenti</option>
                    <option>Vetri e Parapetti</option>
                    <option>Box doccia</option>
                    <option>Ferramenta</option>
                  </select>
                </label>
                <label>
                  Telefono
                  <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
                </label>
                <label>
                  Consegna (giorni)
                  <input
                    type="number"
                    min={1}
                    value={supLead}
                    onChange={(e) => setSupLead(Number(e.target.value) || 7)}
                  />
                </label>
              </div>
              <button type="submit" className="button">
                <Plus size={15} />
                Aggiungi fornitore
              </button>
            </form>
          </section>

          <section className="panel ops-card">
            <div className="panel-heading">
              <h2>
                <Package size={18} />
                Magazzino ({extensions.inventory.length})
              </h2>
            </div>
            <div className="ops-list">
              {extensions.inventory.map((inv) => {
                const low = inv.quantity <= inv.minQuantity;
                return (
                  <article key={inv.id} className="ops-item">
                    <div>
                      <strong>
                        {inv.name}{" "}
                        {low && (
                          <span className="badge red">
                            <AlertTriangle size={12} /> Scorta bassa
                          </span>
                        )}
                      </strong>
                      <p className="muted">
                        SKU: {inv.sku} · Minimo {inv.minQuantity} {inv.unit}
                      </p>
                    </div>
                    <div className="stock-controls">
                      <button
                        type="button"
                        className="button"
                        aria-label={`Scarica ${inv.name}`}
                        onClick={() => adjustInventory(inv, -1)}
                      >
                        -
                      </button>
                      <strong>
                        {inv.quantity} {inv.unit}
                      </strong>
                      <button
                        type="button"
                        className="button"
                        aria-label={`Carica ${inv.name}`}
                        onClick={() => adjustInventory(inv, 1)}
                      >
                        +
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <form className="office-form ops-subform" onSubmit={addInventory}>
              <h3>Nuovo articolo</h3>
              <div className="form-grid">
                <label>
                  Codice SKU
                  <input
                    value={invSku}
                    onChange={(e) => setInvSku(e.target.value)}
                    placeholder="Es. VIT-8X60"
                  />
                </label>
                <label>
                  Descrizione materiale
                  <input required value={invName} onChange={(e) => setInvName(e.target.value)} />
                </label>
                <label>
                  Quantità
                  <input
                    type="number"
                    min={0}
                    value={invQty}
                    onChange={(e) => setInvQty(Number(e.target.value) || 0)}
                  />
                </label>
                <label>
                  Scorta minima
                  <input
                    type="number"
                    min={0}
                    value={invMin}
                    onChange={(e) => setInvMin(Number(e.target.value) || 0)}
                  />
                </label>
              </div>
              <button type="submit" className="button">
                <Plus size={15} />
                Aggiungi a magazzino
              </button>
            </form>
          </section>
        </div>
      )}

      {tab === "posa" && (
        <div className="dashboard-columns">
          <section className="panel ops-card">
            <h2>Pianificazione posa e cantieri</h2>
            <div className="ops-list">
              {extensions.installations.map((ins) => (
                <article key={ins.id} className="ops-item">
                  <div>
                    <strong>{ins.jobTitle}</strong>
                    <p className="muted">
                      {ins.clientName || "Cliente"} · {ins.date} · {ins.crew}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button"
                    onClick={() => cycleInstallationStatus(ins)}
                  >
                    {ins.status}
                  </button>
                </article>
              ))}
            </div>
            <form className="office-form ops-subform" onSubmit={addInstallation}>
              <h3>Nuova posa</h3>
              <label>
                Lavoro / Commessa
                <input required value={insJob} onChange={(e) => setInsJob(e.target.value)} />
              </label>
              <div className="form-grid">
                <label>
                  Data posa
                  <input type="date" value={insDate} onChange={(e) => setInsDate(e.target.value)} />
                </label>
                <label>
                  Squadra
                  <input value={insCrew} onChange={(e) => setInsCrew(e.target.value)} />
                </label>
              </div>
              <button type="submit" className="button">
                <Plus size={15} />
                Pianifica cantiere
              </button>
            </form>
          </section>

          <section className="panel ops-card">
            <h2>Assistenza post-vendita</h2>
            <div className="ops-list">
              {extensions.afterSales.map((tic) => (
                <article key={tic.id} className="ops-item">
                  <div>
                    <strong>
                      {tic.clientName}{" "}
                      <span className={`badge ${tic.priority === "Alta" ? "red" : "neutral"}`}>
                        {tic.priority}
                      </span>
                    </strong>
                    <p>{tic.issue}</p>
                    <small className="muted">Aperto il {tic.openedAt}</small>
                  </div>
                  <button type="button" className="button" onClick={() => cycleTicketStatus(tic)}>
                    {tic.status}
                  </button>
                </article>
              ))}
            </div>
            <form className="office-form ops-subform" onSubmit={addTicket}>
              <h3>Apri ticket post-vendita</h3>
              <div className="form-grid">
                <label>
                  Cliente
                  <input
                    required
                    value={ticClient}
                    onChange={(e) => setTicClient(e.target.value)}
                  />
                </label>
                <label>
                  Priorità
                  <select
                    value={ticPriority}
                    onChange={(e) => setTicPriority(e.target.value as "Normale" | "Alta")}
                  >
                    <option value="Normale">Normale</option>
                    <option value="Alta">Alta</option>
                  </select>
                </label>
              </div>
              <label>
                Richiesta / Intervento
                <input
                  required
                  value={ticIssue}
                  onChange={(e) => setTicIssue(e.target.value)}
                  placeholder="Es. Regolazione cerniera porta ingresso"
                />
              </label>
              <button type="submit" className="button">
                <Plus size={15} />
                Registra ticket
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
