import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SurveyAttachmentsPanel } from "@/components/office/SurveyAttachmentsPanel";
import { emptyEntry } from "@/lib/office/model";

const api = vi.hoisted(() => ({
  analyzeSurvey: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "user-1" } },
        error: null,
      })),
    },
    storage: {
      from: () => ({
        upload: api.upload,
        remove: api.remove,
      }),
    },
  },
}));

vi.mock("@/lib/survey.functions", () => ({ analyzeSurvey: api.analyzeSurvey }));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

beforeEach(() => {
  api.analyzeSurvey.mockReset();
  api.upload.mockReset();
  api.remove.mockReset();
  api.upload.mockResolvedValue({ error: null });
  api.remove.mockResolvedValue({ error: null });
});

function renderPanel(onNotice = vi.fn(), onAttachmentsChange = vi.fn()) {
  return render(
    <SurveyAttachmentsPanel
      entry={{ ...emptyEntry("lavori"), title: "Box doccia" }}
      demo={false}
      onAppendNotes={vi.fn()}
      onNotice={onNotice}
      onAttachmentsChange={onAttachmentsChange}
    />,
  );
}

function chooseFile(name = "foto.jpg", type = "image/jpeg") {
  const file = new File(["contenuto foto"], name, { type });
  const input = screen.getByLabelText(/Seleziona file o foto/i);
  fireEvent.change(input, { target: { files: [file] } });
}

function fillRequest() {
  fireEvent.change(screen.getByLabelText(/Cosa deve estrarre/i), {
    target: { value: "Estrai misure del vano" },
  });
}

describe("Survey attachments panel recovery", () => {
  it("removes uploaded files when the analysis call fails unexpectedly", async () => {
    api.analyzeSurvey.mockRejectedValue(new Error("Rete non disponibile"));
    const onNotice = vi.fn();
    const onAttachmentsChange = vi.fn();
    renderPanel(onNotice, onAttachmentsChange);
    chooseFile();
    fillRequest();
    fireEvent.click(screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i }));

    expect(await screen.findByText("Rete non disponibile")).toBeInTheDocument();
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    const paths = api.remove.mock.calls[0]?.[0] as string[];
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/^user-1\//);
    await waitFor(() => expect(onAttachmentsChange).toHaveBeenLastCalledWith([]));
    expect(onAttachmentsChange.mock.calls[0]?.[0]).toHaveLength(1);
  });

  it("keeps the analysis error visible when remote cleanup itself fails", async () => {
    api.analyzeSurvey.mockRejectedValue(new Error("Rete non disponibile"));
    api.remove.mockRejectedValue(new Error("Storage non raggiungibile"));
    const onAttachmentsChange = vi.fn();
    renderPanel(vi.fn(), onAttachmentsChange);
    chooseFile();
    fillRequest();
    fireEvent.click(screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i }));

    expect(await screen.findByText("Rete non disponibile")).toBeInTheDocument();
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    expect(onAttachmentsChange).toHaveBeenCalledTimes(1);
    expect(onAttachmentsChange.mock.calls[0]?.[0]).toHaveLength(1);
  });

  it("unlinks a selected attachment and removes its remote file", async () => {
    api.analyzeSurvey.mockResolvedValue({ text: "Analisi ok", error: null });
    const onAttachmentsChange = vi.fn();
    renderPanel(vi.fn(), onAttachmentsChange);
    chooseFile("foto.jpg");
    chooseFile("planimetria.pdf", "application/pdf");
    fillRequest();
    fireEvent.click(screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i }));

    expect(await screen.findByText("Analisi ok")).toBeInTheDocument();
    expect(api.upload).toHaveBeenCalledTimes(2);
    expect(onAttachmentsChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ name: "foto.jpg", type: "image/jpeg" }),
      expect.objectContaining({ name: "planimetria.pdf", type: "application/pdf" }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: /Rimuovi foto.jpg/i }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    const removedPaths = api.remove.mock.calls[0]?.[0] as string[];
    expect(removedPaths).toHaveLength(1);
    expect(removedPaths[0]).toMatch(/-foto\.jpg$/);
    expect(onAttachmentsChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ name: "planimetria.pdf", type: "application/pdf" }),
    ]);
    expect(screen.queryByText("foto.jpg")).not.toBeInTheDocument();
    expect(screen.getByText("planimetria.pdf")).toBeInTheDocument();
  });

  it("removes only newly uploaded files when a later upload fails", async () => {
    let call = 0;
    api.upload.mockImplementation(async () => {
      call += 1;
      return call === 1
        ? { error: null }
        : { error: { message: "Bucket temporaneamente non disponibile" } };
    });
    const onNotice = vi.fn();
    renderPanel(onNotice);
    chooseFile("prima.jpg");
    chooseFile("seconda.jpg");
    fillRequest();
    fireEvent.click(screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i }));

    expect(
      await screen.findByText(/Caricamento di «seconda.jpg» non riuscito/i),
    ).toBeInTheDocument();
    expect(api.analyzeSurvey).not.toHaveBeenCalled();
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    const paths = api.remove.mock.calls[0]?.[0] as string[];
    expect(paths).toHaveLength(1);
  });

  it("reuses already uploaded attachments when retrying after a reported analysis error", async () => {
    api.analyzeSurvey
      .mockResolvedValueOnce({ text: "", error: "Analisi non riuscita, riprova." })
      .mockResolvedValueOnce({ text: "Misure rilevate: 1200 × 1400 mm", error: null });
    renderPanel();
    chooseFile();
    fillRequest();
    const button = screen.getByRole("button", { name: /Analizza con Impiegata Tecnica/i });
    fireEvent.click(button);

    expect(await screen.findByText("Analisi non riuscita, riprova.")).toBeInTheDocument();
    expect(api.upload).toHaveBeenCalledTimes(1);
    expect(api.remove).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(await screen.findByText("Misure rilevate: 1200 × 1400 mm")).toBeInTheDocument();
    expect(api.upload).toHaveBeenCalledTimes(1);
    expect(api.analyzeSurvey).toHaveBeenCalledTimes(2);
    const firstPath = api.analyzeSurvey.mock.calls[0]?.[0]?.data?.attachments?.[0]?.path;
    const retryPath = api.analyzeSurvey.mock.calls[1]?.[0]?.data?.attachments?.[0]?.path;
    expect(retryPath).toBe(firstPath);
  });
});
