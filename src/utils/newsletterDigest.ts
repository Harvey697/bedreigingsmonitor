import type { ThreatItem } from '../types/threat.ts';
import { buildStructuredThreatBrief } from './threatReportBuilder.ts';

export interface NewsletterDtnInfo {
  level: number;
  maxLevel: number;
  levelLabel: string;
  subtitle: string;
  headline: string;
  summary: string;
  publishedDate: string;
  publishedTime: string;
  newsUrl: string;
  documentUrl: string;
  dtnPageUrl: string;
}

export interface BuiltNewsletterDigest {
  subject: string;
  textBody: string;
  htmlBody: string;
  dateLabel: string;
  itemCount: number;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TONE_STYLES: Record<'rose' | 'amber' | 'sky' | 'emerald' | 'slate', { bg: string; border: string; text: string }> = {
  rose: { bg: '#fff1f2', border: '#fecdd3', text: '#9f1239' },
  amber: { bg: '#fffbeb', border: '#fde68a', text: '#92400e' },
  sky: { bg: '#f0f9ff', border: '#bae6fd', text: '#075985' },
  emerald: { bg: '#ecfdf5', border: '#a7f3d0', text: '#065f46' },
  slate: { bg: '#f1f5f9', border: '#cbd5e1', text: '#334155' },
};

export function buildDailyNewsletterDigest(params: {
  threats: ThreatItem[];
  dtnStatus?: NewsletterDtnInfo | null;
  recipientEmail?: string;
  frequency?: 'DAGELIJKS' | 'DIRECT_KRITIEK';
  isConfirmationIncluded?: boolean;
}): BuiltNewsletterDigest {
  const now = new Date();
  const dateLabel = now.toLocaleDateString('nl-NL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Amsterdam',
  });
  const shortDate = now.toLocaleDateString('nl-NL', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/Amsterdam',
  });

  const dtn = params.dtnStatus || {
    level: 4,
    maxLevel: 5,
    levelLabel: 'Substantieel',
    subtitle: 'Reële kans op aanslag door aanhoudende geweldsintenties',
    headline: 'Dreiging vanuit jihadisme blijft het grootst, online terroristische content voedt de geweldsdreiging',
    summary:
      'De NCTV handhaaft het dreigingsniveau op 4 van 5 (substantieel). Jihadisme blijft de belangrijkste dreiging, aangevuld door snelle online radicalisering van jongeren, nihilistische netwerken (de Com) en Terrorism as a Service.',
    publishedDate: '18 december 2026',
    publishedTime: '15:30 CET',
    newsUrl:
      'https://www.nctv.nl/actueel/nieuws/2026/12/18/dreiging-vanuit-jihadisme-blijft-het-grootst-online-terroristische-content-voedt-de-geweldsdreiging',
    documentUrl: 'https://www.nctv.nl/documenten/2026/12/18/dreigingsbeeld-terrorisme-nederland-december-2026',
    dtnPageUrl: 'https://www.nctv.nl/onderwerpen/d/dtn',
  };

  const selectedThreats = (params.threats || []).slice(0, 6);
  const briefs = selectedThreats.map((t) => ({
    threat: t,
    brief: buildStructuredThreatBrief(t),
  }));

  const subject = params.isConfirmationIncluded
    ? `Bevestiging & Dagelijkse Dreigingsbriefing (${shortDate}) — Bedreigingsmonitor.nl`
    : `Dagelijkse Dreigingsbriefing — ${dateLabel} (NCTV niveau ${dtn.level}/${dtn.maxLevel})`;

  const textLines: string[] = [
    'BEDREIGINGSMONITOR.NL — DAGELIJKSE DREIGINGSBRIEFING',
    `Datum: ${dateLabel}`,
    'Elke ochtend het belangrijkste veiligheids- en cybernieuws in Nederland en België, in begrijpelijk Nederlands.',
    ...(params.recipientEmail ? [`Ontvanger: ${params.recipientEmail}`] : []),
    '',
    ...(params.isConfirmationIncluded
      ? [
          'Uw aanmelding voor de nieuwsbrief is bevestigd. Hieronder vindt u direct de briefing van vandaag.',
          '',
        ]
      : []),
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    `LANDELIJK DREIGINGSBEELD (NCTV): NIVEAU ${dtn.level}/${dtn.maxLevel} — ${dtn.levelLabel.toUpperCase()}`,
    `${dtn.subtitle}`,
    '',
    `• Wat: ${dtn.headline}. ${dtn.summary}`,
    `• Wanneer: Laatst bijgewerkt op ${dtn.publishedDate} (${dtn.publishedTime}).`,
    '• Wie is betrokken: NCTV (Nationaal Coördinator Terrorismebestrijding en Veiligheid) en Nederlandse veiligheidsdiensten.',
    '• Waar moet u op letten: Wees alert op signalen van online radicalisering en meld verdachte situaties bij de politie (0900-8844, bij spoed 112) of Meld Misdaad Anoniem (0800-7000).',
    `• Bronnen: ${dtn.newsUrl} | Rapport: ${dtn.documentUrl}`,
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    `BELANGRIJKSTE MELDINGEN VAN VANDAAG (${briefs.length})`,
    '',
    ...briefs.flatMap(({ threat, brief }, idx) => {
      const primaryLink = brief.links.find((l) => !l.domain.includes('bedreigingsmonitor.nl')) || brief.links[0];
      const sourceHref = primaryLink?.url || threat.proofSampleUrl || 'https://bedreigingsmonitor.nl';
      const sourceText = primaryLink?.label || brief.sourceLabel;
      return [
        `${idx + 1}. [${brief.categoryLabel.toUpperCase()}] ${brief.headline}`,
        `   Wat is er gebeurd: ${brief.wat}`,
        `   Wanneer: ${brief.wanneer.gemeld} (${brief.wanneer.status})${brief.wanneer.context ? ` — ${brief.wanneer.context}` : ''}`,
        `   Wie is betrokken:`,
        `     - ${brief.wie.slachtofferLabel}: ${brief.wie.slachtoffer}`,
        `     - ${brief.wie.actorLabel}: ${brief.wie.actor}`,
        `     - Locatie / sector: ${brief.wie.locatie} · ${brief.sectorLabel}`,
        ...(brief.wie.ketenOfInstanties ? [`     - Instanties / keten: ${brief.wie.ketenOfInstanties}`] : []),
        `   Impact & context: ${brief.impact}`,
        `   ${brief.solutionHeading}:`,
        ...brief.oplossing.slice(0, 3).map((step) => `     • ${step}`),
        `   Bron (${sourceText}): ${sourceHref}`,
        '',
      ];
    }),
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    'Volledig live overzicht & analyse: https://bedreigingsmonitor.nl',
    'Uitschrijven of voorkeur aanpassen: mail naar info@bedreigingsmonitor.nl',
  ];

  const itemsHtml = briefs
    .map(({ threat, brief }, idx) => {
      const tone = TONE_STYLES[brief.categoryTone] || TONE_STYLES.slate;
      const primaryLink = brief.links.find((l) => !l.domain.includes('bedreigingsmonitor.nl')) || brief.links[0];
      const sourceHref = primaryLink?.url || threat.proofSampleUrl || 'https://bedreigingsmonitor.nl';
      const sourceBtnText = primaryLink?.label || brief.sourceLabel;
      const solutionHtml = brief.oplossing
        .slice(0, 3)
        .map((s) => `<li style="margin:0 0 5px;">${escapeHtml(s)}</li>`)
        .join('');

      return `
        <tr>
          <td style="padding:18px 20px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
            <div style="margin-bottom:8px;">
              <span style="display:inline-block;background:${tone.bg};border:1px solid ${tone.border};color:${tone.text};font-size:10px;font-family:Arial,Helvetica,sans-serif;font-weight:bold;letter-spacing:0.4px;text-transform:uppercase;padding:3px 8px;border-radius:999px;margin-right:6px;">
                #${idx + 1} · ${escapeHtml(brief.categoryLabel)}
              </span>
              <span style="font-size:11px;color:#64748b;">
                ${escapeHtml(brief.sectorLabel)} · Bron: ${escapeHtml(brief.sourceLabel)}
              </span>
            </div>

            <h3 style="margin:0 0 10px;font-size:16px;font-weight:bold;color:#0f172a;line-height:1.35;">
              ${escapeHtml(brief.headline)}
            </h3>

            <p style="margin:0 0 12px;font-size:13px;color:#1e293b;line-height:1.6;">
              <strong style="color:#0f172a;">Wat is er gebeurd:</strong><br/>
              ${escapeHtml(brief.wat)}
            </p>

            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:12px;">
              <tr>
                <td style="padding:10px 14px;font-size:12px;color:#334155;line-height:1.55;">
                  <div style="margin-bottom:6px;">
                    <strong style="color:#0f172a;">Wanneer:</strong> ${escapeHtml(brief.wanneer.gemeld)}
                    <span style="color:#64748b;">(${escapeHtml(brief.wanneer.status)})</span>
                    ${
                      brief.wanneer.context
                        ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(brief.wanneer.context)}</div>`
                        : ''
                    }
                  </div>
                  <div style="margin-bottom:3px;"><strong style="color:#0f172a;">Wie is betrokken:</strong></div>
                  <ul style="margin:0;padding-left:18px;">
                    <li style="margin:0 0 2px;"><strong>${escapeHtml(brief.wie.slachtofferLabel)}:</strong> ${escapeHtml(brief.wie.slachtoffer)}</li>
                    <li style="margin:0 0 2px;"><strong>${escapeHtml(brief.wie.actorLabel)}:</strong> ${escapeHtml(brief.wie.actor)}</li>
                    <li style="margin:0 0 2px;"><strong>Locatie:</strong> ${escapeHtml(brief.wie.locatie)}</li>
                    ${
                      brief.wie.ketenOfInstanties
                        ? `<li style="margin:0;"><strong>Instanties / keten:</strong> ${escapeHtml(brief.wie.ketenOfInstanties)}</li>`
                        : ''
                    }
                  </ul>
                </td>
              </tr>
            </table>

            <p style="margin:0 0 12px;font-size:12px;color:#334155;line-height:1.55;background:#f1f5f9;border-left:3px solid #475569;padding:8px 12px;border-radius:0 6px 6px 0;">
              <strong style="color:#0f172a;">Impact &amp; waarom belangrijk:</strong> ${escapeHtml(brief.impact)}
            </p>

            <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:10px 14px;margin-bottom:10px;">
              <div style="font-size:11px;font-weight:bold;color:#065f46;text-transform:uppercase;letter-spacing:0.3px;margin-bottom:5px;">
                ${escapeHtml(brief.solutionHeading)}
              </div>
              <ul style="margin:0;padding-left:18px;font-size:12px;color:#064e3b;line-height:1.55;">
                ${solutionHtml}
              </ul>
            </div>

            <a href="${escapeHtml(sourceHref)}" style="display:inline-block;font-size:12px;font-weight:bold;color:#047857;text-decoration:none;">
              Lees bron: ${escapeHtml(sourceBtnText)} &rarr;
            </a>
          </td>
        </tr>
        <tr><td style="height:14px;"></td></tr>
      `;
    })
    .join('');

  const htmlBody = `
<!DOCTYPE html>
<html lang="nl">
<body style="margin:0;padding:0;background:#eef2f6;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:650px;background:#ffffff;border:1px solid #cbd5e1;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background:#0f172a;padding:22px 26px;color:#ffffff;">
              <div style="font-size:11px;font-family:monospace;color:#34d399;font-weight:bold;letter-spacing:0.6px;">
                BEDREIGINGSMONITOR.NL · KORT &amp; KRACHTIG OVERZICHT
              </div>
              <h1 style="margin:8px 0 6px;font-size:22px;line-height:1.25;color:#ffffff;">
                Dagelijkse Dreigingsbriefing
              </h1>
              <div style="font-size:13px;color:#cbd5e1;line-height:1.5;">
                ${escapeHtml(dateLabel)} · Elke ochtend het belangrijkste veiligheids- en cybernieuws in Nederland en België, in begrijpelijk Nederlands.
              </div>
              <div style="margin-top:10px;font-size:11px;color:#94a3b8;">
                ${params.frequency === 'DIRECT_KRITIEK' ? 'Voorkeur: Direct bij kritieke meldingen' : 'Voorkeur: Dagelijks ochtendoverzicht (08:00 CET)'} · ${briefs.length} geselecteerde meldingen
              </div>
            </td>
          </tr>
          ${
            params.isConfirmationIncluded
              ? `<tr><td style="padding:16px 26px 0;"><div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px 15px;font-size:13px;color:#065f46;line-height:1.5;"><strong>Uw aanmelding is bevestigd</strong> voor ${escapeHtml(params.recipientEmail || '')}. Hieronder vindt u direct de briefing van vandaag.</div></td></tr>`
              : ''
          }
          <tr>
            <td style="padding:18px 26px 10px;">
              <div style="background:#fff1f2;border:1px solid #fecdd3;border-radius:12px;padding:16px 18px;">
                <div style="font-size:11px;font-family:monospace;color:#be123c;font-weight:bold;letter-spacing:0.4px;">
                  LANDELIJK DREIGINGSBEELD (NCTV) · NIVEAU ${dtn.level} VAN ${dtn.maxLevel} (${escapeHtml(dtn.levelLabel.toUpperCase())})
                </div>
                <div style="font-size:16px;font-weight:bold;color:#0f172a;margin:5px 0 8px;">
                  ${escapeHtml(dtn.subtitle)}
                </div>
                <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#334155;line-height:1.55;">
                  <li style="margin:0 0 4px;"><strong>Wat:</strong> ${escapeHtml(dtn.headline)}. ${escapeHtml(dtn.summary)}</li>
                  <li style="margin:0 0 4px;"><strong>Wanneer:</strong> Laatst bijgewerkt op ${escapeHtml(dtn.publishedDate)} (${escapeHtml(dtn.publishedTime)}).</li>
                  <li style="margin:0 0 4px;"><strong>Wie is betrokken:</strong> NCTV en betrokken Nederlandse veiligheidsdiensten.</li>
                  <li style="margin:0;"><strong>Waar moet u op letten:</strong> Wees alert op online radicalisering en meld verdachte situaties via Politie (0900-8844 / 112 bij spoed) of Meld Misdaad Anoniem (0800-7000).</li>
                </ul>
                <a href="${escapeHtml(dtn.newsUrl)}" style="display:inline-block;background:#be123c;color:#ffffff;text-decoration:none;font-size:12px;font-weight:bold;padding:7px 13px;border-radius:6px;margin-right:8px;margin-bottom:4px;">
                  NCTV nieuwsbericht
                </a>
                <a href="${escapeHtml(dtn.documentUrl)}" style="display:inline-block;background:#ffffff;color:#9f1239;border:1px solid #fda4af;text-decoration:none;font-size:12px;font-weight:bold;padding:6px 13px;border-radius:6px;margin-bottom:4px;">
                  DTN-rapport (PDF)
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 26px 16px;">
              <div style="font-size:12px;font-family:monospace;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:12px;">
                Belangrijkste meldingen van vandaag (${briefs.length})
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                ${itemsHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 26px;text-align:center;">
              <a href="https://bedreigingsmonitor.nl" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:bold;font-size:13px;padding:11px 22px;border-radius:8px;margin-bottom:10px;">
                Open volledig live dashboard op Bedreigingsmonitor.nl
              </a>
              <div style="font-size:11px;color:#64748b;line-height:1.55;">
                U ontvangt dit bericht omdat u bent aangemeld voor de Bedreigingsmonitor.nl nieuwsbrief.<br/>
                Uitschrijven of voorkeur aanpassen? Mail naar <a href="mailto:info@bedreigingsmonitor.nl" style="color:#047857;">info@bedreigingsmonitor.nl</a>.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  return {
    subject,
    textBody: textLines.join('\n'),
    htmlBody,
    dateLabel,
    itemCount: briefs.length,
  };
}
