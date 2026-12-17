import { useState } from "react";
import { Calculator, Check, Ruler } from "lucide-react";
import { Modal } from "./Modal";
import { emptyEntry, money, type Entry, type EntryInput } from "@/lib/office/model";
import {
  calculateWindowConfig,
  validateWindowConfigInput,
  windowProductTypes,
  WINDOW_LIMITS,
  type WindowConfigInput,
} from "@/lib/office/workflows";

interface ConfiguratorModalProps {
  clients: Entry[];
  priceItems: Entry[];
  today: string;
  onClose: () => void;
  onApply: (draft: EntryInput) => void;
}

function parseNumber(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  return Number(trimmed.replace(",", "."));
}

function parsePrice(raw: string): number {
  // Leaving the optional override empty behaves like "0 = automatic".
  return raw.trim() === "" ? 0 : parseNumber(raw);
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
  const [widthInput, setWidthInput] = useState("1200");
  const [heightInput, setHeightInput] = useState("1400");
  const [quantityInput, setQuantityInput] = useState("1");
  const [finish, setFinish] = useState("Bianco massa / Antracite");
  const [glass, setGlass] = useState("Doppio vetro basso emissivo Ug 1.0");
  const [includeInstall, setIncludeInstall] = useState(true);
  const [priceInput, setPriceInput] = useState("0");
  const [priceItemId, setPriceItemId] = useState("");
  const [attempted, setAttempted] = useState(false);

  const widthMm = parseNumber(widthInput);
  const heightMm = parseNumber(heightInput);
  const quantity = parseNumber(quantityInput);
  const customPrice = parsePrice(priceInput);
  const overrideValue = Number.isFinite(customPrice) && customPrice > 0 ? customPrice : undefined;
  const configInput: WindowConfigInput = {
    productId,
    widthMm,
    heightMm,
    quantity,
    finish,
    glass,
    includeInstall,
    ...(overrideValue !== undefined ? { unitPriceOverride: overrideValue } : {}),
  };
  const errors = validateWindowConfigInput({
    ...configInput,
    unitPriceOverride: customPrice,
  });
  const safeResult = calculateWindowConfig({
    ...configInput,
    widthMm: Number.isFinite(widthMm) ? widthMm : WINDOW_LIMITS.minWidthMm,
    heightMm: Number.isFinite(heightMm) ? heightMm : WINDOW_LIMITS.minHeightMm,
    quantity: Number.isFinite(quantity) ? quantity : WINDOW_LIMITS.minQuantity,
  });

  const handleConfirmDraft = () => {
    setAttempted(true);
    if (errors.length > 0) return;
    const draft: EntryInput = {
      ...emptyEntry("lavori"),
      title: `${safeResult.productLabel}${clientName.trim() ? ` — ${clientName.trim()}` : ""}`,
      detail: clientName.trim(),
      category: safeResult.category,
      amount: safeResult.totalPrice,
      date: today,
      status: "Preventivo",
      notes: `${safeResult.summaryLine}\nCosto stimato materiali/posa: ${money(safeResult.estimatedCost)}.`,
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
                setPriceInput(chosen ? String(chosen.amount) : "0");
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
              min={WINDOW_LIMITS.minWidthMm}
              max={WINDOW_LIMITS.maxWidthMm}
              value={widthInput}
              aria-invalid={errors.some((e) => e.includes("larghezza"))}
              onChange={(e) => setWidthInput(e.target.value)}
            />
          </label>
          <label>
            Altezza (mm)
            <input
              type="number"
              min={WINDOW_LIMITS.minHeightMm}
              max={WINDOW_LIMITS.maxHeightMm}
              value={heightInput}
              aria-invalid={errors.some((e) => e.includes("altezza"))}
              onChange={(e) => setHeightInput(e.target.value)}
            />
          </label>
          <label>
            Quantità (pz)
            <input
              type="number"
              min={WINDOW_LIMITS.minQuantity}
              max={WINDOW_LIMITS.maxQuantity}
              value={quantityInput}
              aria-invalid={errors.some((e) => e.includes("quantità"))}
              onChange={(e) => setQuantityInput(e.target.value)}
            />
          </label>
          <label>
            Prezzo unitario personalizzato (€)
            <input
              type="number"
              min={0}
              value={priceInput}
              aria-invalid={errors.some((e) => e.includes("prezzo"))}
              onChange={(e) => {
                setPriceInput(e.target.value);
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

        <div className="confirmation-summary" aria-live="polite">
          <div className="config-summary-head">
            <Ruler size={18} />
            <strong>
              {safeResult.areaMq} mq · {safeResult.linearMeters} ml
            </strong>
          </div>
          <p>{safeResult.summaryLine}</p>
          <div className="config-totals">
            <span>
              <Calculator size={14} /> Costo stimato: {money(safeResult.estimatedCost)}
            </span>
            <strong>Totale preventivo: {money(safeResult.totalPrice)}</strong>
          </div>
        </div>

        {attempted && errors.length > 0 && (
          <div className="form-error" role="alert">
            {errors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        )}
        {errors.length > 0 && !attempted && (
          <p className="muted" role="status">
            Controlla i valori evidenziati per preparare la bozza.
          </p>
        )}

        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Annulla
          </button>
          <button
            type="button"
            className="button primary"
            disabled={errors.length > 0}
            onClick={handleConfirmDraft}
          >
            <Check size={16} />
            Prepara bozza preventivo
          </button>
        </div>
      </div>
    </Modal>
  );
}
