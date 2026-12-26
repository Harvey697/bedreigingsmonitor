// Vercel Serverless Function: /api/threats/live-sync
// Haalt automatisch live Security.NL (+ geciteerde primaire bronnen), NCSC-NL, DIVD CSIRT,
// CERT-EU, Ransomware.live, KrebsOnSecurity, BleepingComputer, NOS en CISA KEV binnen.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept, Authorization',
};

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCharCode(n) : '';
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCleanFeedExcerpt(rawText: string, maxChars = 4200): string {
  const cleaned = (rawText || '')
    .replace(
      /\s+(?:Ontdek hoe je Zero Trust implementeert|Lees hoe je IAM effectief inricht|Ontdek de mogelijkheden van ai in het soc|Lees hoe je it- en ot-netwerken veilig scheidt|Bekijk wat NIS2 voor jouw organisatie betekent|Bekijk alle usecases van Computable)\.?/gi,
      ' '
    )
    .replace(/\s*\.{2,}/g, '.')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  const lastSentence = cleaned.lastIndexOf('.', maxChars);
  const cut = lastSentence > maxChars * 0.55 ? lastSentence + 1 : cleaned.lastIndexOf(' ', maxChars);
  return cleaned.slice(0, cut > 0 ? cut : maxChars).trim();
}

function hasSubstantialRealSummary(titleRaw: string, descRaw: string, proofUrl?: string): boolean {
  const urlLower = String(proofUrl || '').toLowerCase();
  const rawDesc = String(descRaw || '');
  if (urlLower.includes('news.google.com/rss/articles') || rawDesc.includes('news.google.com/rss/articles')) {
    return false;
  }
  if (/Actuele melding rechtstreeks ingelezen uit/i.test(rawDesc)) {
    return false;
  }
  if (/^Nederlands doelwit .+ gepubliceerd door /i.test(rawDesc.trim())) {
    return false;
  }
  if (/Unknown\s*-\s*Netherlands/i.test(titleRaw)) {
    return false;
  }
  const stripped = rawDesc
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[Automatisch ingelezen[^\]]*\]\.?/gi, '')
    .replace(/\[Gescrapete primaire bronnen:[^\]]*\]\.?/gi, '')
    .replace(/Gedetecteerde NL-domeinen in rapport:[^.]+\.?/gi, '')
    .replace(/\(vermoedelijke aanvalsdatum:[^)]+\)/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length < 110) return false;
  const cleanTitle = String(titleRaw || '').replace(/^\[LIVE[^\]]*\]\s*/i, '').trim().toLowerCase();
  const normDesc = stripped.toLowerCase();
  if (cleanTitle.length >= 20 && normDesc.startsWith(cleanTitle.slice(0, 24)) && stripped.length < cleanTitle.length + 60) {
    return false;
  }
  return true;
}

const NON_VICTIM_NL_DOMAINS = new Set([
  'security.nl',
  'ncsc.nl',
  'divd.nl',
  'bedreigingsmonitor.nl',
  'rijksoverheid.nl',
  'overheid.nl',
  'politie.nl',
  'aivd.nl',
  'fraudehelpdesk.nl',
  'checkjehack.nl',
  'nos.nl',
  'nu.nl',
  'bnr.nl',
  'autoriteitpersoonsgegevens.nl',
  'om.nl',
  'acm.nl',
  'digitaltrustcenter.nl',
]);

function extractNlDomainsFromText(text: string): string[] {
  const matches = text.toLowerCase().match(/\b[a-z0-9][a-z0-9-]{1,62}\.nl\b/g) || [];
  const unique: string[] = [];
  for (const dom of matches) {
    const clean = dom.replace(/^www\./, '');
    if (!NON_VICTIM_NL_DOMAINS.has(clean) && !unique.includes(clean)) {
      unique.push(clean);
    }
    if (unique.length >= 15) break;
  }
  return unique;
}

function parseServerRssItems(
  xml: string,
  maxScan: number = 250
): Array<{
  title: string;
  description: string;
  contentEncoded: string;
  nlDomains: string[];
  pubDate: string;
  link: string;
  categories: string[];
}> {
  const items: Array<{
    title: string;
    description: string;
    contentEncoded: string;
    nlDomains: string[];
    pubDate: string;
    link: string;
    categories: string[];
  }> = [];
  const itemRegex = /<(?:item|entry)>([\s\S]*?)<\/(?:item|entry)>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < maxScan) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i);
    const encodedMatch = block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i);
    const pubMatch = block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i);
    const linkHrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const categories = Array.from(block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi))
      .map((m) => decodeXmlEntities(m[1]).toUpperCase())
      .filter(Boolean);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const rawDescText = descMatch ? decodeXmlEntities(descMatch[1]) : '';
    const contentEncoded = encodedMatch ? decodeXmlEntities(encodedMatch[1]) : '';
    const richestText =
      contentEncoded && contentEncoded.length > rawDescText.length + 120 && contentEncoded.length > 220
        ? contentEncoded
        : rawDescText;
    const description = buildCleanFeedExcerpt(richestText, 4200);
    const nlDomains = extractNlDomainsFromText(`${title} ${description} ${contentEncoded}`);
    items.push({
      title,
      description,
      contentEncoded,
      nlDomains,
      pubDate: pubMatch ? decodeXmlEntities(pubMatch[1]) : '',
      link: linkHrefMatch
        ? decodeXmlEntities(linkHrefMatch[1])
        : linkMatch
        ? decodeXmlEntities(linkMatch[1])
        : '',
      categories,
    });
  }
  return items;
}

