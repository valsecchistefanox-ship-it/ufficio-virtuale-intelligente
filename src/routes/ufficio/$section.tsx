import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { Office } from "@/components/office/Office";
import { Onboarding } from "@/components/office/Onboarding";
import { supabase } from "@/integrations/supabase/client";
import { getOffice, saveSettings } from "@/lib/office.functions";
import { isSection, pageNumber, querySchema, titles, type Settings } from "@/lib/office/model";

export const Route = createFileRoute("/ufficio/$section")({
  validateSearch: (search: Record<string, unknown>) => {
    const rawPage = search["page"];
    const parsed = querySchema.safeParse({
      q: typeof search["q"] === "string" ? search["q"] : undefined,
      page:
        typeof rawPage === "number"
          ? rawPage
          : typeof rawPage === "string" && rawPage.trim() !== ""
            ? Number(rawPage)
            : undefined,
    });
    return parsed.success ? parsed.data : {};
  },
  beforeLoad: ({ params }) => {
    if (!isSection(params.section)) {
      throw redirect({
        to: "/ufficio/$section",
        params: { section: "panoramica" },
      });
    }
  },
  head: ({ params }) => {
    const title = isSection(params.section)
      ? `${titles[params.section]} — Ufficio`
      : "Il mio ufficio";
    return {
      meta: [
        { title },
        {
          name: "description",
          content: "Spazio di lavoro personale dell'ufficio virtuale.",
        },
      ],
    };
  },
  component: OfficeSectionPage,
});

