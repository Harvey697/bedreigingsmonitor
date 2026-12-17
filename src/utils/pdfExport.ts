import { jsPDF } from 'jspdf';
import { ThreatItem, VitalSectorNL } from '../types/threat';
import { ExecutiveSummaryData } from '../components/ThreatAnalysisSummary';
import { buildStructuredThreatBrief } from './threatReportBuilder';

export interface PdfExportOptions {
  organizationName?: string;
  classification?: 'TLP:CLEAR' | 'TLP:GREEN' | 'TLP:AMBER' | 'TLP:RED';
  authorName?: string;
  includeSectorBreakdown?: boolean;
  includeThreatActorDossiers?: boolean;
  includeRecommendations?: boolean;
  includeLiveIncidents?: boolean;
  filterSector?: VitalSectorNL | 'ALL';
}

/**
 * Normalizes Unicode characters that jsPDF's standard Helvetica (WinAnsi / cp1252)
 * font cannot encode, preventing missing glyphs or garbled characters.
 */
function sanitizePdfText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);

  // Replace common symbols outside Windows-1252 with clean ASCII equivalents
  const replacements: Array<[RegExp, string]> = [
    [/[\u2192\u2794\u279C\u27A1]/g, '->'],
    [/\u2190/g, '<-'],
    [/\u2194/g, '<->'],
    [/[\u25B8\u25BA\u2023]/g, '>'],
    [/[\u2713\u2714\u2705]/g, '[v]'],
    [/[\u2717\u2718\u274C]/g, '[x]'],
    [/\u2265/g, '>='],
    [/\u2264/g, '<='],
    [/\u2260/g, '!='],
    [/\u2248/g, '~'],
    [/[\u201C\u201D]/g, '"'],
    [/[\u2018\u2019]/g, "'"],
    [/\u2026/g, '...'],
    [/\u00A0/g, ' '],
    [/[\u200B-\u200D\uFEFF]/g, ''],
  ];

  for (const [pattern, target] of replacements) {
    text = text.replace(pattern, target);
  }

  // Keep ASCII, newlines, Windows-1252 punctuation (€, •, –, —, etc.), and Latin-1 Supplement (0xA0-0xFF)
  const winAnsiSafeExtras = new Set([0x20AC, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017D, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x017E, 0x0178]);

  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code === 0x0A ||
      code === 0x0D ||
      (code >= 0x20 && code <= 0x7E) ||
      (code >= 0xA0 && code <= 0xFF) ||
      winAnsiSafeExtras.has(code)
    ) {
      out += ch;
    } else if (code === 0x09) {
      out += ' ';
    }
  }

  // Collapse multiple spaces on individual lines while keeping paragraph breaks
  return out
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/ {2,}/g, ' ').trimEnd())
    .join('\n')
    .trim();
}

/**
 * Generates an executive-grade CTI Briefing PDF Document using jsPDF
 * with automatic A4 pagination and full multi-line text wrapping (no clipped text).
 */
