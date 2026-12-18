export interface TechnicalDrawing {
  id: string;
  itemDescription: string;
  widthMm: number;
  heightMm: number;
  typology: "finestra" | "portafinestra" | "scorrevole" | "box_doccia" | "parapetto";
  leaves: number;
  svg: string;
  summary: string;
}

export function parseDimensions(text: string): { width: number; height: number } {
  const match = text.match(/(\d{3,4})\s*(?:[xX×*]|per)\s*(\d{3,4})/);
  if (match && match[1] && match[2]) {
    const w = parseInt(match[1], 10);
    const h = parseInt(match[2], 10);
    return {
      width: Math.max(300, Math.min(w, 4000)),
      height: Math.max(300, Math.min(h, 4000)),
    };
  }
  const lower = text.toLowerCase();
  if (lower.includes("box doccia")) return { width: 800, height: 1950 };
  if (lower.includes("parapetto")) return { width: 2000, height: 1100 };
  if (lower.includes("porta") || lower.includes("portafinestra")) return { width: 900, height: 2150 };
  return { width: 1200, height: 1400 };
}

export function detectTypology(text: string): {
  typology: "finestra" | "portafinestra" | "scorrevole" | "box_doccia" | "parapetto";
  leaves: number;
} {
  const lower = text.toLowerCase();
  if (lower.includes("box doccia")) return { typology: "box_doccia", leaves: 1 };
  if (lower.includes("parapetto")) return { typology: "parapetto", leaves: 1 };
  if (lower.includes("scorrevole")) return { typology: "scorrevole", leaves: 2 };
  if (lower.includes("porta") || lower.includes("portafinestra")) {
    const leaves = lower.includes("2 ante") || lower.includes("due ante") ? 2 : 1;
    return { typology: "portafinestra", leaves };
  }
  const leaves = lower.includes("1 anta") || lower.includes("singola") ? 1 : 2;
  return { typology: "finestra", leaves };
}

