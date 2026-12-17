import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Building2, Mail, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signup" } =>
    search["mode"] === "signup" ? { mode: "signup" } : {},
  head: () => ({
    meta: [
      { title: "Accedi — Ufficio Virtuale" },
      {
        name: "description",
        content: "Accedi al tuo ufficio virtuale personale e ai tuoi archivi protetti.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [mode, setMode] = useState<"login" | "signup">(
    search.mode === "signup" ? "signup" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cloudUnavailable, setCloudUnavailable] = useState(false);
  const cloudMessage =
    "Configurazione cloud in corso: l’accesso sarà disponibile appena Supabase sarà collegato. Puoi intanto esplorare la demo.";

  useEffect(() => {
    let active = true;
    try {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (active && data.session) {
            navigate({
              to: "/ufficio/$section",
              params: { section: "panoramica" },
              replace: true,
            });
          }
        })
        .catch((sessionError) => {
          if (!active) return;
          console.warn("Supabase session check unavailable", sessionError);
          setCloudUnavailable(true);
        });
    } catch (sessionError) {
      // Missing Supabase configuration must not crash the auth page.
      console.warn("Supabase session check unavailable", sessionError);
      setCloudUnavailable(true);
    }
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setPending(true);
    try {
      if (mode === "login") {
        const res = await supabase.auth.signInWithPassword({ email, password });
        if (res.error) {
          setError(res.error.message || "Credenziali non valide. Riprova.");
          return;
        }
        navigate({
          to: "/ufficio/$section",
          params: { section: "panoramica" },
          replace: true,
        });
      } else {
        const res = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/ufficio/panoramica`,
          },
        });
        if (res.error) {
          setError(res.error.message || "Registrazione non riuscita.");
          return;
        }
        if (res.data.session) {
          navigate({
            to: "/ufficio/$section",
            params: { section: "panoramica" },
            replace: true,
          });
        } else {
          setInfo(
            "Registrazione completata. Controlla la tua casella email per confermare l'account prima di accedere.",
          );
        }
      }
    } catch (authError) {
      console.warn("Supabase auth unavailable", authError);
      setCloudUnavailable(true);
      setError("Configurazione cloud in corso: riprova tra poco.");
    } finally {
      setPending(false);
    }
  };

  const handleGoogle = async () => {
    setError("");
    setInfo("");
    setPending(true);
    try {
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}/ufficio/panoramica`,
      });
      if ("error" in result && result.error) {
        setError(
          result.error instanceof Error ? result.error.message : "Accesso con Google non riuscito.",
        );
        return;
      }
      if (!("redirected" in result && result.redirected)) {
        navigate({
          to: "/ufficio/$section",
          params: { section: "panoramica" },
          replace: true,
        });
      }
    } catch (oauthError) {
      console.warn("Supabase OAuth unavailable", oauthError);
      setCloudUnavailable(true);
      setError("Configurazione cloud in corso: riprova tra poco.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-topbar">
        <Link to="/" className="text-link">
          <ArrowLeft size={16} />
          Torna alla pagina iniziale
        </Link>
        <Link to="/demo/$section" params={{ section: "panoramica" }} className="text-link">
          Esplora la demo
          <ArrowRight size={15} />
        </Link>
      </div>

      <section className="auth-card panel">
        <div className="brand">
          <div className="brand-mark">
            <Building2 size={23} />
          </div>
          <span>
            ufficio<span className="brand-dot">.</span>
          </span>
        </div>

        <div className="auth-heading">
          <h1>{mode === "login" ? "Accedi al tuo ufficio" : "Crea il tuo ufficio privato"}</h1>
          <p>Ogni account dispone di un archivio separato e protetto in Lovable Cloud.</p>
        </div>

        {cloudUnavailable && (
          <div className="notice" role="status">
            <ShieldCheck size={16} />
            <span>{cloudMessage}</span>
          </div>
        )}

        <button
          type="button"
          className="button auth-oauth-btn"
          disabled={pending}
          onClick={handleGoogle}
        >
          <span className="oauth-g">G</span>
          Continua con Google
        </button>

        <div className="auth-divider">
          <span>oppure con email</span>
        </div>

        <form className="office-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@azienda.it"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Almeno 6 caratteri"
            />
          </label>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <div className="notice" role="status">
              <Mail size={16} />
              <span>{info}</span>
            </div>
          )}

          <button type="submit" className="button primary" disabled={pending}>
            {pending ? "Attendere…" : mode === "login" ? "Entra nel tuo ufficio" : "Crea account"}
            <ArrowRight size={16} />
          </button>
        </form>

        <div className="auth-switch">
          {mode === "login" ? (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setMode("signup");
                setError("");
                setInfo("");
              }}
            >
              Non hai ancora un account? Registrati
            </button>
          ) : (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setMode("login");
                setError("");
                setInfo("");
              }}
            >
              Hai già un account? Accedi
            </button>
          )}
        </div>

        <div className="fiscal-notice">
          <ShieldCheck size={17} />
          <span>
            L&apos;accesso con Google serve solo per entrare nel tuo ufficio: non autorizza la
            lettura automatica di Gmail o Google Calendar.
          </span>
        </div>
      </section>
    </div>
  );
}
