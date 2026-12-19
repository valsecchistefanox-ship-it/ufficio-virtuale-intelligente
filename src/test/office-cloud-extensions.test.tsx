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
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Office } from "@/components/office/Office";
import { demoData } from "@/lib/office/demo";
import { toCloudWorkspaceExtensions } from "@/lib/office/extensions";
import {
  emptyWorkspaceExtensions,
  saveWorkspaceExtensions,
  type WorkspaceExtensions,
} from "@/lib/office/workspace-store";
import type { Section } from "@/lib/office/model";

const USER_ID = "user-cloud";
const STORAGE_KEY = `ufficio_v2_ext:${USER_ID}`;

const api = vi.hoisted(() => ({
  getWorkspaceExtensions: vi.fn(),
  saveWorkspaceExtensions: vi.fn(),
  getHandoffs: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "user-cloud", email: "cloud@example.com" } },
        error: null,
      })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}));

vi.mock("@/lib/office.functions", () => ({
  getWorkspaceExtensions: (...args: unknown[]) => api.getWorkspaceExtensions(...args),
  saveWorkspaceExtensions: (...args: unknown[]) => api.saveWorkspaceExtensions(...args),
  getHandoffs: (...args: unknown[]) => api.getHandoffs(...args),
  saveEntry: vi.fn(),
  deleteEntry: vi.fn(),
  saveSkill: vi.fn(),
  saveSettings: vi.fn(),
  askAssistant: vi.fn(),
  getMessages: vi.fn(),
  importEntries: vi.fn(),
  createHandoff: vi.fn(),
  updateHandoffStatus: vi.fn(),
  importHandoffs: vi.fn(),
  analyzeQuoteAssistant: vi.fn(),
}));

function supplierWorkspace(name: string): WorkspaceExtensions {
  const workspace = emptyWorkspaceExtensions();
  workspace.suppliers.push({
    id: `sup-${name}`,
    name,
    category: "Serramenti",
    contact: "",
    phone: "",
    email: "",
    leadTimeDays: 10,
    notes: "",
  });
  return workspace;
}

async function renderOffice(section: Section) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const officeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/ufficio/$section",
    component: () => (
      <Office data={demoData} section={section} q="" page={1} onSearch={vi.fn()} onPage={vi.fn()} />
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([officeRoute]),
    history: createMemoryHistory({ initialEntries: [`/ufficio/${section}`] }),
  });
  await router.load();
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  api.getWorkspaceExtensions.mockReset();
  api.saveWorkspaceExtensions.mockReset();
  api.getHandoffs.mockReset();
  api.getHandoffs.mockResolvedValue({ handoffs: [] });
  api.getWorkspaceExtensions.mockResolvedValue({
    extensions: null,
    revision: 0,
    updatedAt: null,
  });
  api.saveWorkspaceExtensions.mockImplementation(
    async ({ data }: { data: { extensions: unknown; expectedRevision?: number } }) => ({
      extensions: data.extensions,
      revision: (data.expectedRevision ?? 0) + 1,
      updatedAt: "2026-12-19T10:00:00.000Z",
      saved: true,
      conflict: false,
    }),
  );
});

describe("Office cloud workspace extensions", () => {
  it("hydrates the workspace from the cloud snapshot and saves later edits", async () => {
    const cloudWorkspace = supplierWorkspace("Fornitore Cloud");
    api.getWorkspaceExtensions.mockResolvedValue({
      extensions: toCloudWorkspaceExtensions(cloudWorkspace),
      revision: 3,
      updatedAt: "2026-12-19T09:00:00.000Z",
    });

    await renderOffice("operazioni");

    await waitFor(() => {
      const cached = window.localStorage.getItem(STORAGE_KEY);
      const parsed = JSON.parse(cached ?? "{}") as { suppliers?: Array<{ name: string }> };
      expect(parsed.suppliers?.[0]?.name).toBe("Fornitore Cloud");
    });

    fireEvent.click(screen.getByRole("tab", { name: /Fornitori/i }));
    expect(screen.getByText("Fornitore Cloud")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Ragione sociale/i), {
      target: { value: "Fornitore Locale" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi fornitore/i }));

    await waitFor(() => expect(api.saveWorkspaceExtensions).toHaveBeenCalledTimes(1));
    const call = api.saveWorkspaceExtensions.mock.calls[0]?.[0] as {
      data: { extensions: Record<string, unknown>; expectedRevision: number };
    };
    expect(call.data.expectedRevision).toBe(3);
    expect(call.data.extensions).not.toHaveProperty("handoffs");
    expect(
      (call.data.extensions["suppliers"] as Array<{ name: string }>).map((item) => item.name),
    ).toEqual(["Fornitore Locale", "Fornitore Cloud"]);

    await waitFor(() => {
      const cached = window.localStorage.getItem(STORAGE_KEY);
      expect(
        (JSON.parse(cached ?? "{}") as WorkspaceExtensions).suppliers.map((item) => item.name),
      ).toEqual(["Fornitore Locale", "Fornitore Cloud"]);
    });
  });

  it("uploads a legacy local workspace when the user has no cloud snapshot yet", async () => {
    const localWorkspace = supplierWorkspace("Fornitore Migrato");
    saveWorkspaceExtensions(USER_ID, localWorkspace);

    await renderOffice("operazioni");

    await waitFor(() => expect(api.saveWorkspaceExtensions).toHaveBeenCalledTimes(1));
    const call = api.saveWorkspaceExtensions.mock.calls[0]?.[0] as {
      data: {
        extensions: { suppliers: Array<{ name: string }> };
        expectedRevision: number;
      };
    };
    expect(call.data.expectedRevision).toBe(0);
    expect(call.data.extensions.suppliers.map((item) => item.name)).toEqual(["Fornitore Migrato"]);

    fireEvent.click(screen.getByRole("tab", { name: /Fornitori/i }));
    expect(await screen.findByText("Fornitore Migrato")).toBeInTheDocument();
  });

  it("keeps local edits and warns when another device updated the cloud snapshot", async () => {
    const cloudWorkspace = supplierWorkspace("Fornitore Cloud");
    const cloud = toCloudWorkspaceExtensions(cloudWorkspace);
    api.getWorkspaceExtensions.mockResolvedValue({
      extensions: cloud,
      revision: 3,
      updatedAt: "2026-12-19T09:00:00.000Z",
    });
    api.saveWorkspaceExtensions.mockResolvedValue({
      extensions: cloud,
      revision: 4,
      updatedAt: "2026-12-19T11:00:00.000Z",
      saved: false,
      conflict: true,
    });

    await renderOffice("operazioni");
    await waitFor(() => expect(window.localStorage.getItem(STORAGE_KEY)).not.toBeNull());

    fireEvent.click(screen.getByRole("tab", { name: /Fornitori/i }));
    fireEvent.change(screen.getByLabelText(/Ragione sociale/i), {
      target: { value: "Fornitore Locale" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Aggiungi fornitore/i }));

    expect(
      await screen.findByText(/Un altro dispositivo ha aggiornato lo spazio di lavoro/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Fornitore Locale")).toBeInTheDocument();
  });
});