export function generateDrawingSvg(
  widthMm: number,
  heightMm: number,
  typology: string,
  leaves: number,
): string {
  const viewBoxW = 500;
  const viewBoxH = 380;
  const padX = 65;
  const padY = 45;
  const drawAreaW = viewBoxW - padX * 2;
  const drawAreaH = viewBoxH - padY * 2;
  const scale = Math.min(drawAreaW / widthMm, drawAreaH / heightMm);
  const frameW = Math.round(widthMm * scale);
  const frameH = Math.round(heightMm * scale);
  const x0 = padX + Math.round((drawAreaW - frameW) / 2);
  const y0 = padY + Math.round((drawAreaH - frameH) / 2);
  const strokeColor = "#2563eb";
  const glassColor = "#e0f2fe";
  const frameColor = "#1e293b";
  const dimensionColor = "#dc2626";
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxW} ${viewBoxH}" class="cad-technical-svg" style="width:100%;height:auto;background:#fff;border-radius:6px;border:1px solid #e2e8f0;">`,
  );
  parts.push(
    `<defs><pattern id="cadGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" stroke-width="1"/></pattern></defs>`,
  );
  parts.push(`<rect width="100%" height="100%" fill="url(#cadGrid)"/>`);
  // Telaio esterno
  parts.push(
    `<rect x="${x0}" y="${y0}" width="${frameW}" height="${frameH}" fill="#cbd5e1" stroke="${frameColor}" stroke-width="3" rx="1"/>`,
  );
  // Profilo interno
  const profileThick = Math.max(6, Math.round(14 * scale));
  const innerX = x0 + profileThick;
  const innerY = y0 + profileThick;
  const innerW = frameW - profileThick * 2;
  const innerH = frameH - profileThick * 2;
  if (typology === "parapetto") {
    parts.push(
      `<rect x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" fill="${glassColor}" fill-opacity="0.75" stroke="${strokeColor}" stroke-width="2"/>`,
    );
    parts.push(
      `<line x1="${x0}" y1="${y0 + frameH - 10}" x2="${x0 + frameW}" y2="${y0 + frameH - 10}" stroke="#475569" stroke-width="8"/>`,
    );
    parts.push(
      `<text x="${viewBoxW / 2}" y="${y0 + frameH / 2}" font-size="12" fill="#0284c7" text-anchor="middle" font-family="monospace">Vetro Stratificato 8+8.2 PVB</text>`,
    );
  } else if (typology === "box_doccia") {
    parts.push(
      `<rect x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" fill="${glassColor}" fill-opacity="0.8" stroke="${strokeColor}" stroke-width="2"/>`,
    );
    parts.push(
      `<circle cx="${innerX + innerW - 14}" cy="${innerY + innerH / 2}" r="4" fill="#0f172a"/>`,
    );
    parts.push(
      `<text x="${viewBoxW / 2}" y="${y0 + frameH / 2}" font-size="12" fill="#0284c7" text-anchor="middle" font-family="monospace">Cristallo Temperato 8mm</text>`,
    );
  } else {
    const leafW = leaves === 2 ? Math.round(innerW / 2) : innerW;
    for (let i = 0; i < leaves; i++) {
      const lx = innerX + i * leafW;
      parts.push(
        `<rect x="${lx + 2}" y="${innerY + 2}" width="${leafW - 4}" height="${innerH - 4}" fill="${glassColor}" stroke="${frameColor}" stroke-width="2"/>`,
      );
      if (i === 0) {
        parts.push(
          `<path d="M ${lx + 4} ${innerY + 4} L ${lx + leafW - 6} ${innerY + innerH / 2} L ${lx + 4} ${innerY + innerH - 6}" fill="none" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="1.5"/>`,
        );
        parts.push(
          `<circle cx="${lx + leafW - 12}" cy="${innerY + innerH / 2}" r="3" fill="#0f172a"/>`,
        );
      } else {
        parts.push(
          `<path d="M ${lx + leafW - 4} ${innerY + 4} L ${lx + 6} ${innerY + innerH / 2} L ${lx + leafW - 4} ${innerY + innerH - 6}" fill="none" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="1.5"/>`,
        );
        parts.push(
          `<circle cx="${lx + 12}" cy="${innerY + innerH / 2}" r="3" fill="#0f172a"/>`,
        );
      }
    }
  }
  // Quote esterne (Rosso CAD)
  const dimTopY = y0 - 16;
  parts.push(
    `<line x1="${x0}" y1="${dimTopY}" x2="${x0 + frameW}" y2="${dimTopY}" stroke="${dimensionColor}" stroke-width="1.5"/>`,
  );
  parts.push(
    `<line x1="${x0}" y1="${dimTopY - 5}" x2="${x0}" y2="${y0 + 2}" stroke="${dimensionColor}" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${x0 + frameW}" y1="${dimTopY - 5}" x2="${x0 + frameW}" y2="${y0 + 2}" stroke="${dimensionColor}" stroke-width="1"/>`,
  );
  parts.push(
    `<text x="${x0 + frameW / 2}" y="${dimTopY - 4}" font-size="12" fill="${dimensionColor}" font-weight="bold" text-anchor="middle" font-family="monospace">L = ${widthMm} mm</text>`,
  );
  const dimRightX = x0 + frameW + 16;
  parts.push(
    `<line x1="${dimRightX}" y1="${y0}" x2="${dimRightX}" y2="${y0 + frameH}" stroke="${dimensionColor}" stroke-width="1.5"/>`,
  );
  parts.push(
    `<line x1="${x0 + frameW - 2}" y1="${y0}" x2="${dimRightX + 5}" y2="${y0}" stroke="${dimensionColor}" stroke-width="1"/>`,
  );
  parts.push(
    `<line x1="${x0 + frameW - 2}" y1="${y0 + frameH}" x2="${dimRightX + 5}" y2="${y0 + frameH}" stroke="${dimensionColor}" stroke-width="1"/>`,
  );
  parts.push(
    `<text x="${dimRightX + 15}" y="${y0 + frameH / 2 + 4}" font-size="12" fill="${dimensionColor}" font-weight="bold" font-family="monospace" transform="rotate(90 ${dimRightX + 15} ${y0 + frameH / 2})" text-anchor="middle">H = ${heightMm} mm</text>`,
  );
  // Cartiglio
  const scaleRatio = Math.max(1, Math.round(1 / scale));
  parts.push(
    `<text x="${x0}" y="${viewBoxH - 12}" font-size="11" fill="#475569" font-family="sans-serif">Prospetto: ${typology.toUpperCase()} ${leaves > 1 ? leaves + " ANTE" : ""} | Scala indicativa: 1:${scaleRatio}</text>`,
  );
  parts.push(`</svg>`);
  return parts.join("\n");
}

export function createTechnicalDrawings(items: { description: string }[]): TechnicalDrawing[] {
  return items.map((item, index) => {
    const { width, height } = parseDimensions(item.description);
    const { typology, leaves } = detectTypology(item.description);
    const svg = generateDrawingSvg(width, height, typology, leaves);
    return {
      id: "cad-" + (index + 1),
      itemDescription: item.description,
      widthMm: width,
      heightMm: height,
      typology,
      leaves,
      svg,
      summary: `Prospetto quotato ${width}×${height} mm (${typology})`,
    };
  });
}
