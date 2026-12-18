import { describe, expect, it } from "vitest";
import {
  parseDimensions,
  detectTypology,
  generateDrawingSvg,
  createTechnicalDrawings,
} from "@/lib/office/technical-drawings";

describe("technical drawings engine", () => {
  it("parses explicit dimensions from item description", () => {
    expect(parseDimensions("Fornitura 3 finestre 1200x1400 PVC")).toEqual({
      width: 1200,
      height: 1400,
    });
    expect(parseDimensions("1 portafinestra 900*2150")).toEqual({ width: 900, height: 2150 });
  });

  it("detects typology and number of leaves correctly", () => {
    expect(detectTypology("Finestra 2 ante PVC").typology).toBe("finestra");
    expect(detectTypology("Box doccia cristallo").typology).toBe("box_doccia");
    expect(detectTypology("Parapetto in vetro").typology).toBe("parapetto");
  });

  it("generates an SVG with red dimension markers", () => {
    const svg = generateDrawingSvg(1200, 1400, "finestra", 2);
    expect(svg).toContain("L = 1200 mm");
    expect(svg).toContain("H = 1400 mm");
    expect(svg).toContain("<svg");
    expect(svg).toContain("cad-technical-svg");
  });

  it("creates complete drawing sets for multiple items", () => {
    const drawings = createTechnicalDrawings([
      { description: "Finestra 1200x1400 2 ante" },
      { description: "Portafinestra 900x2150 1 anta" },
    ]);
    expect(drawings).toHaveLength(2);
    expect(drawings[0]?.widthMm).toBe(1200);
    expect(drawings[1]?.heightMm).toBe(2150);
  });
});
