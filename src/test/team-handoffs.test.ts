import { describe, expect, it } from "vitest";
import { planTeamHandoffs } from "@/lib/office/collaboration";
import { emptyEntry } from "@/lib/office/model";

describe("planTeamHandoffs", () => {
  it("keeps the AI suggestion first and does not duplicate it", () => {
    const plan = planTeamHandoffs({
      from: "sofia",
      message: "Prepara un preventivo per il cliente Rossi",
      draft: null,
      suggestion: { to: "giulia", reason: "Serve un preventivo." },
    });
    expect(plan.map((item) => item.to)).toEqual(["giulia"]);
    expect(plan[0]?.reason).toBe("Serve un preventivo.");
  });

  it("routes a quote draft from Giulia to Marta, Elena and Sofia", () => {
    const draft = {
      ...emptyEntry("lavori"),
      title: "Preventivo Rossi",
      amount: 1200,
      status: "Preventivo",
    };
    const plan = planTeamHandoffs({ from: "giulia", message: "Prepara preventivo", draft });
    expect(plan.map((item) => item.to)).toEqual(["marta", "elena", "sofia"]);
    expect(plan.every((item) => item.to !== "giulia")).toBe(true);
  });

  it("routes keyword commands to the competent colleague without self-handoff", () => {
    expect(
      planTeamHandoffs({ from: "sofia", message: "Verifica la fattura e l'acconto" }).map(
        (item) => item.to,
      ),
    ).toEqual(["elena"]);
    expect(
      planTeamHandoffs({ from: "giulia", message: "Prepara un sopralluogo e distinta misure" }).map(
        (item) => item.to,
      ),
    ).toEqual(["marta"]);
    expect(
      planTeamHandoffs({ from: "elena", message: "Fissa un appuntamento in agenda" }).map(
        (item) => item.to,
      ),
    ).toEqual(["sofia"]);
    expect(
      planTeamHandoffs({ from: "giulia", message: "Prepara un preventivo" }).map((item) => item.to),
    ).toEqual([]);
  });

  it("handles a draft without amount or customer communication status", () => {
    const draft = {
      ...emptyEntry("lavori"),
      title: "Ordine interno",
      amount: 0,
      status: "Accettato",
    };
    const plan = planTeamHandoffs({ from: "giulia", message: "Ordine confermato", draft });
    expect(plan.map((item) => item.to)).toEqual(["marta"]);
  });

  it("routes a draft from another colleague to the owner of the area", () => {
    expect(
      planTeamHandoffs({
        from: "sofia",
        message: "Organizza un sopralluogo per il cliente",
        draft: { ...emptyEntry("agenda"), title: "Sopralluogo" },
      }).map((item) => item.to),
    ).toEqual(["marta"]);
  });
});
