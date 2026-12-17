import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, Landmark, Sparkles } from "lucide-react";
import type { Settings } from "@/lib/office/model";
import { formatIban, sectorOptions } from "@/lib/office/company-profile";

interface OnboardingProps {
  initial: Settings;
  pending: boolean;
  error?: string;
  onComplete: (settings: Settings) => void;
  onSkip: () => void;
}

function initialSectorLabel(sector: string): string {
  const normalized = sector.toLowerCase();
  const match = sectorOptions.find((option) => {
    const key = option.label.toLowerCase().split(" ")[0]!;
    return normalized.includes(key.slice(0, 5));
  });
  return match?.label ?? sectorOptions[0].label;
}

function ibanLooksValid(value: string): boolean {
  const clean = value.replace(/\s+/g, "").toUpperCase();
  return clean === "" || /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(clean);
}

export function Onboarding({ initial, pending, error, onComplete, onSkip }: OnboardingProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(initial.name === "Il mio ufficio" ? "" : initial.name);
  const [ownerName, setOwnerName] = useState(
    initial.owner_name === "Stefano" ? "" : initial.owner_name,
  );
  const [vat, setVat] = useState(initial.profile.vat);
  const [address, setAddress] = useState(initial.profile.address);
  const [email, setEmail] = useState(initial.email);
  const [phone, setPhone] = useState(initial.phone);
  const [logo, setLogo] = useState(initial.profile.logo);
  const [sector, setSector] = useState(initialSectorLabel(initial.sector));
  const [iban, setIban] = useState(initial.profile.iban);
  const [paymentTerms, setPaymentTerms] = useState(initial.profile.payment_terms);
  const [documentNotes, setDocumentNotes] = useState(initial.profile.document_notes);
  const [errorText, setErrorText] = useState("");

  const stepOneValid = name.trim().length >= 2 && (!email.trim() || /^\S+@\S+\.\S+$/.test(email));

  const goNext = () => {
    setErrorText("");
    if (step === 1) {
      if (!stepOneValid) {
        setErrorText("Inserisci la ragione sociale e un indirizzo email valido.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!sector) {
        setErrorText("Seleziona il settore operativo principale.");
        return;
      }
      setStep(3);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!stepOneValid) {
      setStep(1);
      setErrorText("Inserisci la ragione sociale e un indirizzo email valido.");
      return;
    }
    if (!ibanLooksValid(iban)) {
      setErrorText("L’IBAN non sembra valido: controlla il prefisso paese e le cifre.");
      return;
    }
    onComplete({
      name: name.trim(),
      sector,
      owner_name: ownerName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      profile: {
        ...initial.profile,
        vat: vat.trim(),
        address: address.trim(),
        logo: logo.trim(),
        iban: iban.trim(),
        payment_terms: paymentTerms.trim(),
        document_notes: documentNotes.trim(),
        onboarding_completed: true,
      },
    });
  };

  return (
    <div className="onboarding-page">
      <section className="onboarding-card panel">
        <div className="onboarding-header">
          <div className="brand">
            <div className="brand-mark">
              <Building2 size={23} />
            </div>
            <span>
              ufficio<span className="brand-dot">.</span>
            </span>
          </div>
          <span className="onboarding-step-label">Passo {step} di 3</span>
        </div>

        <div className="wizard-progress" aria-hidden="true">
          <span className={step >= 1 ? "done" : ""} />
          <span className={step >= 2 ? "done" : ""} />
          <span className={step >= 3 ? "done" : ""} />
        </div>

        <form className="office-form onboarding-form" onSubmit={submit}>
          {step === 1 && (
            <>
              <div className="onboarding-title">
                <Sparkles size={20} />
                <div>
                  <h1>Anagrafica ditta</h1>
                  <p>Questi dati compaiono su preventivi, ordini e documenti del tuo ufficio.</p>
                </div>
              </div>
              <div className="form-grid">
                <label>
                  Ragione sociale *
                  <input
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Es. Rossi Serramenti S.r.l."
                  />
                </label>
                <label>
                  Referente
                  <input
                    maxLength={80}
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Nome e cognome"
                  />
                </label>
              </div>
              <div className="form-grid">
                <label>
                  P.IVA / Codice fiscale
                  <input
                    maxLength={40}
                    value={vat}
                    onChange={(e) => setVat(e.target.value)}
                    placeholder="IT01234567890"
                  />
                </label>
                <label>
                  Sigla o logo
                  <input
                    maxLength={16}
                    value={logo}
                    onChange={(e) => setLogo(e.target.value)}
                    placeholder="Es. RS oppure un’emoji"
                  />
                </label>
              </div>
              <label>
                Indirizzo sede
                <input
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Via, numero civico, CAP, città"
                />
              </label>
              <div className="form-grid">
                <label>
                  Email istituzionale
                  <input
                    type="email"
                    maxLength={200}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="info@azienda.it"
                  />
                </label>
                <label>
                  Telefono / WhatsApp
                  <input
                    type="tel"
                    maxLength={60}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+39 333 000 0000"
                  />
                </label>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="onboarding-title">
                <Building2 size={20} />
                <div>
                  <h1>Settore operativo</h1>
                  <p>Scegli l’attività principale: il tuo ufficio adatta esempi e impostazioni.</p>
                </div>
              </div>
              <div className="sector-grid">
                {sectorOptions.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    className={`sector-card ${sector === option.label ? "active" : ""}`}
                    onClick={() => setSector(option.label)}
                    aria-pressed={sector === option.label}
                  >
                    <strong>{option.label}</strong>
                    <span>{option.description}</span>
                    {sector === option.label && <Check size={16} />}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="onboarding-title">
                <Landmark size={20} />
                <div>
                  <h1>Dati fiscali e documenti</h1>
                  <p>
                    Coordinate bancarie, condizioni di pagamento e diciture predefinite per
                    preventivi e fatture.
                  </p>
                </div>
              </div>
              <label>
                IBAN
                <input
                  maxLength={34}
                  value={iban}
                  onChange={(e) => setIban(formatIban(e.target.value))}
                  placeholder="IT60 X054 2811 1010 0000 0123 456"
                />
              </label>
              <label>
                Condizioni di pagamento predefinite
                <input
                  maxLength={300}
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Es. Acconto 30% alla conferma, saldo alla consegna"
                />
              </label>
              <label>
                Diciture per fatture e preventivi
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={documentNotes}
                  onChange={(e) => setDocumentNotes(e.target.value)}
                  placeholder="Es. Sopralluogo e posa inclusi entro 30 km. Materiali con garanzia 5 anni."
                />
              </label>
            </>
          )}

          {(errorText || error) && (
            <p className="form-error" role="alert">
              {errorText || error}
            </p>
          )}

          <div className="onboarding-actions">
            {step > 1 ? (
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => {
                  setErrorText("");
                  setStep((step - 1) as 1 | 2);
                }}
              >
                <ArrowLeft size={16} />
                Indietro
              </button>
            ) : (
              <button type="button" className="text-link" disabled={pending} onClick={onSkip}>
                Configura più tardi
              </button>
            )}
            {step < 3 ? (
              <button type="button" className="button primary" onClick={goNext}>
                Continua
                <ArrowRight size={16} />
              </button>
            ) : (
              <button type="submit" className="button primary" disabled={pending}>
                <Check size={16} />
                {pending ? "Salvataggio…" : "Completa e apri l’ufficio"}
              </button>
            )}
          </div>
        </form>

        {step > 1 && (
          <button
            type="button"
            className="text-link onboarding-skip"
            onClick={onSkip}
            disabled={pending}
          >
            Configura più tardi
          </button>
        )}
      </section>
    </div>
  );
}
