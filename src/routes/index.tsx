import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  FileText,
  Plug,
  Ruler,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { assistants } from "@/lib/office/model";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Ufficio — Gestionale per serramenti, infissi e carpenteria" },
      {
        name: "description",
        content:
          "Gestionale cloud per aziende di serramenti, infissi e carpenteria: clienti, preventivi, commesse, agenda, fatture, listino e impiegate AI che preparano bozze sotto la tua conferma.",
      },
    ],
  }),
  component: Index,
});

const features = [
  {
    icon: Users,
    title: "Clienti e schede complete",
    text: "Anagrafiche, recapiti, storico preventivi, commesse e documenti collegati a ogni cliente.",
  },
  {
    icon: FileText,
    title: "Preventivi e ordini",
    text: "Dal sopralluogo alla conferma: stati chiari, importi, scadenze e stampa del preventivo.",
  },
  {
    icon: CalendarDays,
    title: "Agenda e sopralluoghi",
    text: "Appuntamenti, rilievi e pose organizzati per giorno, cliente e luogo dell’intervento.",
  },
  {
    icon: Wallet,
    title: "Fatture e incassi",
    text: "Scadenze, insoluti e riepiloghi economici sempre aggiornati per la tua amministrazione.",
  },
  {
    icon: Ruler,
    title: "Configuratore e listino",
    text: "Voci di prezzo, fornitori e composizione rapida delle offerte per serramenti e box doccia.",
  },
  {
    icon: Plug,
    title: "Impostazioni aziendali",
    text: "Dati ditta, IBAN, condizioni di pagamento e diciture documenti pronti per ogni elaborato.",
  },
] as const;

function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | undefined;
    const navigateToOffice = () => {
      navigate({
        to: "/ufficio/$section",
        params: { section: "panoramica" },
        replace: true,
      });
    };
    try {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (active && data.session) {
            navigateToOffice();
          }
        })
        .catch(() => {
          // Nessuna sessione disponibile: la landing resta visibile.
        });

      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (
          session &&
          (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "TOKEN_REFRESHED")
        ) {
          navigateToOffice();
        }
      });
      subscription = authListener.subscription;
    } catch (error) {
      // Missing Supabase configuration: keep the landing page usable.
      console.warn("Supabase session check unavailable", error);
    }
    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [navigate]);

  return (
    <div className="landing-page">
      <header className="landing-header">
        <div className="brand">
          <div className="brand-mark">
            <Building2 size={23} />
          </div>
          <span>
            ufficio<span className="brand-dot">.</span>
          </span>
        </div>
        <nav className="landing-nav" aria-label="Sezioni informative">
          <a href="#funzioni">Funzioni</a>
          <a href="#sicurezza">Sicurezza</a>
          <a href="#squadra">Impiegate AI</a>
        </nav>
        <div className="landing-nav-actions">
          <Link to="/auth" className="button">
            Accedi all&apos;Ufficio
          </Link>
          <Link to="/auth" search={{ mode: "signup" }} className="button primary">
            Crea il tuo Ufficio
            <ArrowRight size={16} />
          </Link>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <span className="landing-pill">
            <Sparkles size={15} />
            Gestionale cloud per serramenti, infissi e carpenteria
          </span>
          <h1>
            L&apos;ufficio commerciale della tua azienda, sotto controllo
            <span className="greeting-dot">.</span>
          </h1>
          <p className="landing-lead">
            Clienti, preventivi, commesse, agenda, fatture e listino in un unico spazio di lavoro
            multi-azienda. Quattro impiegate virtuali preparano bozze e proposte, ma ogni
            salvataggio e ogni invio restano sotto la tua conferma.
          </p>
          <div className="landing-cta">
            <Link to="/auth" search={{ mode: "signup" }} className="button primary">
              Crea il tuo Ufficio
              <ArrowRight size={17} />
            </Link>
            <Link to="/auth" className="button">
              Accedi all&apos;Ufficio
            </Link>
          </div>
          <div className="landing-trust">
            <span>
              <ShieldCheck size={15} /> Dati isolati per azienda
            </span>
            <span>
              <CheckCircle2 size={15} /> Conferma su ogni operazione
            </span>
            <span>
              <CheckCircle2 size={15} /> Backup e ripristino completi
            </span>
          </div>
        </section>

        <section className="landing-features" id="funzioni">
          <div className="section-heading">
            <div>
              <h2>Tutto il ciclo di lavoro, dalla richiesta all&apos;incasso</h2>
              <p>
                Un gestionale pensato per chi installa serramenti, porte, box doccia e carpenteria.
              </p>
            </div>
          </div>
          <div className="feature-grid">
            {features.map(({ icon: Icon, title, text }) => (
              <article key={title} className="panel feature-card">
                <span className="feature-icon">
                  <Icon size={20} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-team" id="squadra">
          <div className="section-heading">
            <div>
              <h2>
                Quattro impiegate specializzate <span className="tiny-ai">AI</span>
              </h2>
              <p>
                Segreteria, commerciale, amministrazione e ufficio tecnico: ognuna con il proprio
                file <code>skill.md</code> personalizzabile.
              </p>
            </div>
          </div>
          <div className="assistant-grid full-team">
            {assistants.map((a) => (
              <article key={a.id} className={`assistant-card ${a.color}`}>
                <div className="assistant-top">
                  <span className="assistant-avatar">
                    {a.initials}
                    <i />
                  </span>
                  <span className="role-icon">
                    {a.icon === "calendar" ? (
                      <CalendarDays size={18} />
                    ) : a.icon === "file" ? (
                      <FileText size={18} />
                    ) : a.icon === "wallet" ? (
                      <Wallet size={18} />
                    ) : (
                      <Ruler size={18} />
                    )}
                  </span>
                </div>
                <h3>
                  {a.name}
                  <span className="ai-label">AI</span>
                </h3>
                <div className="assistant-role">{a.role}</div>
                <p>{a.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-band panel" id="sicurezza">
          <ShieldCheck size={28} />
          <div>
            <h2>Ogni azienda vede solo i propri dati.</h2>
            <p>
              Accesso con email o Google, isolamento per utente garantito da Row Level Security su
              database Supabase/Lovable Cloud, cifratura del traffico e conferma esplicita prima di
              qualsiasi modifica o invio. Le impiegate AI lavorano solo sul contesto della tua
              azienda e non agiscono mai in autonomia.
            </p>
          </div>
        </section>

        <section className="landing-cta-final panel">
          <div>
            <h2>Pronto ad aprire il tuo ufficio?</h2>
            <p>
              Crea l&apos;account, completa l&apos;anagrafica della ditta in tre passaggi e inizia
              dal primo cliente.
            </p>
          </div>
          <div className="landing-cta">
            <Link to="/auth" search={{ mode: "signup" }} className="button primary">
              Crea il tuo Ufficio
              <ArrowRight size={16} />
            </Link>
            <Link to="/auth" className="button">
              Accedi all&apos;Ufficio
            </Link>
          </div>
        </section>
      </main>

      <footer className="office-footer landing-footer">
        <span>Un ufficio più semplice. Un lavoro fatto meglio.</span>
        <span className="landing-footer-right">
          <ShieldCheck size={13} />
          Dati privati · Conferma obbligatoria
          <Link to="/demo/$section" params={{ section: "panoramica" }} className="landing-discreet">
            Esplora ambiente di prova
          </Link>
        </span>
      </footer>
    </div>
  );
}
