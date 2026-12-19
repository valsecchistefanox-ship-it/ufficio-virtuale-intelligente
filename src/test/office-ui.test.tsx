import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Office } from "@/components/office/Office";
import { demoData } from "@/lib/office/demo";
import type { Section } from "@/lib/office/model";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}));

function DemoOffice({ section }: { section: Section }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  return (
    <Office
      data={demoData}
      section={section}
      demo
      q={q}
      page={page}
      onSearch={(next) => {
        setQ(next);
        setPage(1);
      }}
      onPage={setPage}
    />
  );
}

async function renderOffice(section: Section) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  });

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <div>Home</div>,
  });

  const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/auth",
    component: () => <div>Auth</div>,
  });

  const demoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/demo/$section",
    component: () => (
      <Office data={demoData} section={section} demo onSearch={vi.fn()} onPage={vi.fn()} />
    ),
  });

  const officeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/ufficio/$section",
    component: () => <div>Ufficio</div>,
  });

  const testTree = rootRoute.addChildren([indexRoute, authRoute, demoRoute, officeRoute]);

  const router = createRouter({
    routeTree: testTree,
    history: createMemoryHistory({ initialEntries: [`/demo/${section}`] }),
  });

  await router.load();

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("Office demo UI & confirmation rules", () => {
  it("renders panoramica with all 4 assistants and safety guarantee", async () => {
    await renderOffice("panoramica");

    expect(await screen.findByText(/La tua squadra virtuale/i)).toBeInTheDocument();
    expect(screen.getByText("Sofia")).toBeInTheDocument();
    expect(screen.getByText("Giulia")).toBeInTheDocument();
    expect(screen.getByText("Elena")).toBeInTheDocument();
    expect(screen.getByText("Marta")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Le tue impiegate preparano\. Tu controlli e confermi\. Nessuna azione senza il tuo consenso\./i,
      ),
    ).toBeInTheDocument();
  });

  it("requires explicit confirmation before saving a new entry", async () => {
    await renderOffice("panoramica");

    const addBtn = await screen.findByRole("button", {
      name: /Nuovo preventivo/i,
    });
    fireEvent.click(addBtn);

    const titleInput = await screen.findByLabelText(/Titolo \/ descrizione/i);
    fireEvent.change(titleInput, {
      target: { value: "Parapetto terrazza test" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Rivedi e salva/i }));

    expect(await screen.findByText(/Controlla e conferma/i)).toBeInTheDocument();
    expect(
      screen.queryByText("Parapetto terrazza test", { selector: "strong" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Conferma e salva/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Parapetto terrazza test", { selector: "strong" }),
      ).toBeInTheDocument();
    });
  });

  it("allows editing assistant skill.md and enforces minimum length", async () => {
    await renderOffice("impiegate");

    const skillBtn = await screen.findByRole("button", {
      name: /Istruzioni di Sofia/i,
    });
    fireEvent.click(skillBtn);

    const textarea = await screen.findByLabelText(/File skill di Sofia/i);
    const saveBtn = screen.getByRole("button", { name: /Salva istruzioni/i });

    fireEvent.change(textarea, { target: { value: "Troppo corto" } });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(textarea, {
      target: {
        value:
          "# Segreteria personalizzata\nChiedi sempre indirizzo cantiere e fascia oraria prima di proporre un appuntamento.",
      },
    });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    expect(await screen.findByText(/Istruzioni modificate nella demo/i)).toBeInTheDocument();
  });

  it("opens assistant chat in demo mode without external calls", async () => {
    await renderOffice("panoramica");

    const chatBtn = await screen.findByRole("button", {
      name: /Parla con Sofia/i,
    });
    fireEvent.click(chatBtn);

    const input = await screen.findByLabelText(/Messaggio per Sofia/i);
    fireEvent.change(input, {
      target: { value: "Prepara un appuntamento per domani" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invia a Sofia/i }));

    expect(await screen.findByText(/Esempio dimostrativo: sono Sofia/i)).toBeInTheDocument();
  });

  it("forwards a command to the competent colleague automatically in demo mode", async () => {
    await renderOffice("panoramica");

    const chatBtn = await screen.findByRole("button", {
      name: /Parla con Sofia/i,
    });
    fireEvent.click(chatBtn);

    const input = await screen.findByLabelText(/Messaggio per Sofia/i);
    fireEvent.change(input, {
      target: { value: "Prepara un preventivo per il cliente Rossi" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invia a Sofia/i }));

    expect(await screen.findByText(/Inoltro automatico a Giulia/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apri chat di Giulia/i })).toBeInTheDocument();
  });

  it("shows internal-only notices on fatture and email sections", async () => {
    const { unmount } = await renderOffice("fatture");
    expect(
      await screen.findByText(/non sono fatture elettroniche e non sostituiscono l’invio SDI/i),
    ).toBeInTheDocument();
    unmount();

    await renderOffice("email");
    expect(
      await screen.findByText(/Nessuna email viene inviata automaticamente/i),
    ).toBeInTheDocument();
  });
});