function OfficeSectionPage() {
  const { section } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const getOfficeFn = useServerFn(getOffice);
  const saveSettingsFn = useServerFn(saveSettings);
  const [onboardingPending, setOnboardingPending] = useState(false);
  const [onboardingError, setOnboardingError] = useState("");

  const [authState, setAuthState] = useState<"checking" | "authenticated" | "unauthenticated">(
    "checking",
  );
  const [userId, setUserId] = useState<string | null>(null);

  const currentSection = isSection(section) ? section : "panoramica";
  const q = search.q ?? "";
  const page = pageNumber(search.page);

  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | undefined;
    let redirectTimer: ReturnType<typeof setTimeout> | undefined;
    let resolved = false;

    // Al ritorno da Google OAuth i token possono essere nell'hash o come ?code=…
    // In quel caso il client Supabase sta ancora completando lo scambio: diamo più tempo.
    const hasOAuthCallback =
      typeof window !== "undefined" &&
      (() => {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        const searchParams = new URLSearchParams(window.location.search.replace(/^\?/, ""));
        return (
          hashParams.has("access_token") ||
          hashParams.has("refresh_token") ||
          hashParams.has("error_description") ||
          searchParams.has("code") ||
          searchParams.has("error_description")
        );
      })();
    const redirectGraceMs = hasOAuthCallback ? 6000 : 1500;

    const clearRedirectTimer = () => {
      if (redirectTimer !== undefined) {
        clearTimeout(redirectTimer);
        redirectTimer = undefined;
      }
    };

    const markAuthenticated = (id: string) => {
      if (!active) return;
      resolved = true;
      clearRedirectTimer();
      setUserId(id);
      setAuthState("authenticated");
    };

    // Diamo al client Supabase e al listener onAuthStateChange il tempo di completare
    // lo scambio token OAuth prima di considerare l'utente non autenticato.
    const scheduleAuthRedirect = () => {
      if (!active || resolved || redirectTimer !== undefined) return;
      redirectTimer = setTimeout(() => {
        redirectTimer = undefined;
        if (!active || resolved) return;
        setUserId(null);
        setAuthState("unauthenticated");
        navigate({ to: "/auth", replace: true });
      }, redirectGraceMs);
    };

    try {
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return;
          if (data.session) {
            markAuthenticated(data.session.user.id);
          } else if (!hasOAuthCallback) {
            // Sessione assente: il listener onAuthStateChange ha comunque la precedenza
            // se nel frattempo arriva SIGNED_IN / INITIAL_SESSION con sessione valida.
            scheduleAuthRedirect();
          }
        })
        .catch((sessionError) => {
          if (!active) return;
          console.warn("Supabase session unavailable", sessionError);
          scheduleAuthRedirect();
        });

      const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (session) {
          markAuthenticated(session.user.id);
        } else if (event === "SIGNED_OUT") {
          resolved = false;
          clearRedirectTimer();
          setUserId(null);
          setAuthState("unauthenticated");
          navigate({ to: "/auth", replace: true });
        } else if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
          // Fallback solo dopo il grace period, così lo scambio OAuth iniziale
          // non viene interrotto da un redirect prematuro.
          scheduleAuthRedirect();
        }
      });
      subscription = listener.subscription;
    } catch (authError) {
      // Missing cloud configuration: fall back to the auth page instead of a blank screen.
      console.warn("Supabase auth unavailable", authError);
      scheduleAuthRedirect();
    }

    return () => {
      active = false;
      clearRedirectTimer();
      subscription?.unsubscribe();
    };
  }, [navigate]);

  const officeQuery = useQuery({
    // The user id is part of the key so cached rows can never be reused across accounts.
    queryKey: ["office", userId, currentSection, q, page],
    queryFn: () =>
      getOfficeFn({
        data: { section: currentSection, q, page },
      }),
    enabled: authState === "authenticated" && userId !== null,
  });

  if (authState !== "authenticated" || userId === null || officeQuery.isPending) {
    return (
      <div className="office-loading" role="status">
        <div className="brand-mark">
          <Building2 size={24} />
        </div>
        <p>Apro il tuo ufficio…</p>
      </div>
    );
  }

  if (officeQuery.isError) {
    return (
      <div className="office-loading" role="alert">
        <p>Non riesco a caricare i dati del tuo ufficio.</p>
        <div className="landing-cta">
          <button type="button" className="button primary" onClick={() => officeQuery.refetch()}>
            Riprova
          </button>
          <button
            type="button"
            className="button"
            onClick={() => navigate({ to: "/auth", replace: true })}
          >
            Torna all&apos;accesso
          </button>
        </div>
      </div>
    );
  }

  const saveOnboarding = async (next: Settings) => {
    setOnboardingPending(true);
    setOnboardingError("");
    try {
      await saveSettingsFn({ data: next });
      await officeQuery.refetch();
    } catch (err) {
      setOnboardingError(
        err instanceof Error
          ? err.message
          : "Non riesco a salvare i dati aziendali. Riprova tra un istante.",
      );
    } finally {
      setOnboardingPending(false);
    }
  };

  const office = officeQuery.data;
  if (!office) {
    return (
      <div className="office-loading" role="status">
        <div className="brand-mark">
          <Building2 size={24} />
        </div>
        <p>Apro il tuo ufficio…</p>
      </div>
    );
  }

  if (!office.settings.profile.onboarding_completed) {
    return (
      <Onboarding
        initial={office.settings}
        pending={onboardingPending}
        error={onboardingError}
        onComplete={(next) => void saveOnboarding(next)}
        onSkip={() =>
          void saveOnboarding({
            ...office.settings,
            profile: { ...office.settings.profile, onboarding_completed: true },
          })
        }
      />
    );
  }

  return (
    <Office
      data={office}
      section={currentSection}
      q={q}
      page={page}
      onSearch={(nextQ) =>
        navigate({
          to: "/ufficio/$section",
          params: { section: currentSection },
          search: nextQ ? { q: nextQ, page: 1 } : {},
        })
      }
      onPage={(nextPage) =>
        navigate({
          to: "/ufficio/$section",
          params: { section: currentSection },
          search: { ...(q ? { q } : {}), page: nextPage },
        })
      }
    />
  );
}
