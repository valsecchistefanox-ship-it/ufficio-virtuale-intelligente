import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Mail,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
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
        content:
          "Accedi al tuo ufficio virtuale e collega Gmail, Google Calendar e la tua rubrica.",
      },
    ],
  }),
  component: AuthPage,
});

const GOOGLE_WORKSPACE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/contacts.readonly",
].join(" ");

/** Verifica che il provider Google nativo di Supabase sia configurato. */
async function checkSupabaseGoogleProvider(): Promise<{ ready: boolean; detail?: string }> {
  const supabaseUrl = (import.meta.env["VITE_SUPABASE_URL"] as string | undefined)?.replace(
    /\/+$/,
    "",
  );
  const supabaseKey = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
  if (!supabaseUrl || !supabaseKey || typeof window === "undefined") return { ready: true };
  try {
    const response = await fetch(
      `${supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(`${window.location.origin}/auth`)}`,
      {
        headers: { apikey: supabaseKey },
        redirect: "manual",
        cache: "no-store",
      },
    );
    if (response.type === "opaqueredirect" || response.status === 0 || response.ok) {
      return { ready: true };
    }
    let detail = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { msg?: string; error_description?: string };
      detail = body.msg ?? body.error_description ?? detail;
    } catch {
      // Manteniamo lo status HTTP come dettaglio.
    }
    return { ready: false, detail };
  } catch {
    // Se il preflight non è possibile tentiamo comunque il redirect gestito da Supabase.
    return { ready: true };
  }
}

/** Rileva il broker OAuth di Lovable, disponibile solo sull'hosting Lovable. */
async function hasLovableOAuthBroker(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams({
      provider: "google",
      redirect_uri: `${window.location.origin}/auth`,
      state: "probe",
    });
    const response = await fetch(`/~oauth/initiate?${params.toString()}`, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
    });
    if (response.type === "opaqueredirect" || response.status === 0) return true;
    const contentType = response.headers.get("content-type") ?? "";
    return response.ok && !contentType.includes("text/html");
  } catch {
    return false;
  }
}

function googleUnavailableMessage(detail?: string): string {
  const guide = " Guida: docs/google-oauth-setup.md.";
  if (detail && /missing OAuth secret/i.test(detail)) {
    return `Accesso con Google non configurato: manca il Client Secret in Supabase → Authentication → Providers → Google.${guide}`;
  }
  if (detail && /missing OAuth client/i.test(detail)) {
    return `Accesso con Google non configurato: manca il Client ID in Supabase → Authentication → Providers → Google.${guide}`;
  }
  if (detail && /provider is not enabled/i.test(detail)) {
    return `Accesso con Google non abilitato in Supabase → Authentication → Providers.${guide}`;
  }
  return `Accesso con Google non disponibile: verifica il provider Google in Supabase e il redirect URL /auth.${guide}`;
}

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
    "Configurazione cloud in corso: l’accesso sarà disponibile appena Lovable Cloud sarà collegato. Puoi intanto esplorare la demo.";

  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | undefined;

    try {
      // Controllo sessione esistente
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

      // Listener istantaneo al ritorno da Google OAuth
      const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session) {
          navigate({
            to: "/ufficio/$section",
            params: { section: "panoramica" },
            replace: true,
          });
        }
      });
      subscription = listener.subscription;
    } catch (sessionError) {
      console.warn("Supabase session check unavailable", sessionError);
      setCloudUnavailable(true);
    }

    return () => {
      active = false;
      subscription?.unsubscribe();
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
            emailRedirectTo: `${window.location.origin}/auth`,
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
      const redirectUri = `${window.location.origin}/auth`;
      const provider = await checkSupabaseGoogleProvider();

      if (provider.ready) {
        const { error: oauthError } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: redirectUri,
            scopes: GOOGLE_WORKSPACE_SCOPES,
            queryParams: {
              access_type: "offline",
              prompt: "consent",
            },
          },
        });
        if (oauthError) {
          setError(oauthError.message || "Accesso con Google non riuscito.");
        }
        return;
      }

      // Fallback: sulle anteprime Lovable il broker OAuth può usare l'app Google gestita.
      if (await hasLovableOAuthBroker()) {
        const result = await lovable.auth.signInWithOAuth("google", {
          redirect_uri: redirectUri,
          extraParams: {
            scope: GOOGLE_WORKSPACE_SCOPES,
            access_type: "offline",
            prompt: "consent",
          },
        });
        if ("error" in result && result.error) {
          setError(
            result.error instanceof Error
              ? result.error.message
              : "Accesso con Google non riuscito.",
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
        return;
      }

      setError(googleUnavailableMessage(provider.detail));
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
          <p>
            Connetti il tuo account Google per gestire preventivi, calendario e contatti in un colpo
            solo.
          </p>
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
          <svg
            className="oauth-g-svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          Continua con Google (Gmail, Calendar, Rubrica)
        </button>

        <div
          className="oauth-features-badge"
          style={{
            display: "flex",
            gap: "10px",
            justifyContent: "center",
            margin: "10px 0",
            fontSize: "0.8rem",
            opacity: 0.85,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <Mail size={13} /> Gmail
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <Calendar size={13} /> Calendario
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <Smartphone size={13} /> Rubrica
          </span>
        </div>

        <div className="auth-divider">
          <span>oppure con email e password</span>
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
            Google ti chiederà l'autorizzazione per Gmail, Calendario e Contatti per consentire alle
            impiegate AI di inviare preventivi e memorizzare sopralluoghi per conto tuo.
          </span>
        </div>
      </section>
    </div>
  );
}