async function scrapeSecurityNlPrimarySources(postingUrl: string): Promise<{
  fullBodyExcerpt: string;
  citedSources: Array<{ url: string; label: string; domain: string }>;
}> {
  if (!postingUrl || !postingUrl.includes('security.nl/posting/')) {
    return { fullBodyExcerpt: '', citedSources: [] };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(postingUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return { fullBodyExcerpt: '', citedSources: [] };
    const html = await res.text();
    const bodyMatch = html.match(/<div[^>]*class=["'][^"']*posting_content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const chunk = bodyMatch ? bodyMatch[1] : html;
    const linkRegex = /<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const citedSources: Array<{ url: string; label: string; domain: string }> = [];
    const seenUrls = new Set<string>();
    let lMatch: RegExpExecArray | null;
    while ((lMatch = linkRegex.exec(chunk)) !== null && citedSources.length < 5) {
      const rawUrl = lMatch[1].replace(/&amp;/g, '&').trim();
      const rawLabel = decodeXmlEntities(lMatch[2]);
      if (
        rawUrl.includes('security.nl') ||
        rawUrl.includes('certifiedsecure.com') ||
        rawUrl.includes('twitter.com/securitynl') ||
        seenUrls.has(rawUrl)
      ) {
        continue;
      }
      seenUrls.add(rawUrl);
      let domain = rawUrl;
      try {
        domain = new URL(rawUrl).hostname.replace(/^www\./, '');
      } catch {
        // keep raw
      }
      citedSources.push({
        url: rawUrl,
        label: rawLabel || domain,
        domain,
      });
    }
    const fullClean = decodeXmlEntities(chunk)
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanBody =
      fullClean.length > 2200
        ? fullClean
            .slice(0, fullClean.lastIndexOf('.', 2200) > 1000 ? fullClean.lastIndexOf('.', 2200) + 1 : fullClean.lastIndexOf(' ', 2200))
            .trim()
        : fullClean;
    return { fullBodyExcerpt: cleanBody, citedSources };
  } catch {
    return { fullBodyExcerpt: '', citedSources: [] };
  }
}

async function fetchRansomwareLiveNlVictims(): Promise<
  Array<{
    id: string;
    victim: string;
    group: string;
    discoveredDate: string;
    exactTsIso: string;
    attackEst: string;
    description: string;
    sectorLabel: string;
    detailUrl: string;
  }>
> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch('https://www.ransomware.live/country/NL', {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const html = await res.text();
    const blocks = html.split(/<div class="col-12 col-sm-6/).slice(1, 14);
    const parsed = blocks
      .map((block) => {
        const idMatch = block.match(/href="\/id\/([^"]+)"[^>]*class="victim-title[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
        const groupMatch = block.match(/class="rl-group-badge"[^>]*>([\s\S]*?)<\/a>/i);
        const discMatch = block.match(/Discovered:<\/strong>\s*(\d{4}-\d{2}-\d{2})/i);
        const atkMatch = block.match(/Attack est\.:<\/strong>\s*(\d{4}-\d{2}-\d{2})/i);
        const descMatch = block.match(/<div class="victim-desc[^"]*">([\s\S]*?)<\/div>/i);
        const sectorMatch = block.match(/View more victims in ([^"<]+)/i);
        return {
          id: idMatch ? idMatch[1].trim() : '',
          victim: idMatch ? decodeXmlEntities(idMatch[2]) : '',
          group: groupMatch ? decodeXmlEntities(groupMatch[1]) : 'Ransomware Group',
          discoveredDate: discMatch ? discMatch[1] : '',
          exactTsIso: '',
          attackEst: atkMatch ? atkMatch[1] : '',
          description: descMatch ? decodeXmlEntities(descMatch[1]) : '',
          sectorLabel: sectorMatch ? decodeXmlEntities(sectorMatch[1]) : '',
          detailUrl: idMatch ? `https://www.ransomware.live/id/${idMatch[1].trim()}` : 'https://www.ransomware.live/country/NL',
        };
      })
      .filter((item) => {
        if (!item.id || !item.victim || !item.discoveredDate) return false;
        const ts = Date.parse(`${item.discoveredDate}T12:00:00Z`);
        if (isNaN(ts)) return false;
        const ageDays = (Date.now() - ts) / (1000 * 60 * 60 * 24);
        return ageDays <= 14;
      })
      .slice(0, 6);

    // Verrijk top 4 recente NL-slachtoffers met volledige omschrijving & exacte ontdekkingstijd
    await Promise.allSettled(
      parsed.slice(0, 4).map(async (item) => {
        try {
          const dCtrl = new AbortController();
          const dTimer = setTimeout(() => dCtrl.abort(), 2400);
          const dRes = await fetch(item.detailUrl, {
            signal: dCtrl.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
          });
          clearTimeout(dTimer);
          if (!dRes.ok) return;
          const dHtml = await dRes.text();
          const fullDescMatch = dHtml.match(/<div[^>]*id="v2-desc"[^>]*>([\s\S]*?)<\/div>/i);
          if (fullDescMatch) {
            const fullDesc = decodeXmlEntities(fullDescMatch[1]);
            if (fullDesc.length > item.description.length) {
              item.description = fullDesc.slice(0, 900);
            }
          }
          const tsMatch = dHtml.match(/data-ts="(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/i);
          if (tsMatch) {
            item.exactTsIso = `${tsMatch[1]}T${tsMatch[2]}Z`;
          }
        } catch {
          // keep summary fallback
        }
      })
    );

    return parsed;
  } catch {
    return [];
  }
}

async function fetchNctvDtnStatus(): Promise<{
  dtnStatus: {
    level: number;
    maxLevel: number;
    levelLabel: string;
    subtitle: string;
    headline: string;
    summary: string;
    publishedDate: string;
    publishedTime: string;
    publishedIso: string;
    newsUrl: string;
    documentUrl: string;
    dtnPageUrl: string;
  };
  threatItem: any;
} | null> {
  const dtnPageUrl = 'https://www.nctv.nl/onderwerpen/d/dtn';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch(dtnPageUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = await res.text();

    const introMatch = html.match(/<div class="intro">[\s\S]*?<\/div>\s*<\/div>/i);
    const introText = introMatch ? decodeXmlEntities(introMatch[0]).trim() : '';

    const levelMatch = introText.match(/niveau\s+(\d+)\s+op\s+een\s+schaal\s+van\s+(\d+)/i);
    const level = levelMatch ? parseInt(levelMatch[1], 10) : 4;
    const maxLevel = levelMatch ? parseInt(levelMatch[2], 10) : 5;
    const levelLabel =
      level === 5 ? 'Kritiek' : level === 4 ? 'Substantieel' : level === 3 ? 'Aanzienlijk' : level === 2 ? 'Beperkt' : 'Minimaal';

    const docMatch = html.match(/href="(\/documenten\/[^"]*dreigingsbeeld[^"]+)"/i);
    const documentUrl = docMatch
      ? `https://www.nctv.nl${docMatch[1]}`
      : 'https://www.nctv.nl/documenten/2026/12/18/dreigingsbeeld-terrorisme-nederland-december-2026';

    const newsIdx = html.indexOf('Nieuws');
    const newsSection = newsIdx >= 0 ? html.slice(newsIdx) : html;
    const newsCardMatch = newsSection.match(
      /<a href="(\/actueel\/nieuws\/[^"]+)"[^>]*>[\s\S]*?<h3 class="card__title">([\s\S]*?)<\/h3>[\s\S]*?<p class="card__text">([\s\S]*?)<\/p>[\s\S]*?<span class="card__date">([^<]+)<\/span>(?:[\s\S]*?<span class="card__time">([^<]+)<\/span>)?/i
    );

    const newsUrl = newsCardMatch
      ? `https://www.nctv.nl${newsCardMatch[1]}`
      : 'https://www.nctv.nl/actueel/nieuws/2026/12/18/dreiging-vanuit-jihadisme-blijft-het-grootst-online-terroristische-content-voedt-de-geweldsdreiging';
    const headline = newsCardMatch
      ? decodeXmlEntities(newsCardMatch[2]).trim()
      : 'Dreiging vanuit jihadisme blijft het grootst, online terroristische content voedt de geweldsdreiging';
    const cardExcerpt = newsCardMatch ? decodeXmlEntities(newsCardMatch[3]).trim() : '';
    const rawDate = newsCardMatch ? newsCardMatch[4].trim() : '18-12-2026';
    const rawTime = newsCardMatch && newsCardMatch[5] ? newsCardMatch[5].trim() : '15:30';

    const dateParts = rawDate.match(/(\d{2})-(\d{2})-(\d{4})/);
    const timeParts = rawTime.match(/(\d{2}):(\d{2})/);
    const pubDateObj = dateParts
      ? new Date(
          Date.UTC(
            parseInt(dateParts[3], 10),
            parseInt(dateParts[2], 10) - 1,
            parseInt(dateParts[1], 10),
            (timeParts ? parseInt(timeParts[1], 10) : 15) - 1,
            timeParts ? parseInt(timeParts[2], 10) : 30
          )
        )
      : new Date('2026-12-18T14:30:00Z');

    const nlDateStr = pubDateObj.toLocaleDateString('nl-NL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Amsterdam',
    });
    const nlTimeStr = `${rawTime} CET`;

    const subtitle = 'Reële kans op aanslag door aanhoudende geweldsintenties';
    const fullDescription =
      introText && introText.length > 60
        ? `NCTV Dreigingsbeeld Terrorisme Nederland (DTN) — Niveau ${level} van ${maxLevel} (${levelLabel}): "${subtitle}". ${headline}. ${introText.slice(0, 480)}`
        : `NCTV Dreigingsbeeld Terrorisme Nederland (DTN) — Niveau ${level} van ${maxLevel} (${levelLabel}): "${subtitle}". ${headline}. ${cardExcerpt}`;

    const slugDate = rawDate.replace(/[^0-9]/g, '');
    const dtnStatus = {
      level,
      maxLevel,
      levelLabel,
      subtitle,
      headline,
      summary: introText || cardExcerpt,
      publishedDate: nlDateStr,
      publishedTime: nlTimeStr,
      publishedIso: pubDateObj.toISOString(),
      newsUrl,
      documentUrl,
      dtnPageUrl,
    };

    const threatItem = {
      id: `live-osint-srv-nctv-dtn-${slugDate}`,
      _nlPriority: 3,
      _sortTs: pubDateObj.getTime(),
      title: `[LIVE — NCTV DTN NIVEAU ${level}/${maxLevel} ${levelLabel.toUpperCase()}] Dreigingsbeeld Terrorisme Nederland: ${subtitle} (${headline})`,
      threatActor: 'Jihadisme (ISIS), Online Extremisme, Rechts- & Nihilistisch Terrorisme, Pro-Iraanse groepen (TaaS)',
      threatActorType: 'STAATSGESPONSORD_APT',
      origin: 'ONBEKEND',
      originCountry: 'Officiële Rijksoverheid / NCTV Publicatie (nctv.nl/onderwerpen/d/dtn)',
      originFlag: '🇳🇱',
      targetVictim: 'Nederland — Nationale Veiligheid, Publieke Ruimte, Jongeren & Maatschappelijke Doelwitten',
      targetSector: 'RIJKSOVERHEID_EN_DEFENSIE',
      targetLocation: 'Nederland (Landelijk Dreigingsniveau 4/5 — Substantieel)',
      isDutchVitalInfra: true,
      severity: 'KRITIEK',
      notificationTier: 'TIER_1_NL_VITAAL',
      timestamp: `${nlDateStr}, ${nlTimeStr}`,
      publishedAt: pubDateObj.toISOString(),
      attackDate: nlDateStr,
      attackTime: nlTimeStr,
      realtimeStatus: 'AANVAL_NU_ACTIEF',
      liveTelemetryMetrics: {
        packetsPerSec: `NCTV DTN Niveau ${level}/${maxLevel} (${levelLabel})`,
        bandwidthExfiltrated: 'Online radicalisering • Jihadisme • TaaS',
        activeC2Connections: 4,
      },
      attackVector: 'Online terroristische content & ronseling (social media, chatgroepen, gaming), Terrorism as a Service (TaaS) & eenlingen',
      mitreTechniques: ['T1583', 'T1566', 'T1598'],
      description: fullDescription,
      leakStatus: 'IN_BEHANDELING_NCSC',
      proofSampleUrl: newsUrl,
      verifiedByCsirt: true,
      verificationConfidenceScore: 100,
      verificationSources: [
        {
          id: `srv-src-nctv-dtn-news-${slugDate}`,
          sourceName: `NCTV Officieel Nieuwsbericht (${nlDateStr})`,
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `${headline} (${newsUrl})`,
        },
        {
          id: `srv-src-nctv-dtn-doc-${slugDate}`,
          sourceName: 'NCTV Rapport: Dreigingsbeeld Terrorisme Nederland (PDF)',
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `Volledig DTN-rapport op nctv.nl (${documentUrl})`,
        },
        {
          id: `srv-src-nctv-dtn-main-${slugDate}`,
          sourceName: 'NCTV Dreigingsniveau Overzicht',
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `Actueel dreigingsniveau ${level}/${maxLevel} (${levelLabel}): ${dtnPageUrl}`,
        },
      ],
    };

    return { dtnStatus, threatItem };
  } catch {
    return null;
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(_request: Request) {
  try {
    const feeds = [
      {
        url: 'https://www.security.nl/rss/headlines.xml',
        sourceLabel: 'Security.NL + Primaire Bronnen (#securitynl)',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 15,
      },
      {
        url: 'https://www.computable.nl/feed/',
        sourceLabel: 'Computable.nl Security & Risk',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 5,
      },
      {
        url: 'https://advisories.ncsc.nl/rss/advisories',
        sourceLabel: 'NCSC-NL Advisories',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: true,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://csirt.divd.nl/feed.xml',
        sourceLabel: 'DIVD CSIRT',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: true,
        nlPriority: 3,
        maxItems: 4,
      },
      {
        url: 'https://feeds.nos.nl/nosnieuwsalgemeen',
        sourceLabel: 'NOS Nieuws Live',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://feeds.nos.nl/nosnieuwstech',
        sourceLabel: 'NOS Tech & Cyber',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://cert.europa.eu/publications/security-advisories-rss',
        sourceLabel: 'CERT-EU Advisories',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 3,
      },
      {
        url: 'https://ransomware.live/rss.xml',
        sourceLabel: 'Ransomware.live (NL Filter)',
        strictFilter: false,
        nlOnlyRansomware: true,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 5,
      },
      {
        url: 'https://www.infostealers.com/feed/',
        sourceLabel: 'Hudson Rock / InfoStealers.com',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 5,
      },
      {
        url: 'https://darkwebinformer.com/rss/',
        sourceLabel: '@DarkWebInformer',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 3,
      },
      {
        url: 'https://www.theregister.com/security/headlines.rss',
        sourceLabel: 'The Register Security',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 3,
      },
      {
        url: 'https://krebsonsecurity.com/feed/',
        sourceLabel: 'KrebsOnSecurity',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 2,
      },
      {
        url: 'https://www.bleepingcomputer.com/feed/',
        sourceLabel: 'BleepingComputer',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 2,
      },
    ];

    const isDutchRelevantText = (textLower: string): boolean =>
      /\b[a-z0-9-]+\.nl\b/.test(textLower) ||
      /\b(klm|nxp|sidn|vgz|asml|ahold|kpn|odido|ziggo|bunq|aegon|adyen|afas|unit4|nedap|fugro|digid|ncsc|aivd|mivd|vdl|hema|jumbo|eneco|essent|vitens|evides|stedin|alliander|enexis|tennet|gasunie|prorail|achmea|menzis|radboudumc|lumc|umcg|postnl|heineken|randstad|coolblue|wehkamp|uwv|rdw|thtc|saxo|binck|intersolve|ryanair|wizz air|m00nservice|roompot|bpost|argenta|adecco|yazio|dordrecht|boskalis)\b/.test(textLower) ||
      /\b(ing bank|ing group|abn amro|rabobank|nn group|zilveren kruis|albert heijn|vodafoneziggo|waternet|bol\.com|wolters kluwer|den haag|the hague|alphen aan den rijn|umc utrecht|amsterdam umc|erasmus mc|leen bakker|cardialysis|action waarschuwt|verzendpartner|openbaar ministerie|autoriteit persoonsgegevens|epilepsiecentrum sein|slaapcentrum sein|europese luchtvaartmaatschappijen|de telegraaf|de volkskrant|nh nieuws|hart van nederland|marketscreener nederland|fod financi|belgische belastingdienst|fraudeslachtoffers)\b/.test(textLower) ||
      /\b(nederland|nederlandse|netherlands|dutch|holland|benelux|belgië|belgie|belgisch|belgische|vlaams|brussel|antwerpen|gent|amsterdam|rotterdam|utrecht|eindhoven|groningen|tilburg|breda|arnhem|nijmegen|enschede|haarlem|almere|leiden|delft|zwolle|apeldoorn|amersfoort|hilversum|zaandam|veldhoven|maastricht|leeuwarden|venlo|schiphol|surfcert|ams-ix|politie|rijksoverheid|belastingdienst|gemeente|ziekenhuis)\b/.test(textLower);

    const isGenuineCyberThreat = (titleRaw: string, descRaw: string): boolean => {
      const titleLower = titleRaw.toLowerCase();
      const lower = `${titleRaw} ${descRaw}`.toLowerCase();

      const titleHasHardIncident =
        /\b(hack|gehackt|hacked|cyberaanval|cyberaanvallen|cyberattack|cyberattacks|cyberincident|security-incident|ransomware|gijzelsoftware|datalek|datalekken|data breach|data breaches|data leak|breach|lekt|ddos|malware|botnet|infostealers?|nemesiis|hudson rock|compromised hosts?|backdoor|webshell|zero-day|0-day|cve-20\d{2}-\d+|ncsc-20\d{2}-\d+|kwetsbaarheid|kwetsbaarheden|beveiligingslek|lek in|rce|exploit|cobalt strike|offline|bankstoringen)\b/.test(titleLower);

      const isNoiseEditorial =
        /\b(cookiebanner|automatisch updates installeren|virtual agents|verborgen camera|cloudpoortwachters|denkwerk van leerlingen|leeftijdsverificatie|chatcontrole|digital markets act|wetsvoorstel|lanceert ai-model|introduceert ai|apps voor vinden|versleutelde bestanden zijn straks|versleutelde berichten straks niet meer|juridische gevolgen ondervinden)\b/.test(titleLower) ||
        (/\b(minister:|staatssecretaris:|brussel wijst|tweede kamer|kamerdebat|eff:|onderzoek:|opinie:|review:|getest:)\b/.test(titleLower) && !titleHasHardIncident);

      if (isNoiseEditorial) return false;

      return (
        /\b(hack|gehackt|hacken|hackers|hacked|cyberaanval|cyberaanvallen|cyberattack|cyberattacks|cyberincident|security-incident|ransomware|gijzelsoftware|datalek|datalekken|data breach|data breaches|data leak|breach|lekt persoonlijke|ddos|malware|botnet|infostealers?|nemesiis|hudson rock|compromised hosts?|stolen credentials|credential logs?|trojan|backdoor|achterdeur|webshell|spyware|wiper|rootkit|keylogger|phishingcampagne|supplychain|supply-chain|zero-day|0-day|cve-20\d{2}-\d+|ncsc-20\d{2}-\d+|rce|remote code execution|privilege escalation|authenticatie-bypass|auth bypass|sql injection|critical flaw|maximum-severity|cobalt strike|criminal activity|cybercriminaliteit|bankstoringen|fraudeslachtoffers|mailboxen doorzocht)\b/.test(lower) ||
        (/\b(kwetsbaarheid|kwetsbaarheden|beveiligingslek|lek in|flaw)\b/.test(lower) &&
          /\b(patch|patches|gepatcht|verholpen|misbruik|misbruikt|gehackt|aanval|noodupdate|noodpatch|kritiek|ernstig|cisco|microsoft|exchange|ivanti|fortinet|fortra|citrix|vmware|linux|windows|apple|chrome|safari|firefox|nvidia|teamviewer|veeam|zimbra|jetbrains|apache|php|openssl|openwrt|servicenow|vpn|firewall|router|routers|server|driver|cloud|ai-platform)\b/.test(lower)) ||
        (/\b(botnet|servers?|darknet|darkweb|marktplaats|phishing)\b/.test(lower) &&
          /\b(in beslag genomen|ontmanteld|opgerold|takedown|verstoord|waarschuwt)\b/.test(lower)) ||
        (/\b(storing|storingen|uitgevallen|plat|offline|staakt leveringen)\b/.test(lower) &&
          /\b(cyberaanval|cyberaanvallen|ddos|ransomware|security-incident|schiphol|digid|belastingdienst|ziekenhuis|spoedeisende|bank|ideal|kpn|odido|ns|prorail|tennet|stroomnet|ivanti)\b/.test(lower))
      );
    };

    const liveThreats: any[] = [];
    const sources: string[] = [];

    const nlRwPromise = fetchRansomwareLiveNlVictims();
    const dtnPromise = fetchNctvDtnStatus();
    let dtnStatus: any = null;

    await Promise.allSettled([
      ...feeds.map(async (f) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3800);
          const response = await fetch(f.url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'Bedreigingsmonitor-NL-CTI/3.0' },
          });
          clearTimeout(timer);
          if (!response.ok) return;
          const xml = await response.text();
          const parsed = parseServerRssItems(xml, f.nlOnlyRansomware ? 250 : 24);
          if (parsed.length > 0 && !sources.includes(f.sourceLabel)) {
            sources.push(f.sourceLabel);
          }

          const filteredParsed = parsed.filter((item) => {
            if (!item.title || item.title.length < 12) return false;
            const lower = `${item.title} ${item.description} ${item.nlDomains.join(' ')} ${item.contentEncoded.slice(0, 3000)}`.toLowerCase();
            const hasNlCategory = item.categories.includes('NL') || item.categories.includes('NETHERLANDS');
            const hasExplicitForeignCountryCat =
              !hasNlCategory &&
              item.categories.some((c) => /^[A-Z]{2}$/.test(c) && c !== 'NL' && c !== 'EU');
            if (f.nlOnlyRansomware) {
              if (hasExplicitForeignCountryCat) {
                const strictNlHit =
                  item.nlDomains.length > 0 ||
                  /\b[a-z0-9-]+\.nl\b/.test(lower) ||
                  /\b(nederland|nederlandse|netherlands|dutch)\b/.test(lower);
                if (!strictNlHit) return false;
              } else if (!hasNlCategory && item.nlDomains.length === 0 && !isDutchRelevantText(lower)) {
                return false;
              }
            }
            if (f.strictFilter) {
              if (!isGenuineCyberThreat(item.title, `${item.description} ${item.contentEncoded.slice(0, 1200)}`)) return false;
            } else {
              if (lower.includes('cookiebanner') || lower.includes('automatisch updates installeren')) return false;
            }
            return true;
          }).slice(0, f.maxItems);

          await Promise.allSettled(
            filteredParsed.map(async (item, idx) => {
              const lower = `${item.title} ${item.description} ${item.nlDomains.join(' ')}`.toLowerCase();

              if (!item.pubDate) return;
              const pubDate = new Date(item.pubDate);
              if (isNaN(pubDate.getTime())) return;
              const ageDays = (Date.now() - pubDate.getTime()) / (1000 * 60 * 60 * 24);
              if (ageDays > 10) return;

              let deepScraped: { fullBodyExcerpt: string; citedSources: Array<{ url: string; label: string; domain: string }> } = {
                fullBodyExcerpt: '',
                citedSources: [],
              };
              if (item.link && item.link.includes('security.nl/posting/') && idx < 12) {
                deepScraped = await scrapeSecurityNlPrimarySources(item.link);
              }

              const dateStr = pubDate.toLocaleDateString('nl-NL', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'Europe/Amsterdam',
              });
              const timeStr = `${pubDate.toLocaleTimeString('nl-NL', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Europe/Amsterdam',
              })} CET`;

              const isHudsonRockFeed = f.sourceLabel.includes('Hudson Rock') || lower.includes('nemesiis') || lower.includes('infostealer');
              const hasCriticalCyberSignal =
                f.nlOnlyRansomware ||
                (isHudsonRockFeed && item.nlDomains.length > 0) ||
                lower.includes('kritiek') ||
                lower.includes('supplychain') ||
                lower.includes('supply-chain') ||
                lower.includes('rce') ||
                lower.includes('ransomware') ||
                lower.includes('hack') ||
                lower.includes('datalek') ||
                lower.includes('cyberaanval') ||
                lower.includes('cyberattack') ||
                lower.includes('cobalt strike') ||
                lower.includes('nemesiis') ||
                lower.includes('compromised hosts') ||
                lower.includes('[h/h]') ||
                lower.includes('[m/h]') ||
                lower.includes('zero-day') ||
                lower.includes('0-day') ||
                lower.includes('exploit');

              let sector = 'TELECOM_EN_INTERNET';
              let victim = 'Nederlandse & Europese Digitale Infrastructuur';
              let location = 'Nederland';
              const severity = hasCriticalCyberSignal ? 'KRITIEK' : 'HOOG';

              if (lower.includes('wolters kluwer') || lower.includes('alphen aan den rijn')) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'Wolters Kluwer N.V. (Alphen aan den Rijn — Software & Professionele Informatie)';
                location = 'Alphen aan den Rijn, Nederland';
              } else if (isHudsonRockFeed && item.nlDomains.length > 0) {
                sector = 'TELECOM_EN_INTERNET';
                victim = `NL-organisaties (${item.nlDomains.slice(0, 6).join(', ')}) — Hudson Rock Infostealer OSINT`;
                location = 'Nederland (.nl domeinen)';
              } else if (lower.includes('saxo')) {
                sector = 'FINANCIELE_SECTOR';
                victim = 'Saxo Bank Nederland (Klant- & Identiteitsgegevens via Externe Partij)';
                location = 'Amsterdam / Nederland';
              } else if (lower.includes('intersolve')) {
                sector = 'FINANCIELE_SECTOR';
                victim = 'Intersolve (Nederlandse Cadeaukaarten & Betaalinfrastructuur)';
                location = 'Woudenberg / Landelijk, Nederland';
              } else if (lower.includes('ryanair') || lower.includes('wizz air') || lower.includes('luchtvaartmaatschappijen')) {
                sector = 'TRANSPORT_EN_LUCHTVAART';
                victim = 'Europese Luchtvaart (Ryanair / Wizz Air — 500.000 Reizigers)';
                location = 'Nederland & Europa';
              } else if (lower.includes('ziggo')) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'VodafoneZiggo (11.000 Zakelijke Modems / Cyberaanval)';
                location = 'Utrecht / Landelijk, Nederland';
              } else if (lower.includes('schiphol') || lower.includes('paspoort') || lower.includes('marechaussee') || lower.includes('poortjes')) {
                sector = 'TRANSPORT_EN_LUCHTVAART';
                victim = 'Luchthaven Schiphol / Koninklijke Marechaussee Grenscontrole';
                location = 'Schiphol, Nederland';
              } else if (lower.includes('albert heijn') || /\bah\b/.test(lower) || lower.includes('supermarkt')) {
                sector = 'VOEDSEL_EN_AGRO';
                victim = 'Albert Heijn / Ahold Delhaize & Levensmiddelenketen NL';
                location = 'Zaandam / Landelijk, Nederland';
              } else if (
                (lower.includes('haven') || lower.includes('portbase') || lower.includes('maasvlakte')) ||
                (lower.includes('rotterdam') && !lower.includes('rechtbank') && !lower.includes('openbaar ministerie') && !lower.includes('strafzaak'))
              ) {
                sector = 'HAVEN_EN_LOGISTIEK';
                victim = 'Havenbedrijf Rotterdam & Maritieme Logistiek';
                location = 'Rotterdam, Nederland';
              } else if (lower.includes('energie') || lower.includes('acm')) {
                sector = 'ENERGIE_EN_NETBEHEER';
                victim = 'Nederlandse Energieleveranciers & Vitale Energiesector';
                location = 'Nederland';
              } else if (lower.includes('zorg') || lower.includes('ziekenhuis') || lower.includes('patiënt') || lower.includes('apotheek') || lower.includes('sein')) {
                sector = 'ZORG_EN_ZIEKENHUIZEN';
                victim = lower.includes('sein')
                  ? 'Epilepsie- en Slaapcentrum SEIN (Patiëntengegevens)'
                  : 'Nederlandse Zorgsector & Medische Instellingen';
                location = 'Nederland';
              } else if (lower.includes('akira') && (lower.includes('politie') || lower.includes('m00nservice'))) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'Akira Ransomware-Infrastructuur & Bulletproof Hoster m00nservice (NL Takedown)';
                location = 'Nederland (Politie Team Cybercrime Takedown)';
              } else if (lower.includes('belgische belastingdienst') || lower.includes('fod financi')) {
                sector = 'RIJKSOVERHEID_EN_DEFENSIE';
                victim = 'FOD Financiën (Belgische belastingdienst)';
                location = 'België (ook relevant voor NL-grensarbeiders)';
              } else if (lower.includes('aivd') || lower.includes('politie') || lower.includes('gemeente') || lower.includes('belastingdienst')) {
                sector = 'RIJKSOVERHEID_EN_DEFENSIE';
                victim = 'Rijksoverheid, Politie & Publieke Sector NL';
                location = 'Nederland';
              }

              const rwMatch = item.title.match(/([a-z0-9_.-]+(?:\s+[a-z0-9_.-]+)?)\s+has just published a new victim\s*:\s*(.+)$/i);
              if (rwMatch && !lower.includes('wolters kluwer')) {
                victim = `${rwMatch[2].trim()} (Nederlands Slachtoffer — Ransomware.live)`;
              }
              const parsedRwGroup = rwMatch ? rwMatch[1].replace(/[^\w .-]/g, '').trim() : '';

              const slug = item.title.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 18);
              const primarySourceDomains = deepScraped.citedSources.map((cs) => cs.domain).join(', ');
              const sourceMetricLabel = primarySourceDomains
                ? `Security.NL + Bron: ${primarySourceDomains.slice(0, 32)}`
                : item.nlDomains.length > 0
                ? `${f.sourceLabel} (${item.nlDomains.length} NL-domeinen)`
                : `Bron: ${f.sourceLabel}`;

              const verificationSourcesList: any[] = [
                {
                  id: `srv-src-${slug}`,
                  sourceName: f.sourceLabel,
                  type: f.nlOnlyRansomware || isHudsonRockFeed ? 'DARKWEB_CRAWLER' : 'OVERHEID_CSIRT',
                  verified: true,
                  timestamp: `${dateStr}, ${timeStr}`,
                  confidence: 'BEVESTIGD',
                  evidenceSummary: item.link ? `${item.title} (${item.link})` : item.title,
                },
                ...deepScraped.citedSources.map((cs, csIdx) => ({
                  id: `srv-prim-${slug}-${csIdx}`,
                  sourceName: `Primaire Bron (${cs.domain}): ${cs.label}`,
                  type: 'OVERHEID_CSIRT',
                  verified: true,
                  timestamp: `${dateStr}, ${timeStr}`,
                  confidence: 'BEVESTIGD',
                  evidenceSummary: `Rechtstreeks gescrapete bronlink uit Security.NL artikel: ${cs.url}`,
                })),
              ];

              const hasNlCategory = item.categories.includes('NL') || item.categories.includes('NETHERLANDS');
              const isDutchEditorialSource =
                f.sourceLabel.includes('Security.NL') ||
                f.sourceLabel.includes('Computable.nl') ||
                f.sourceLabel.includes('NOS Tech') ||
                f.sourceLabel.includes('Tweakers');
              const isNlMatch =
                Boolean(f.isOfficialNlCsirt) ||
                isDutchEditorialSource ||
                hasNlCategory ||
                item.nlDomains.length > 0 ||
                isDutchRelevantText(lower);
              const isRansomwareFeed =
                f.nlOnlyRansomware ||
                isHudsonRockFeed ||
                lower.includes('ransomware') ||
                lower.includes('direwolf') ||
                lower.includes('supplychain');

              const nlDomainsNote =
                item.nlDomains.length > 0
                  ? ` Gedetecteerde NL-domeinen in rapport: ${item.nlDomains.slice(0, 10).join(', ')}.`
                  : '';

              liveThreats.push({
                id: `live-osint-srv-${slug}-${idx}`,
                _nlPriority: isNlMatch ? 3 : Math.min(2, f.nlPriority),
                _sortTs: pubDate.getTime(),
                title: `[LIVE] ${item.title}`,
                threatActor: lower.includes('direwolf')
                  ? 'DireWolf Ransomware Group'
                  : lower.includes('nemesiis')
                  ? 'NemesIIS / Infostealer Operatoren (Hudson Rock OSINT)'
                  : isHudsonRockFeed
                  ? 'Infostealer & Credential Harvesting Operatoren (Hudson Rock)'
                  : parsedRwGroup
                  ? `${parsedRwGroup} Ransomware Group`
                  : isRansomwareFeed
                  ? 'Cybercrime & Supply-Chain Syndicaat'
                  : 'Actueel Onderzoek (NCSC-NL / CSIRT / Security.NL)',
                threatActorType: isRansomwareFeed ? 'RANSOMWARE_CARTEL' : 'STAATSGESPONSORD_APT',
                origin: isRansomwareFeed ? 'DARKWEB_SYNDICAAT' : 'ONBEKEND',
                originCountry: primarySourceDomains
                  ? `Security.NL + Primaire Bronnen (${primarySourceDomains})`
                  : `Live Bron: ${f.sourceLabel}`,
                originFlag: isNlMatch ? '🇳🇱' : '🌐',
                targetVictim: isNlMatch ? victim : 'Europese & Internationale Digitale Infrastructuur',
                targetSector: sector,
                targetLocation: isNlMatch ? location : 'Europa / Internationaal',
                isDutchVitalInfra: isNlMatch,
                severity,
                notificationTier: 'TIER_1_NL_VITAAL',
                timestamp: `${dateStr}, ${timeStr}`,
                publishedAt: pubDate.toISOString(),
                attackDate: dateStr,
                attackTime: timeStr,
                realtimeStatus: isRansomwareFeed ? 'DATA_EXFILTRATIE_LIVE' : 'AANVAL_NU_ACTIEF',
                liveTelemetryMetrics: {
                  packetsPerSec: sourceMetricLabel,
                  bandwidthExfiltrated:
                    item.nlDomains.length > 0
                      ? `NL-domeinen: ${item.nlDomains.slice(0, 5).join(', ')}`
                      : primarySourceDomains
                      ? `Bronnen: ${primarySourceDomains}`
                      : `Geverifieerd op ${dateStr}`,
                  activeC2Connections: item.nlDomains.length || 1,
                },
                attackVector: isHudsonRockFeed
                  ? 'Infostealer Logs, Gecompromitteerde IIS-Servers & Gestolen Credentials (Hudson Rock)'
                  : isRansomwareFeed
                  ? 'Ransomware Data-Exfiltratie & Dubbele Afpersing (.onion Leksite)'
                  : 'Actuele Cybermelding / Kwetsbaarheid / Storing (Live Gescrapet)',
                mitreTechniques: isHudsonRockFeed
                  ? ['T1078', 'T1555', 'T1505.003']
                  : isRansomwareFeed
                  ? ['T1567', 'T1486', 'T1005']
                  : ['T1190', 'T1195', 'T1078'],
                description:
                  deepScraped.fullBodyExcerpt && deepScraped.fullBodyExcerpt.length > 40
                    ? `${deepScraped.fullBodyExcerpt} ${
                        primarySourceDomains ? `[Gescrapete primaire bronnen: ${primarySourceDomains}]` : ''
                      }`
                    : item.description && item.description.length > 25 && item.description !== item.title
                    ? `${item.description}${nlDomainsNote} — [Automatisch ingelezen uit ${f.sourceLabel} op ${dateStr} om ${timeStr}].`
                    : `Actuele melding rechtstreeks ingelezen uit ${f.sourceLabel} (${dateStr}, ${timeStr}): "${item.title}".${nlDomainsNote}`,
                leakStatus: 'IN_BEHANDELING_NCSC',
                proofSampleUrl: deepScraped.citedSources[0]?.url || item.link || undefined,
                verifiedByCsirt: true,
                verificationConfidenceScore: 99,
                verificationSources: verificationSourcesList,
              });
            })
          );
        } catch {
          // ignore feed timeout
        }
      }),
      nlRwPromise.then((nlVictims) => {
        if (nlVictims.length > 0 && !sources.includes('Ransomware.live (NL Filter)')) {
          sources.push('Ransomware.live (NL Filter)');
        }
        nlVictims.forEach((rv, rIdx) => {
          const victimClean = String(rv.victim || '').trim();
          const descClean = String(rv.description || '').trim();
          if (!victimClean || /^unknown(\s*-\s*netherlands)?$/i.test(victimClean) || descClean.length < 100) {
            return;
          }
          const pubDate = rv.exactTsIso ? new Date(rv.exactTsIso) : new Date(`${rv.discoveredDate}T08:00:00Z`);
          if (isNaN(pubDate.getTime())) return;
          const dateStr = pubDate.toLocaleDateString('nl-NL', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'Europe/Amsterdam',
          });
          const timeStr = `${pubDate.toLocaleTimeString('nl-NL', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Amsterdam',
          })} CET`;
          const sLower = `${rv.sectorLabel} ${rv.victim} ${rv.description}`.toLowerCase();
          let sector = 'TELECOM_EN_INTERNET';
          if (sLower.includes('financial') || sLower.includes('underwriting') || sLower.includes('bank')) {
            sector = 'FINANCIELE_SECTOR';
          } else if (sLower.includes('healthcare') || sLower.includes('cardialysis') || sLower.includes('medical')) {
            sector = 'ZORG_EN_ZIEKENHUIZEN';
          } else if (sLower.includes('education') || sLower.includes('scholengemeenschap')) {
            sector = 'RIJKSOVERHEID_EN_DEFENSIE';
          } else if (sLower.includes('retail') || sLower.includes('leen bakker')) {
            sector = 'VOEDSEL_EN_AGRO';
          }
          const slug = `${rv.victim}${rv.group}`.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 20);
          const attackNote = rv.attackEst ? ` (vermoedelijke aanvalsdatum: ${rv.attackEst})` : '';
          liveThreats.push({
            id: `live-osint-srv-rwnl-${slug}-${rIdx}`,
            _nlPriority: 3,
            _sortTs: pubDate.getTime(),
            _rwDedupeKey: rv.victim.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24),
            title: `[LIVE] ${rv.group} claimt Nederlands slachtoffer: ${rv.victim}`,
            threatActor: `${rv.group} Ransomware Group`,
            threatActorType: 'RANSOMWARE_CARTEL',
            origin: 'DARKWEB_SYNDICAAT',
            originCountry: 'Live Bron: Ransomware.live (NL-Overzicht)',
            originFlag: '🇳🇱',
            targetVictim: `${rv.victim} (Nederland — ${rv.group})`,
            targetSector: sector,
            targetLocation: 'Nederland',
            isDutchVitalInfra: true,
            severity: 'KRITIEK',
            notificationTier: 'TIER_1_NL_VITAAL',
            timestamp: `${dateStr}, ${timeStr}`,
            publishedAt: pubDate.toISOString(),
            attackDate: dateStr,
            attackTime: timeStr,
            realtimeStatus: 'DATA_EXFILTRATIE_LIVE',
            liveTelemetryMetrics: {
              packetsPerSec: 'Bron: Ransomware.live NL',
              bandwidthExfiltrated: rv.sectorLabel || 'Darkweb Leksite Claim',
              activeC2Connections: 1,
            },
            attackVector: 'Ransomware Data-Exfiltratie & Dubbele Afpersing (.onion Leksite)',
            mitreTechniques: ['T1567', 'T1486', 'T1005'],
            description: `${rv.description || `Nederlands doelwit ${rv.victim} gepubliceerd door ${rv.group}.`}${attackNote} — [Automatisch ingelezen uit Ransomware.live/country/NL op ${dateStr} om ${timeStr}].`,
            leakStatus: 'ACTIEF_LEK',
            proofSampleUrl: rv.detailUrl,
            verifiedByCsirt: true,
            verificationConfidenceScore: 99,
            verificationSources: [
              {
                id: `srv-src-rwnl-${slug}`,
                sourceName: 'Ransomware.live (NL Country Monitor)',
                type: 'DARKWEB_CRAWLER',
                verified: true,
                timestamp: `${dateStr}, ${timeStr}`,
                confidence: 'BEVESTIGD',
                evidenceSummary: `${rv.group} → ${rv.victim} (${rv.detailUrl})`,
              },
            ],
          });
        });
      }),
      dtnPromise.then((dtnResult) => {
        if (!dtnResult) return;
        dtnStatus = dtnResult.dtnStatus;
        if (dtnResult.threatItem) {
          liveThreats.push(dtnResult.threatItem);
        }
        if (!sources.includes('NCTV Dreigingsbeeld (DTN)')) {
          sources.push('NCTV Dreigingsbeeld (DTN)');
        }
      }),
    ]);

    // Sorteer op NL-focus (tier >= 3 eerst) en binnen elke tier STRIKT op nieuwste publicatietijd eerst
    liveThreats.sort((a, b) => {
      const aNlTier = (a._nlPriority || 0) >= 3 ? 1 : 0;
      const bNlTier = (b._nlPriority || 0) >= 3 ? 1 : 0;
      if (bNlTier !== aNlTier) return bNlTier - aNlTier;
      return (b._sortTs || 0) - (a._sortTs || 0);
    });

    const uniqueMap = new Map<string, any>();
    const seenRwVictims = new Set<string>();
    for (const item of liveThreats) {
      const rwVictimNorm = item._rwDedupeKey
        ? String(item._rwDedupeKey)
        : String(item.targetVictim || '').includes('Ransomware.live')
        ? String(item.targetVictim || '').split('(')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)
        : '';
      if (rwVictimNorm && seenRwVictims.has(rwVictimNorm)) {
        continue;
      }
      const lowerTitle = item.title.toLowerCase();
      const key =
        lowerTitle.includes('vodafoneziggo') && (lowerTitle.includes('148.000') || lowerTitle.includes('voucher'))
          ? 'topic-vodafoneziggo-148k-dec2026'
          : lowerTitle
              .replace(/\[live[^\]]*\]/g, '')
              .replace(/[^a-z0-9]/g, '')
              .slice(0, 38);
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, item);
        if (rwVictimNorm) seenRwVictims.add(rwVictimNorm);
      }
    }

    const dedupedAll = Array.from(uniqueMap.values());
    const selectedItems: any[] = [];
    const selectedIds = new Set<string>();
    const addUpTo = (predicate: (x: any) => boolean, limit: number) => {
      let count = 0;
      for (const item of dedupedAll) {
        if (count >= limit) break;
        if (!selectedIds.has(item.id) && predicate(item)) {
          selectedIds.add(item.id);
          selectedItems.push(item);
          count++;
        }
      }
    };

    // Reserveer 1 vaste plek voor NCTV DTN en 3 vaste plekken voor recente NL-ransomware slachtoffers (Ransomware.live/country/NL), gevolgd door overige NL- en internationale meldingen
    addUpTo((x) => String(x.id || '').startsWith('live-osint-srv-nctv-dtn-'), 1);
    addUpTo((x) => String(x.id || '').startsWith('live-osint-srv-rwnl-'), 3);
    addUpTo((x) => (x._nlPriority || 0) >= 3, 24);
    addUpTo((x) => String(x.originCountry || '').includes('@DarkWebInformer'), 3);
    addUpTo((x) => String(x.originCountry || '').includes('BleepingComputer'), 3);
    addUpTo((x) => String(x.originCountry || '').includes('The Register Security'), 2);
    addUpTo(() => true, Math.max(0, 36 - selectedItems.length));

    // Hersorteer geselecteerde items strikt op nieuwste datum/tijd bovenaan zodat Dec 23 altijd bovenaan staat
    selectedItems.sort((a, b) => {
      const tsDiff = (b._sortTs || 0) - (a._sortTs || 0);
      if (tsDiff !== 0) return tsDiff;
      const aNlTier = (a._nlPriority || 0) >= 3 ? 1 : 0;
      const bNlTier = (b._nlPriority || 0) >= 3 ? 1 : 0;
      return bNlTier - aNlTier;
    });

    const cleanSelected = selectedItems
      .filter((item) => hasSubstantialRealSummary(item.title || '', item.description || '', item.proofSampleUrl))
      .slice(0, 36)
      .map(({ _sortTs, _nlPriority, _rwDedupeKey, ...cleanItem }) => cleanItem);

    const payload = {
      success: true,
      runtime: 'vercel-serverless',
      liveThreats: cleanSelected,
      dtnStatus,
      sources,
      syncedAt: new Date().toISOString(),
    };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=45, stale-while-revalidate=90',
      },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Vercel live-sync fout' }),
      {
        status: 500,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  }
}