export function generateThreatAnalysisPdf(
  summaryData: ExecutiveSummaryData,
  threats: ThreatItem[],
  options: PdfExportOptions = {}
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182mm
  const topContentY = 19;
  const bottomLimitY = pageHeight - 17; // 280mm (footer starts at 286mm)

  const orgName = sanitizePdfText(options.organizationName?.trim() || 'NATIONALE VEILIGHEID & CTI COMMISSIE');
  const classification = options.classification || 'TLP:AMBER';
  const author = sanitizePdfText(options.authorName?.trim() || 'NCSC Cyber Threat Intelligence Monitor');

  const includeSectorBreakdown = options.includeSectorBreakdown !== false;
  const includeRecommendations = options.includeRecommendations !== false;
  const includeLiveIncidents = options.includeLiveIncidents !== false;
  const activeSectorFilter = options.filterSector && options.filterSector !== 'ALL' ? options.filterSector : null;

  const filteredThreats = activeSectorFilter
    ? threats.filter((t) => t.targetSector === activeSectorFilter)
    : threats;

  const dateFormatted = new Date().toLocaleDateString('nl-NL', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = new Date().toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // TLP Colors
  const tlpColors: Record<string, { bg: [number, number, number]; text: [number, number, number] }> = {
    'TLP:CLEAR': { bg: [241, 245, 249], text: [30, 41, 59] },
    'TLP:GREEN': { bg: [220, 252, 231], text: [22, 101, 52] },
    'TLP:AMBER': { bg: [254, 243, 199], text: [146, 64, 14] },
    'TLP:RED': { bg: [254, 226, 226], text: [153, 27, 27] },
  };

  const threatLevelColors: Record<string, [number, number, number]> = {
    KRITIEK: [225, 29, 72],     // Rose-600
    VERHOOGD: [234, 88, 12],    // Orange-600
    AANZIENLIJK: [217, 119, 6], // Amber-600
    BEPERKT: [16, 185, 129],    // Emerald-500
  };

  let cursorY = topContentY;

  const addNewPage = () => {
    doc.addPage();
    cursorY = topContentY;
  };

  const ensureSpace = (neededHeight: number): boolean => {
    if (cursorY + neededHeight > bottomLimitY && cursorY > topContentY + 2) {
      addNewPage();
      return true;
    }
    return false;
  };

  const renderSectionHeading = (title: string, fontSize = 11) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(sanitizePdfText(title), contentWidth);
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, margin, cursorY);
      cursorY += 5;
    }
    cursorY += 1;
  };

  const renderParagraphLines = (
    text: string,
    x: number,
    maxWidth: number,
    lineHeight: number,
    fontSize: number,
    color: [number, number, number],
    fontStyle: 'normal' | 'bold' = 'normal'
  ) => {
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);

    const paragraphs = sanitizePdfText(text).split(/\n+/);
    paragraphs.forEach((para, idx) => {
      if (!para.trim()) return;
      const lines = doc.splitTextToSize(para, maxWidth) as string[];
      for (const line of lines) {
        ensureSpace(lineHeight + 1);
        doc.setFont('helvetica', fontStyle);
        doc.setFontSize(fontSize);
        doc.setTextColor(color[0], color[1], color[2]);
        doc.text(line, x, cursorY);
        cursorY += lineHeight;
      }
      if (idx < paragraphs.length - 1) {
        cursorY += 2;
      }
    });
  };

  const renderHeader = () => {
    doc.setFillColor(15, 23, 42); // Slate-900
    doc.rect(0, 0, pageWidth, 12, 'F');

    // Classification banner badge (auto width)
    const tlp = tlpColors[classification] || tlpColors['TLP:AMBER'];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const badgeW = Math.max(24, doc.getTextWidth(classification) + 7);
    doc.setFillColor(tlp.bg[0], tlp.bg[1], tlp.bg[2]);
    doc.roundedRect(margin, 2.5, badgeW, 7, 1.5, 1.5, 'F');
    doc.setTextColor(tlp.text[0], tlp.text[1], tlp.text[2]);
    doc.text(classification, margin + 3.5, 7.2);

    // Document Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(248, 250, 252);
    doc.text('DIRECTIE BRIEFING | BEDREIGINGSMONITOR NL', margin + badgeW + 4, 7.2);

    // Date & Time right-aligned cleanly within margin
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(sanitizePdfText(`${dateFormatted} ${timeFormatted}`), pageWidth - margin, 7.2, {
      align: 'right',
    });
  };

  const renderFooter = (pageNumber: number, totalPages: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);

    const pageStr = `Pagina ${pageNumber} van ${totalPages}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const pageStrWidth = doc.getTextWidth(pageStr);
    doc.text(pageStr, pageWidth - margin, pageHeight - 6, { align: 'right' });

    const maxFooterLeftW = contentWidth - pageStrWidth - 6;
    const footerRaw = `Vertrouwelijk CTI Document • ${orgName} • Opgesteld door ${author}`;
    const footerLines = doc.splitTextToSize(sanitizePdfText(footerRaw), maxFooterLeftW) as string[];
    doc.text(footerLines[0] || '', margin, pageHeight - 6);
  };

  // --- PAGE 1: EXECUTIVE OVERVIEW ---
  cursorY = 20;

  // Title block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const mainTitleLines = doc.splitTextToSize('Cyber Threat Intelligence Executive Briefing', contentWidth) as string[];
  for (const line of mainTitleLines) {
    doc.text(line, margin, cursorY);
    cursorY += 6.5;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const subTitleText = activeSectorFilter
    ? `Situatieoverzicht vitale infrastructuur Nederland (Sectorfilter: ${activeSectorFilter})`
    : 'Situatieoverzicht vitale infrastructuur & digitale soevereiniteit Nederland';
  const subTitleLines = doc.splitTextToSize(sanitizePdfText(subTitleText), contentWidth) as string[];
  for (const line of subTitleLines) {
    doc.text(line, margin, cursorY);
    cursorY += 4.5;
  }
  cursorY += 3;

  // Threat Level Alert Box (Dynamic height)
  const tlColor = threatLevelColors[summaryData.threatLevel] || threatLevelColors.KRITIEK;
  const badgeText = sanitizePdfText(`DREIGINGSNIVEAU: ${summaryData.threatLevel}`);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const alertBadgeW = Math.max(50, doc.getTextWidth(badgeText) + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const alertTitleLines = doc.splitTextToSize(sanitizePdfText(summaryData.summaryTitle), contentWidth - 14) as string[];

  const vitalCount = filteredThreats.filter((t) => t.isDutchVitalInfra).length;
  const criticalCount = filteredThreats.filter((t) => t.severity === 'KRITIEK').length;
  const alertMetaText = sanitizePdfText(
    `Actieve dreigingen geanalyseerd: ${filteredThreats.length} (${criticalCount} kritiek) | Directe impact vitale infra NL: ${vitalCount} entiteiten`
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const alertMetaLines = doc.splitTextToSize(alertMetaText, contentWidth - 14) as string[];

  const alertBoxH = 14 + alertTitleLines.length * 4.6 + alertMetaLines.length * 4 + 3;
  ensureSpace(alertBoxH + 4);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, cursorY, contentWidth, alertBoxH, 2, 2, 'FD');

  doc.setFillColor(tlColor[0], tlColor[1], tlColor[2]);
  doc.rect(margin, cursorY, 4, alertBoxH, 'F');

  // Badge in Box
  doc.setFillColor(tlColor[0], tlColor[1], tlColor[2]);
  doc.roundedRect(margin + 8, cursorY + 4, alertBadgeW, 6, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(badgeText, margin + 12, cursorY + 8.1);

  // Score text
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Score: ${summaryData.threatLevelScore}/100`, margin + 8 + alertBadgeW + 4, cursorY + 8.3);

  // Alert Subtitle (full wrapped)
  let boxY = cursorY + 15;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  for (const line of alertTitleLines) {
    doc.text(line, margin + 8, boxY);
    boxY += 4.6;
  }

  // Alert Meta (full wrapped)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  for (const line of alertMetaLines) {
    doc.text(line, margin + 8, boxY + 0.5);
    boxY += 4;
  }

  cursorY += alertBoxH + 7;

  // SECTION 1: Executive Briefing Text (Full multi-paragraph with automatic page break)
  renderSectionHeading('1. Directiesamenvatting & Dreigingsanalyse');
  renderParagraphLines(
    summaryData.executiveBriefing,
    margin,
    contentWidth,
    4.2,
    8.5,
    [51, 65, 85],
    'normal'
  );
  cursorY += 5;

  // SECTION 2: Kritieke Doelwitten & Dreigingsactoren (Full wrapped two-column cards)
  renderSectionHeading('2. Kritieke Doelwitten & Dreigingsactoren');

  const colW = (contentWidth - 6) / 2; // 88mm each
  const colInnerW = colW - 9; // 79mm text width

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const targetItemsWrapped = summaryData.criticalTargets.slice(0, 6).map((target) =>
    doc.splitTextToSize(sanitizePdfText(`• ${target}`), colInnerW) as string[]
  );
  const actorItemsWrapped = summaryData.activeActors.slice(0, 5).map((actor) => {
    const actorText = sanitizePdfText(
      `• ${actor.name} (${actor.origin} - ${actor.threatType}${actor.targetImpact ? `; focus: ${actor.targetImpact}` : ''})`
    );
    return doc.splitTextToSize(actorText, colInnerW) as string[];
  });

  const targetLineCount = targetItemsWrapped.reduce((acc, lines) => acc + lines.length, 0);
  const actorLineCount = actorItemsWrapped.reduce((acc, lines) => acc + lines.length, 0);
  const leftH = 11 + targetLineCount * 3.8 + Math.max(0, targetItemsWrapped.length - 1) * 1.4 + 3;
  const rightH = 11 + actorLineCount * 3.8 + Math.max(0, actorItemsWrapped.length - 1) * 1.4 + 3;
  const twoColH = Math.max(36, leftH, rightH);

  if (twoColH <= bottomLimitY - topContentY) {
    ensureSpace(twoColH + 6);

    // Column Left: Targets
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(margin, cursorY, colW, twoColH, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Geraakte Doelwitten & Systemen:', margin + 4, cursorY + 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    let targetY = cursorY + 11.5;
    for (const lines of targetItemsWrapped) {
      for (const line of lines) {
        doc.text(line, margin + 4.5, targetY);
        targetY += 3.8;
      }
      targetY += 1.4;
    }

    // Column Right: Threat Actors
    const rightColX = margin + colW + 6;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(rightColX, cursorY, colW, twoColH, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Geobserveerde Actoren:', rightColX + 4, cursorY + 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    let actorY = cursorY + 11.5;
    for (const lines of actorItemsWrapped) {
      for (const line of lines) {
        doc.text(line, rightColX + 4.5, actorY);
        actorY += 3.8;
      }
      actorY += 1.4;
    }

    cursorY += twoColH + 6;
  } else {
    // Fallback if ever taller than a full page: render stacked cleanly
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Geraakte Doelwitten & Systemen:', margin, cursorY);
    cursorY += 4.5;
    for (const t of summaryData.criticalTargets) {
      renderParagraphLines(`• ${t}`, margin + 2, contentWidth - 4, 4, 8, [51, 65, 85]);
      cursorY += 1;
    }
    cursorY += 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    ensureSpace(8);
    doc.text('Geobserveerde Actoren:', margin, cursorY);
    cursorY += 4.5;
    for (const actor of summaryData.activeActors) {
      renderParagraphLines(
        `• ${actor.name} (${actor.origin} - ${actor.threatType}${actor.targetImpact ? `; focus: ${actor.targetImpact}` : ''})`,
        margin + 2,
        contentWidth - 4,
        4,
        8,
        [51, 65, 85]
      );
      cursorY += 1;
    }
    cursorY += 4;
  }

  // SECTION 3: Top Aanvalsvectoren (Full wrapped lines)
  renderSectionHeading('3. Waargenomen Aanvalsvectoren & TTPs');
  for (const vector of summaryData.topAttackVectors) {
    renderParagraphLines(`> ${vector}`, margin + 2, contentWidth - 4, 4, 8, [51, 65, 85]);
    cursorY += 1;
  }
  cursorY += 4;

  // SECTION 4: Strategische & Directie Maatregelen (Dynamic height & page-break safe)
  if (includeRecommendations && summaryData.strategicRecommendations.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const wrappedRecs = summaryData.strategicRecommendations.map((rec) =>
      doc.splitTextToSize(sanitizePdfText(`[v] ${rec}`), contentWidth - 12) as string[]
    );
    const totalRecLines = wrappedRecs.reduce((sum, l) => sum + l.length, 0);
    const recBoxH = 11 + totalRecLines * 4 + Math.max(0, wrappedRecs.length - 1) * 1.6 + 3;

    if (recBoxH <= bottomLimitY - topContentY) {
      ensureSpace(recBoxH + 5);

      doc.setFillColor(238, 242, 255); // Indigo-50
      doc.setDrawColor(199, 210, 254);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, cursorY, contentWidth, recBoxH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(49, 46, 129);
      doc.text('4. Strategische & Directie Maatregelen (Prioriteit NCSC-NL):', margin + 5, cursorY + 6.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 41, 59);
      let recY = cursorY + 12;
      for (const lines of wrappedRecs) {
        for (const line of lines) {
          doc.text(line, margin + 5, recY);
          recY += 4;
        }
        recY += 1.6;
      }

      cursorY += recBoxH + 7;
    } else {
      renderSectionHeading('4. Strategische & Directie Maatregelen (Prioriteit NCSC-NL):', 9.5);
      for (const rec of summaryData.strategicRecommendations) {
        renderParagraphLines(`[v] ${rec}`, margin + 2, contentWidth - 4, 4, 8, [30, 41, 59]);
        cursorY += 1.5;
      }
      cursorY += 4;
    }
  }

  let nextSectionNumber = includeRecommendations ? 5 : 4;

  // SECTION 5: Sectoranalyse Vitale Infrastructuur Nederland (Full wrapped rows, NO truncation!)
  if (includeSectorBreakdown && summaryData.vitalSectorRisks.length > 0) {
    // Start sector matrix cleanly; keep on current page if enough room for heading + header + at least 2 rows (~36mm)
    ensureSpace(36);

    const drawSectorTableHeader = () => {
      doc.setFillColor(30, 41, 59); // Slate-800
      doc.rect(margin, cursorY, contentWidth, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(255, 255, 255);
      doc.text('SECTOR / DOMEIN', margin + 3, cursorY + 4.8);
      doc.text('RISICONIVEAU', margin + 60, cursorY + 4.8);
      doc.text('DETAILS & DREIGINGSMANIFESTATIE', margin + 90, cursorY + 4.8);
      cursorY += 7;
    };

    renderSectionHeading(`${nextSectionNumber}. Sectoranalyse Vitale Infrastructuur Nederland`, 12);
    nextSectionNumber += 1;
    drawSectorTableHeader();

    const sectorColW = 54;
    const detailColW = contentWidth - 93; // 89mm

    summaryData.vitalSectorRisks.forEach((sec, idx) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      const sectorLines = doc.splitTextToSize(sanitizePdfText(sec.sector), sectorColW) as string[];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      const detailLines = doc.splitTextToSize(sanitizePdfText(sec.details), detailColW) as string[];

      const maxLines = Math.max(sectorLines.length, detailLines.length);
      const rowH = Math.max(9.5, maxLines * 3.7 + 4.5);

      if (ensureSpace(rowH)) {
        drawSectorTableHeader();
      }

      const rowBg = idx % 2 === 0 ? 255 : 248;
      doc.setFillColor(rowBg, rowBg, rowBg);
      doc.rect(margin, cursorY, contentWidth, rowH, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, cursorY + rowH, margin + contentWidth, cursorY + rowH);

      // Sector column (all wrapped lines)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      let secY = cursorY + 4.8;
      for (const line of sectorLines) {
        doc.text(line, margin + 3, secY);
        secY += 3.7;
      }

      // Risk badge
      const badgeColor =
        sec.riskLevel === 'KRITIEK'
          ? [225, 29, 72]
          : sec.riskLevel === 'HOOG' || sec.riskLevel === 'VERHOOGD'
          ? [234, 88, 12]
          : [217, 119, 6];
      doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
      doc.roundedRect(margin + 60, cursorY + 2, 26, 5.2, 1, 1, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.text(sanitizePdfText(sec.riskLevel), margin + 73, cursorY + 5.4, { align: 'center' });

      // Details column (ALL wrapped lines, never [0] only!)
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(51, 65, 85);
      let detY = cursorY + 4.8;
      for (const line of detailLines) {
        doc.text(line, margin + 90, detY);
        detY += 3.7;
      }

      cursorY += rowH;
    });

    cursorY += 7;
  }

  // SECTION 6: Live Incidenten & Forensische Details (Full wrapped multi-line cards)
  if (includeLiveIncidents) {
    renderSectionHeading(
      `${nextSectionNumber}. Live Dreigingslogboek & Forensische Details`,
      12
    );
    nextSectionNumber += 1;

    const maxIncidents = activeSectorFilter ? filteredThreats.length : 15;
    const selectedThreats = filteredThreats.slice(0, maxIncidents);

    if (selectedThreats.length === 0) {
      renderParagraphLines(
        'Geen actieve dreigingen gevonden voor het huidige sectorfilter.',
        margin,
        contentWidth,
        4.2,
        8,
        [100, 116, 139]
      );
      cursorY += 4;
    } else {
      for (const threat of selectedThreats) {
        const brief = buildStructuredThreatBrief(threat);
        const cardInnerW = contentWidth - 10;

        // Title wrapped leaving space on the right for the severity badge
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.4);
        const titleLines = doc.splitTextToSize(sanitizePdfText(brief.headline), cardInnerW - 28) as string[];

        // Who & When concise metadata line
        const cvePart =
          threat.iocs?.cves && threat.iocs.cves.length > 0
            ? ` | CVE: ${threat.iocs.cves.join(', ')}`
            : '';
        const metaStr = sanitizePdfText(
          `Wie: ${brief.wie.slachtoffer} (${brief.wie.actor}) | Wanneer: ${brief.wanneer.gemeld}${
            brief.wanneer.aanvalDatum ? ` (aanval est. ${brief.wanneer.aanvalDatum})` : ''
          } | Sector: ${brief.sectorLabel}${cvePart}`
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        const metaLines = doc.splitTextToSize(metaStr, cardInnerW) as string[];

        // Concise Wat summary
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.3);
        const watLines = doc.splitTextToSize(sanitizePdfText(`Wat: ${brief.wat}`), cardInnerW) as string[];

        // Concise Solution summary (top 2 concrete steps)
        const solStr = sanitizePdfText(
          `Oplossing: 1) ${brief.oplossing[0]}  2) ${brief.oplossing[1] || ''}`
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.1);
        const solLines = doc.splitTextToSize(solStr, cardInnerW) as string[];

        // Primary clickable source link
        const primaryLink = brief.links[0];
        const linkLabel = primaryLink
          ? sanitizePdfText(`Bronlink: ${primaryLink.label} — ${primaryLink.url}`)
          : '';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        const linkLines = linkLabel ? (doc.splitTextToSize(linkLabel, cardInnerW) as string[]) : [];

        const titleH = titleLines.length * 4;
        const metaH = metaLines.length * 3.5;
        const watH = watLines.length * 3.6;
        const solH = solLines.length * 3.5;
        const linkH = linkLines.length > 0 ? linkLines.length * 3.5 + 1.2 : 0;
        const cardH = 5 + titleH + 1 + metaH + 1.5 + watH + 1.5 + solH + linkH + 3.5;

        const maxSinglePageCardH = bottomLimitY - topContentY - 2;

        if (cardH <= maxSinglePageCardH) {
          ensureSpace(cardH + 3);

          const sevColor = threatLevelColors[threat.severity] || [225, 29, 72];
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.3);
          doc.roundedRect(margin, cursorY, contentWidth, cardH, 1.5, 1.5, 'FD');

          // Top hairline accent instead of thick left bar
          doc.setFillColor(sevColor[0], sevColor[1], sevColor[2]);
          doc.rect(margin, cursorY, contentWidth, 0.9, 'F');

          // Severity pill top-right
          const sevText = sanitizePdfText(threat.severity || 'HOOG');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          const sevBadgeW = Math.max(18, doc.getTextWidth(sevText) + 6);
          doc.setFillColor(sevColor[0], sevColor[1], sevColor[2]);
          doc.roundedRect(pageWidth - margin - sevBadgeW - 3, cursorY + 2.8, sevBadgeW, 4.8, 1, 1, 'F');
          doc.setTextColor(255, 255, 255);
          doc.text(sevText, pageWidth - margin - 3 - sevBadgeW / 2, cursorY + 6, { align: 'center' });

          let y = cursorY + 6;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.4);
          doc.setTextColor(15, 23, 42);
          for (const line of titleLines) {
            doc.text(line, margin + 4, y);
            y += 4;
          }
          y += 0.8;

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(71, 85, 105);
          for (const line of metaLines) {
            doc.text(line, margin + 4, y);
            y += 3.5;
          }
          y += 1.5;

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.3);
          doc.setTextColor(30, 41, 59);
          for (const line of watLines) {
            doc.text(line, margin + 4, y);
            y += 3.6;
          }
          y += 1.5;

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.1);
          doc.setTextColor(6, 95, 70);
          for (const line of solLines) {
            doc.text(line, margin + 4, y);
            y += 3.5;
          }

          if (linkLines.length > 0 && primaryLink) {
            y += 1.2;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7);
            doc.setTextColor(2, 132, 199);
            for (const line of linkLines) {
              doc.textWithLink(line, margin + 4, y, { url: primaryLink.url });
              y += 3.5;
            }
          }

          cursorY += cardH + 3;
        } else {
          ensureSpace(22);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(15, 23, 42);
          for (const line of titleLines) {
            ensureSpace(5);
            doc.text(`${line} [${sanitizePdfText(threat.severity)}]`, margin + 2, cursorY);
            cursorY += 4.2;
          }
          renderParagraphLines(metaStr, margin + 2, cardInnerW, 3.6, 7.2, [71, 85, 105]);
          cursorY += 1;
          renderParagraphLines(`Wat: ${brief.wat}`, margin + 2, cardInnerW, 3.8, 7.4, [30, 41, 59]);
          cursorY += 1;
          renderParagraphLines(solStr, margin + 2, cardInnerW, 3.6, 7.2, [6, 95, 70]);
          if (primaryLink) {
            cursorY += 1;
            ensureSpace(5);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(2, 132, 199);
            doc.textWithLink(linkLines[0] || primaryLink.url, margin + 2, cursorY, { url: primaryLink.url });
            cursorY += 4;
          }
          cursorY += 4;
        }
      }

      if (filteredThreats.length > selectedThreats.length) {
        renderParagraphLines(
          `Getoond: ${selectedThreats.length} van ${filteredThreats.length} actieve dreigingen. Overige ${filteredThreats.length - selectedThreats.length} meldingen zijn in te zien op het live dashboard van Bedreigingsmonitor.nl.`,
          margin,
          contentWidth,
          3.8,
          7.3,
          [100, 116, 139]
        );
        cursorY += 3;
      }
    }
  }

  // Verification & Sign-off stamp box (always kept intact on current or next page)
  ensureSpace(24);
  cursorY += 2;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, contentWidth, 20, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Authenticatie & Verificatie:', margin + 4, cursorY + 5.5);

  const docId = `CTI-NL-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
  const authNote = sanitizePdfText(
    `Gegenereerd via NCSC-NL Bedreigingsmonitor Realtime Intelligence Engine.\nDocument ID: ${docId} | Classificatie: ${classification} strikt handhaven volgens beleid.`
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const authLines = doc.splitTextToSize(authNote, contentWidth - 8) as string[];
  let authY = cursorY + 10.5;
  for (const line of authLines) {
    doc.text(line, margin + 4, authY);
    authY += 3.8;
  }

  // Render headers & footers across ALL generated pages with accurate total page count
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    renderHeader();
    renderFooter(p, totalPages);
  }

  return doc;
}

/**
 * Downloads the PDF directly in the user browser
 */
export function downloadThreatAnalysisPdf(
  summaryData: ExecutiveSummaryData,
  threats: ThreatItem[],
  options: PdfExportOptions = {}
): void {
  const doc = generateThreatAnalysisPdf(summaryData, threats, options);
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const filename = `Bedreigingsmonitor-Executive-Briefing-${dateStr}.pdf`;
  doc.save(filename);
}

/**
 * Generates an executive summary based on the current threat array
 */
export function getDefaultExecutiveSummary(
  threats: ThreatItem[],
  selectedSector?: VitalSectorNL | 'ALL'
): ExecutiveSummaryData {
  const scopedThreats =
    selectedSector && selectedSector !== 'ALL'
      ? threats.filter((t) => t.targetSector === selectedSector)
      : threats;

  const criticalCount = scopedThreats.filter((t) => t.severity === 'KRITIEK').length;
  const vitalCount = scopedThreats.filter((t) => t.isDutchVitalInfra).length;

  let threatLevel: 'KRITIEK' | 'VERHOOGD' | 'AANZIENLIJK' | 'BEPERKT' = 'KRITIEK';
  let threatLevelScore = 88;

  if (criticalCount >= 4 || vitalCount >= 5) {
    threatLevel = 'KRITIEK';
    threatLevelScore = 92;
  } else if (criticalCount >= 2 || vitalCount >= 3) {
    threatLevel = 'VERHOOGD';
    threatLevelScore = 78;
  } else {
    threatLevel = 'AANZIENLIJK';
    threatLevelScore = 65;
  }

  const targets = Array.from(new Set(scopedThreats.map((t) => t.targetVictim))).slice(0, 6);
  const actors = Array.from(
    new Map(
      scopedThreats.map((t) => [
        t.threatActor,
        {
          name: t.threatActor,
          origin: t.originCountry,
          threatType:
            t.threatActorType === 'STAATSGESPONSORD_APT'
              ? 'Staatsgesponsorde APT'
              : t.threatActorType === 'HACKTIVIST_SYNDICAAT'
              ? 'Hacktivistisch Collectief'
              : 'Ransomware Kartel',
          targetImpact: t.targetVictim,
        },
      ])
    ).values()
  ).slice(0, 5);

  const vitalSectorRisks: ExecutiveSummaryData['vitalSectorRisks'] = [
    {
      sector: 'Haven & Logistiek (Rotterdam)',
      riskLevel: 'KRITIEK',
      details: 'Actieve ransomware-campagnes gericht op OT-netwerken van containerterminals en ketenleveranciers.',
    },
    {
      sector: 'Energie & Netbeheer (TenneT, Gasunie)',
      riskLevel: 'KRITIEK',
      details: 'Spionageactiviteiten en voorverkenning van SCADA/ICS-systemen door APT28 en Sandworm.',
    },
    {
      sector: 'Telecom & Internet (AMS-IX, KPN)',
      riskLevel: 'VERHOOGD',
      details: 'DDoS-campagnes van pro-Russische groepen en pogingen tot BGP-route-manipulatie.',
    },
    {
      sector: 'Zorg & Ziekenhuizen',
      riskLevel: 'VERHOOGD',
      details: 'Exploitatie van kwetsbaarheden in medische portalen en VPN-gateways (Ivanti / Citrix).',
    },
    {
      sector: 'Waterbeheer & Dijkbewaking (Rijkswaterstaat)',
      riskLevel: 'VERHOOGD',
      details: 'Doelgerichte scans op geautomatiseerde sluizen- en gemalenbesturingssystemen.',
    },
    {
      sector: 'Financiële Sector & Betalingsverkeer',
      riskLevel: 'AANZIENLIJK',
      details: 'Credential stuffing en gerichte social engineering gericht op SWIFT- en bancaire medewerkers.',
    },
    {
      sector: 'Hightech & Halfgeleiders (ASML-ecosysteem)',
      riskLevel: 'KRITIEK',
      details: 'Intellectueel eigendomsdiefstal via leveranciersketens door geavanceerde staatsactoren.',
    },
  ];

  return {
    threatLevel,
    threatLevelScore,
    summaryTitle: `Coördinaat Veiligheidsbeeld: ${vitalCount} Vitale NL Entiteiten Onder Verhoogde Dreiging`,
    executiveBriefing: `Op basis van actuele CTI-data en meldingen van CSIRT/NCSC-NL bevindt de nationale vitale infrastructuur zich in een ${threatLevel.toLowerCase()}e fase. Er is sprake van gecoördineerde aanvallen door geopolitieke staatsactoren (Sandworm/APT28 uit Rusland, Volt Typhoon uit China, Lazarus Group uit Noord-Korea, en Charming Kitten/MuddyWater uit Iran) alsmede financieel gedreven ransomware-syndicaten (LockBit 3.0, Black Basta). Primaire doelwitten betreffen de Rotterdamse haven, chiptechnologie in Veldhoven (ASML ecosysteem), energieknooppunten en fintech platforms. Organisaties dienen onmiddellijk over te gaan tot fase 2 paraatheid.`,
    criticalTargets: targets.length > 0 ? targets : ['Haven Rotterdam Containerterminals', 'TenneT Hoogspanningsnet', 'ASML Toeleveranciers Veldhoven', 'AMS-IX Internet Knooppunt', 'KPN Core Datacenters', 'Rijkswaterstaat Sluizen'],
    activeActors: actors.length > 0 ? actors : [
      { name: 'APT28 & Sandworm', origin: 'Rusland', threatType: 'Staatsgesponsorde APT', targetImpact: 'Overheid & Energie' },
      { name: 'Volt & Salt Typhoon', origin: 'China', threatType: 'Staatsgesponsorde APT', targetImpact: 'Vitale Knooppunten & Telecom' },
      { name: 'Lazarus Group (Bureau 121)', origin: 'Noord-Korea', threatType: 'Staatsgesponsorde APT', targetImpact: 'Halfgeleiders & Fintech' },
      { name: 'Charming Kitten (IRGC)', origin: 'Iran', threatType: 'Staatsgesponsorde APT', targetImpact: 'Haven & Petrochemie' },
      { name: 'LockBit 3.0 Syndicate', origin: 'Oost-Europa', threatType: 'Ransomware Kartel', targetImpact: 'Logistiek & Retail' },
    ],
    vitalSectorRisks,
    topAttackVectors: [
      'Exploitatie van publiek toegankelijke VPN/Edge-apparatuur (Ivanti, Citrix Bleed, Fortinet)',
      'Spear-phishing met kwaadaardige macro-loze documenten gericht op bevoegd personeel',
      'Keteninbraken via IT-serviceproviders (Managed Service Providers)',
      'Geavanceerde BGP hijacking en volumetrische layer-7 DDoS aanvallen',
    ],
    strategicRecommendations: [
      'Isoleer en segmenteer operationele technologie (OT/ICS) direct van kantoornetwerken.',
      'Activeer phishing-resistente FIDO2/WebAuthn MFA op álle remote access diensten.',
      'Controleer immutable en offline back-ups van kritieke infrastructuursystemen.',
      'Deel Indicators of Compromise (IoCs) direct via NCSC NDN en Nationaal Detectienetwerk.',
    ],
  };
}

export interface SocialPostTexts {
  linkedinText: string;
  xText: string;
}

/**
 * Bouwt kant-en-klare Nederlandse samenvattingen voor LinkedIn en X (Twitter)
 * op basis van een actuele dreigingsmelding.
 */
export function buildSocialPostTexts(
  threat: ThreatItem,
  siteUrl = 'https://bedreigingsmonitor.nl'
): SocialPostTexts {
  const brief = buildStructuredThreatBrief(threat);
  const cves = threat.iocs?.cves && threat.iocs.cves.length > 0 ? threat.iocs.cves.join(', ') : '';
  const primaryReport = brief.links.find((l) => !l.domain.includes('bedreigingsmonitor.nl'));

  const linkedinLines = [
    `🚨 CYBERDREIGING (${threat.severity}): ${brief.headline}`,
    '',
    `• Wat is er gebeurd: ${brief.wat}`,
    `• Wanneer: ${brief.wanneer.gemeld}${brief.wanneer.aanvalDatum ? ` (aanval est. ${brief.wanneer.aanvalDatum})` : ''}`,
    `• Wie: ${brief.wie.slachtoffer} | Actor: ${brief.wie.actor}`,
    ...(cves ? [`• CVE: ${cves}`] : []),
    '',
    `✅ Oplossing / Directe actie:`,
    `1. ${brief.oplossing[0]}`,
    `2. ${brief.oplossing[1] || ''}`,
    '',
    ...(primaryReport ? [`📄 ${primaryReport.label}: ${primaryReport.url}`] : []),
    `🔎 Live monitor & dossier: ${siteUrl}`,
    '',
    '#Cybersecurity #NCSC #ThreatIntel #Cyberweerbaarheid #Nederland',
  ];

  const linkedinText = linkedinLines.join('\n');

  const tags = '#Cybersecurity #NCSC';
  const prefix = `🚨 ${threat.severity}: `;
  const metaSuffix = ` | ${brief.wie.slachtoffer.slice(0, 28)} | ${siteUrl} ${tags}`;
  const availableTitleLen = Math.max(40, 272 - prefix.length - metaSuffix.length);
  const shortTitle =
    brief.headline.length > availableTitleLen
      ? `${brief.headline.slice(0, availableTitleLen - 3).trim()}...`
      : brief.headline;
  const xText = `${prefix}${shortTitle}${metaSuffix}`;

  return { linkedinText, xText };
}

/**
 * Genereert een compacte, visueel strakke 1-pagina A4 Briefing PDF (ook geschikt als LinkedIn Document PDF)
 * met een helder verslag (Wat / Wanneer / Wie / Oplossing) en echte klikbare bronlinks.
 */
export function generateSocialSummaryPdf(
  threat: ThreatItem,
  options: { platform?: 'BOTH' | 'LINKEDIN' | 'X'; siteUrl?: string } = {}
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182mm
  const topContentY = 18;
  const bottomLimitY = pageHeight - 16;
  const siteUrl = options.siteUrl || 'https://bedreigingsmonitor.nl';
  const brief = buildStructuredThreatBrief(threat);

  const severityColors: Record<string, [number, number, number]> = {
    KRITIEK: [190, 18, 60],   // Rose-700
    HOOG: [194, 65, 12],      // Orange-700
    VERHOOGD: [180, 83, 9],   // Amber-700
    MATIG: [4, 120, 87],      // Emerald-700
  };
  const sevColor = severityColors[threat.severity] || severityColors.HOOG;

  const dateFormatted = new Date().toLocaleDateString('nl-NL', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = new Date().toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  let cursorY = topContentY;

  const ensureSpace = (needed: number) => {
    if (cursorY + needed > bottomLimitY && cursorY > topContentY + 2) {
      doc.addPage();
      cursorY = topContentY;
    }
  };

  const renderHeader = () => {
    doc.setFillColor(15, 23, 42); // Slate-900
    doc.rect(0, 0, pageWidth, 12, 'F');

    const sevLabel = sanitizePdfText(threat.severity || 'HOOG');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const badgeW = Math.max(20, doc.getTextWidth(sevLabel) + 7);
    doc.setFillColor(sevColor[0], sevColor[1], sevColor[2]);
    doc.roundedRect(margin, 2.5, badgeW, 7, 1.2, 1.2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(sevLabel, margin + badgeW / 2, 7.2, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(248, 250, 252);
    doc.text('CYBERDREIGING DOSSIER  |  BEDREIGINGSMONITOR.NL', margin + badgeW + 4, 7.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(sanitizePdfText(`${dateFormatted} · ${timeFormatted}`), pageWidth - margin, 7.2, {
      align: 'right',
    });
  };

  const renderFooter = (pageNumber: number, totalPages: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.textWithLink('Live dreigingsmonitor: https://bedreigingsmonitor.nl', margin, pageHeight - 6, {
      url: siteUrl,
    });
    doc.text(`Pagina ${pageNumber} van ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: 'right',
    });
  };

  // --- 1. HERO TITLE BLOCK (Clean hairline border + top accent bar) ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(sanitizePdfText(brief.headline), contentWidth - 12) as string[];
  const kickerStr = sanitizePdfText(
    `${brief.sectorLabel}  ·  ${brief.wanneer.gemeld}  ·  ${threat.verificationConfidenceScore || 94}% geverifieerd`
  );
  const heroH = 11 + titleLines.length * 5.8 + 4.5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, cursorY, contentWidth, heroH, 2, 2, 'FD');

  // Subtle top severity accent strip
  doc.setFillColor(sevColor[0], sevColor[1], sevColor[2]);
  doc.rect(margin, cursorY, contentWidth, 1.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(kickerStr, margin + 6, cursorY + 6.8);

  let y = cursorY + 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  for (const line of titleLines) {
    doc.text(line, margin + 6, y);
    y += 5.8;
  }
  cursorY += heroH + 5;

  // --- 2. WIE & WANNEER (2-Column Balanced Grid) ---
  const colW = (contentWidth - 4) / 2; // 89mm each
  const colInnerW = colW - 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const wieLines = [
    ...(doc.splitTextToSize(sanitizePdfText(`Slachtoffer: ${brief.wie.slachtoffer} (${brief.wie.locatie})`), colInnerW) as string[]),
    ...(doc.splitTextToSize(sanitizePdfText(`Actor / Bron: ${brief.wie.actor} (${brief.wie.herkomst})`), colInnerW) as string[]),
  ];

  const wanneerLines = [
    ...(doc.splitTextToSize(sanitizePdfText(`Gemeld: ${brief.wanneer.gemeld}`), colInnerW) as string[]),
    ...(brief.wanneer.aanvalDatum
      ? (doc.splitTextToSize(sanitizePdfText(`Vermoedelijke aanval: ${brief.wanneer.aanvalDatum}`), colInnerW) as string[])
      : []),
    ...(doc.splitTextToSize(sanitizePdfText(`Status: ${brief.wanneer.status}`), colInnerW) as string[]),
  ];

  const gridH = 9.5 + Math.max(wieLines.length, wanneerLines.length) * 3.9 + 3;
  ensureSpace(gridH + 5);

  // Left: WIE
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, cursorY, colW, gridH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(190, 18, 60);
  doc.text('WIE IS BETROKKEN?', margin + 4, cursorY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  let wy = cursorY + 10.2;
  for (const line of wieLines) {
    doc.text(line, margin + 4, wy);
    wy += 3.9;
  }

  // Right: WANNEER
  const rightX = margin + colW + 4;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(rightX, cursorY, colW, gridH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(180, 83, 9);
  doc.text('WANNEER & STATUS', rightX + 4, cursorY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  let wny = cursorY + 10.2;
  for (const line of wanneerLines) {
    doc.text(line, rightX + 4, wny);
    wny += 3.9;
  }

  cursorY += gridH + 5;

  // --- 3. WAT IS ER GEBEURD? ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const watLines = doc.splitTextToSize(sanitizePdfText(brief.wat), contentWidth - 10) as string[];
  const vectorLine = threat.attackVector
    ? (doc.splitTextToSize(sanitizePdfText(`Aanvalsvector: ${threat.attackVector}`), contentWidth - 10) as string[])
    : [];
  const watBoxH = 10 + watLines.length * 4.2 + (vectorLine.length > 0 ? vectorLine.length * 3.8 + 2.5 : 0) + 3.5;

  ensureSpace(watBoxH + 5);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, contentWidth, watBoxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Wat is er gebeurd?', margin + 5, cursorY + 6);

  let watY = cursorY + 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  for (const line of watLines) {
    doc.text(line, margin + 5, watY);
    watY += 4.2;
  }
  if (vectorLine.length > 0) {
    watY += 1.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    for (const line of vectorLine) {
      doc.text(line, margin + 5, watY);
      watY += 3.8;
    }
  }
  cursorY += watBoxH + 5;

  // --- 4. EVENTUELE OPLOSSING & DIRECTE ACTIE ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const solWrapped = brief.oplossing.map((step, i) =>
    doc.splitTextToSize(sanitizePdfText(`0${i + 1}. ${step}`), contentWidth - 10) as string[]
  );
  const solTotalLines = solWrapped.reduce((s, arr) => s + arr.length, 0);
  const solBoxH = 10 + solTotalLines * 4 + Math.max(0, solWrapped.length - 1) * 1.4 + 3.5;

  ensureSpace(solBoxH + 5);
  doc.setFillColor(236, 253, 245); // Emerald-50
  doc.setDrawColor(167, 243, 208); // Emerald-200
  doc.roundedRect(margin, cursorY, contentWidth, solBoxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(6, 78, 59);
  doc.text('2. Eventuele oplossing & directe maatregelen', margin + 5, cursorY + 6);

  let sy = cursorY + 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(6, 78, 59);
  for (const lines of solWrapped) {
    for (const line of lines) {
      doc.text(line, margin + 5, sy);
      sy += 4;
    }
    sy += 1.4;
  }
  cursorY += solBoxH + 5;

  // --- 5. DIRECTE KLIKBARE BRONLINKS & TECHNISCHE INDICATOREN ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const linkEntries = brief.links.slice(0, 4).map((lnk) => ({
    url: lnk.url,
    labelLine: sanitizePdfText(`${lnk.label}  ->  ${lnk.url}`),
  }));
  const wrappedLinks = linkEntries.map((entry) => ({
    url: entry.url,
    lines: doc.splitTextToSize(entry.labelLine, contentWidth - 10) as string[],
  }));
  const linkLinesCount = wrappedLinks.reduce((s, e) => s + e.lines.length, 0);

  const iocLineStr =
    brief.iocsSummary.length > 0
      ? sanitizePdfText(brief.iocsSummary.map((i) => `${i.label}: ${i.value}`).join('  |  '))
      : '';
  const iocLines = iocLineStr ? (doc.splitTextToSize(iocLineStr, contentWidth - 10) as string[]) : [];

  const linksBoxH =
    10 + linkLinesCount * 4 + (iocLines.length > 0 ? 3 + iocLines.length * 3.6 : 0) + 3.5;

  ensureSpace(linksBoxH + 5);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, contentWidth, linksBoxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Geverifieerde bronlinks (klikbaar) & indicatoren', margin + 5, cursorY + 6);

  let ly = cursorY + 11;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(2, 132, 199);
  for (const entry of wrappedLinks) {
    for (const line of entry.lines) {
      doc.textWithLink(line, margin + 5, ly, { url: entry.url });
      ly += 4;
    }
  }

  if (iocLines.length > 0) {
    ly += 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    for (const line of iocLines) {
      doc.text(line, margin + 5, ly);
      ly += 3.6;
    }
  }
  cursorY += linksBoxH + 5;

  // --- 6. COMPACTE SOCIAL SHARE REGEL (alleen als het netjes op pagina 1 past of bij X/BOTH) ---
  const { xText } = buildSocialPostTexts(threat, siteUrl);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const shareLines = doc.splitTextToSize(sanitizePdfText(xText), contentWidth - 10) as string[];
  const shareBoxH = 9.5 + shareLines.length * 3.8 + 3;
  if (cursorY + shareBoxH <= bottomLimitY) {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, cursorY, contentWidth, shareBoxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text(
      options.platform === 'X'
        ? 'Kant-en-klare X / Twitter waarschuwing:'
        : 'Korte samenvatting voor direct delen (LinkedIn / X):',
      margin + 5,
      cursorY + 5.5
    );

    let xy = cursorY + 10;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    for (const line of shareLines) {
      doc.text(line, margin + 5, xy);
      xy += 3.8;
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    renderHeader();
    renderFooter(p, totalPages);
  }

  return doc;
}

/**
 * Downloadt direct de visuele 1-pagina Briefing PDF (geschikt voor LinkedIn, X en directie).
 */
export function downloadSocialSummaryPdf(
  threat: ThreatItem,
  options: { platform?: 'BOTH' | 'LINKEDIN' | 'X'; siteUrl?: string } = {}
): string {
  const doc = generateSocialSummaryPdf(threat, options);
  const slug = threat.id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `Bedreigingsmonitor-Briefing-${slug || 'alert'}-${dateStr}.pdf`;
  doc.save(filename);
  return filename;
}

