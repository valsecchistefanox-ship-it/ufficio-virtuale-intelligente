import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Code2,
  FileText,
  Ruler,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { assistants } from "@/lib/office/model";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Ufficio — Il tuo ufficio virtuale intelligente" },
      {
        name: "description",
        content:
          "Clienti, preventivi, lavori, agenda, fatture e quattro impiegate virtuali AI con skill.md personalizzabili. Tu decidi, nessuna azione automatica.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSignedIn(Boolean(data.session));
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
        <div className="landing-nav-actions">
          <Link to="/demo/$section" params={{ section: "panoramica" }} className="button">
            Esplora la demo
          </Link>
          {signedIn ? (
            <Link
              to="/ufficio/$section"
              params={{ section: "panoramica" }}
              className="button primary"
            >
              Apri il tuo ufficio
              <ArrowRight size={16} />
            </Link>
          ) : (
            <Link to="/auth" className="button primary">
              Accedi
              <ArrowRight size={16} />
            </Link>
          )}
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <span className="landing-pill">
            <Sparkles size={15} />
            Ufficio Virtuale · Impiegata V2
          </span>
          <h1>
            Il tuo ufficio, con una squadra AI che prepara e ti chiede conferma
            <span className="greeting-dot">.</span>
          </h1>
          <p className="landing-lead">
            Clienti, preventivi e ordini, listino, agenda, fatture interne e bozze email in un unico
            posto. Ogni impiegata lavora secondo il proprio file <code>skill.md</code>, senza mai
            salvare o inviare nulla senza la tua approvazione.
          </p>
          <div className="landing-cta">
            <Link to="/demo/$section" params={{ section: "panoramica" }} className="button primary">
              Prova l&apos;ufficio demo
              <ArrowRight size={17} />
            </Link>
            {signedIn ? (
              <Link to="/ufficio/$section" params={{ section: "panoramica" }} className="button">
                Vai al tuo ufficio
              </Link>
            ) : (
              <Link to="/auth" className="button">
                Accedi al tuo archivio
              </Link>
            )}
          </div>
          <div className="safety-note">
            <ShieldCheck size={16} />
            <span>
              Archivi separati per account in Lovable Cloud. Nessuna email inviata automaticamente,
              nessuna modifica senza conferma.
            </span>
          </div>
        </section>

        <section className="landing-team">
          <div className="section-heading">
            <div>
              <h2>
                Quattro impiegate specializzate <span className="tiny-ai">AI</span>
              </h2>
              <p>Nomi, ruoli e istruzioni iniziali sono personalizzabili per la tua attività.</p>
            </div>
          </div>
          <div className="assistant-grid full-team">
            {assistants.map((a) => {
              const Icon =
                a.icon === "calendar"
                  ? CalendarDays
                  : a.icon === "file"
                    ? FileText
                    : a.icon === "wallet"
                      ? Wallet
                      : Ruler;
              return (
                <article key={a.id} className={`assistant-card ${a.color}`}>
                  <div className="assistant-top">
                    <span className="assistant-avatar">
                      {a.initials}
                      <i />
                    </span>
                    <span className="role-icon">
                      <Icon size={18} />
                    </span>
                  </div>
                  <h3>
                    {a.name}
                    <span className="ai-label">AI</span>
                  </h3>
                  <div className="assistant-role">{a.role}</div>
                  <p>{a.description}</p>
                  <div className="skill-tags">
                    {a.tags.map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="skill-explainer panel">
          <Code2 size={26} />
          <div>
            <h2>Ogni ufficio ha le proprie regole.</h2>
            <p>
              Adatta il nome dell&apos;ufficio, il settore e ogni file <code>skill.md</code>. La
              modalità demo usa dati dimostrativi; accedendo trovi uno spazio personale privato e
              protetto.
            </p>
          </div>
        </section>
      </main>

      <footer className="office-footer landing-footer">
        <span>Un ufficio più semplice. Un lavoro fatto meglio.</span>
        <span>
          <ShieldCheck size={13} />
          Dati privati · Conferma obbligatoria
        </span>
      </footer>
    </div>
  );
}
