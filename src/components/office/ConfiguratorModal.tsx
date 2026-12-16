import { useState } from "react";
import { Calculator, Check, Ruler } from "lucide-react";
import { Modal } from "./Modal";
import { emptyEntry, money, type Entry, type EntryInput } from "@/lib/office/model";
import {
  calculateWindowConfig,
  windowProductTypes,
  type WindowConfigInput,
} from "@/lib/office/workflows";

interface ConfiguratorModalProps {
  clients: Entry[];
  priceItems: Entry[];
  today: string;
  onClose: () => void;
  onApply: (draft: EntryInput) => void;
}

export function ConfiguratorModal({
  clients,
  priceItems,
  today,
  onClose,
  onApply,
}: ConfiguratorModalProps) {
  const [clientName, setClientName] = useState(clients[0]?.title ?? "");
  const [productId, setProductId] = useState<WindowConfigInput["productId"]>("finestra-pvc");
  const [widthMm, setWidthMm] = useState(1200);
  const [heightMm, setHeightMm] = useState(1400);
  const [quantity, setQuantity] = useState(1);
  const [finish, setFinish] = useState("Bianco massa / Antracite");
  const [glass, setGlass] = useState("Doppio vetro basso emissivo Ug 1.0");
  const [includeInstall, setIncludeInstall] = useState(true);
  const [unitPriceOverride, setUnitPriceOverride] = useState<number>(0);
  const [priceItemId, setPriceItemId] = useState("");

  const result = calculateWindowConfig({
    productId,
    widthMm,
    heightMm,
    quantity,
    finish,
    glass,
    includeInstall,
    ...(unitPriceOverride > 0 ? { unitPriceOverride } : {}),
  });

  const handleConfirmDraft = () => {
    const draft: EntryInput = {
      ...emptyEntry("lavori"),
      title: `${result.productLabel}${clientName ? ` — ${clientName}` : ""}`,
      detail: clientName,
      category: result.category,
      amount: result.totalPrice,
      date: today,
      status: "Preventivo",
      notes: `${result.summaryLine}\nCosto stimato materiali/posa: ${money(result.estimatedCost)}.`,
    };
    onApply(draft);
  };

  return (
    <Modal title="Configuratore serramenti, box doccia e parapetti" onClose={onClose}>
      <span className="eyebrow">UFFICIO TECNICO · CONFIGURATORE</span>
      <h2>Configura prodotto e prepara preventivo</h2>
      <p className="muted">
        Calcola superfici, metri lineari e importo indicativo. Il preventivo viene poi rivisto e
        confermato prima del salvataggio.
      </p>

      <div className="office-form">
        <label>
          Cliente
          <input
            list="config-clients-list"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Seleziona o scrivi nome cliente"
          />
          <datalist id="config-clients-list">
            {clients.map((c) => (
              <option key={c.id} value={c.title} />
            ))}
          </datalist>
        </label>

        <label>
          Tipologia prodotto
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value as WindowConfigInput["productId"])}
          >
            {windowProductTypes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.category} · base {money(p.baseUnitPrice)}/{p.unitMode})
              </option>
            ))}
          </select>
        </label>

        {priceItems.length > 0 && (
          <label>
            Prezzo riferimento da listino (opzionale)
            <select
              value={priceItemId}
              onChange={(e) => {
                const chosen = priceItems.find((p) => p.id === e.target.value);
                setPriceItemId(e.target.value);
                setUnitPriceOverride(chosen ? chosen.amount : 0);
              }}
            >
              <option value="">Usa tariffa base configuratore</option>
              {priceItems.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} — {money(p.amount)}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="form-grid">
          <label>
            Larghezza (mm)
            <input
              type="number"
              min={200}
              max={6000}
              value={widthMm}
              onChange={(e) => setWidthMm(Number(e.target.value) || 200)}
            />
          </label>
          <label>
            Altezza (mm)
            <input
              type="number"
              min={200}
              max={4000}
              value={heightMm}
              onChange={(e) => setHeightMm(Number(e.target.value) || 200)}
            />
          </label>
          <label>
            Quantità (pz)
            <input
              type="number"
              min={1}
              max={200}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
          <label>
            Prezzo unitario personalizzato (€)
            <input
              type="number"
              min={0}
              value={unitPriceOverride}
              onChange={(e) => {
                setUnitPriceOverride(Number(e.target.value) || 0);
                setPriceItemId("");
              }}
              placeholder="0 = automatico"
            />
          </label>
        </div>

        <div className="form-grid">
          <label>
            Finitura / Profilo
            <input value={finish} onChange={(e) => setFinish(e.target.value)} />
          </label>
          <label>
            Vetro / Specifica
            <input value={glass} onChange={(e) => setGlass(e.target.value)} />
          </label>
        </div>

        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={includeInstall}
            onChange={(e) => setIncludeInstall(e.target.checked)}
          />
          <span>Includi posa in opera standard</span>
        </label>

        <div className="confirmation-summary">
          <div className="config-summary-head">
            <Ruler size={18} />
            <strong>
              {result.areaMq} mq · {result.linearMeters} ml
            </strong>
          </div>
          <p>{result.summaryLine}</p>
          <div className="config-totals">
            <span>
              <Calculator size={14} /> Costo stimato: {money(result.estimatedCost)}
            </span>
            <strong>Totale preventivo: {money(result.totalPrice)}</strong>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Annulla
          </button>
          <button type="button" className="button primary" onClick={handleConfirmDraft}>
            <Check size={16} />
            Prepara bozza preventivo
          </button>
        </div>
      </div>
    </Modal>
  );
}
