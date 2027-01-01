import type { ThreatItem, VitalSectorNL } from '../types/threat.ts';

export interface ThreatBriefLink {
  label: string;
  url: string;
  domain: string;
}

export interface StructuredThreatBrief {
  headline: string;
  sectorLabel: string;
  categoryLabel: string;
  categoryTone: 'rose' | 'amber' | 'sky' | 'emerald' | 'slate';
  sourceLabel: string;
  wat: string;
  wanneer: {
    gemeld: string;
    aanvalDatum?: string;
    context?: string;
    status: string;
  };
  wie: {
    slachtofferLabel: string;
    slachtoffer: string;
    locatie: string;
    actorLabel: string;
    actor: string;
    herkomst: string;
    ketenOfInstanties?: string;
  };
  impact: string;
  solutionHeading: string;
  oplossing: string[];
  links: ThreatBriefLink[];
  iocsSummary: Array<{ label: string; value: string }>;
}

const SECTOR_LABELS: Record<VitalSectorNL, string> = {
  HAVEN_EN_LOGISTIEK: 'Haven & Logistiek',
  ENERGIE_EN_NETBEHEER: 'Energie & Netbeheer',
  WATERBEHEER_EN_DIJKEN: 'Waterbeheer & Dijken',
  TELECOM_EN_INTERNET: 'Telecom, Cloud & Internet',
  ZORG_EN_ZIEKENHUIZEN: 'Zorg & Ziekenhuizen',
  FINANCIELE_SECTOR: 'Financiële Sector & Betaalverkeer',
  RIJKSOVERHEID_EN_DEFENSIE: 'Rijksoverheid & Defensie',
  VOEDSEL_EN_AGRO: 'Retail, Voedsel & Agro',
  TRANSPORT_EN_LUCHTVAART: 'Transport & Luchtvaart',
  HIGHTECH_EN_CHIPS: 'Hightech & Halfgeleiders',
  CHEMIE_EN_INDUSTRIE: 'Chemie & Industrie',
  ONDERWIJS_EN_WETENSCHAP: 'Onderwijs & Wetenschap',
};

export function formatDutchSectorLabel(sector?: VitalSectorNL | string): string {
  if (!sector) return 'Digitale Infrastructuur';
  return SECTOR_LABELS[sector as VitalSectorNL] || String(sector).replace(/_/g, ' ');
}

function decodeHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCharCode(code) : '';
    })
    .replace(/\u00ad/g, '');
}

function stripHtmlAndEntities(text: string): string {
  let out = decodeHtmlEntities(text || '');
  // Run a second pass if tags were HTML-escaped (e.g. &lt;a href=...&gt;)
  out = out
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|tr)>/gi, ' ')
    .replace(/<font[^>]*>([^<]*)<\/font>/gi, ' $1 ')
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, ' $1 ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/<a\b[^>]*$/gi, '')
    .replace(/https?:\/\/news\.google\.com\/rss\/articles\/\S+/gi, '');
  return decodeHtmlEntities(out)
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPublisherFromRaw(rawTitle: string, rawDesc: string): string | null {
  const fontMatch = decodeHtmlEntities(rawDesc || '').match(/<font[^>]*>([^<]{2,40})<\/font>/i);
  if (fontMatch && fontMatch[1]) {
    return fontMatch[1].trim();
  }
  const cleanTitle = stripHtmlAndEntities(rawTitle || '');
  const suffixMatch = cleanTitle.match(/\s[-–|]\s(De Telegraaf|Computable\.nl|Computable|NOS|NU\.nl|RTL Nieuws|AD\.nl|de Volkskrant|NRC|FD\.nl|Tweakers|Security\.NL|VRT NWS|De Standaard|HLN|De Tijd|BleepingComputer|The Register|Reuters|BNR)\s*$/i);
  if (suffixMatch && suffixMatch[1]) {
    return suffixMatch[1].trim();
  }
  return null;
}

function cleanBoilerplate(text: string): string {
  return stripHtmlAndEntities(text || '')
    .replace(/\s*—\s*\[Automatisch ingelezen uit[^\]]*\]\.?/gi, '')
    .replace(/\s*\[Automatisch ingelezen uit[^\]]*\]\.?/gi, '')
    .replace(/\s*\[Gescrapete primaire bronnen:[^\]]*\]\.?/gi, '')
    .replace(/\s*Gedetecteerde NL-domeinen in rapport:[^.]+\.?/gi, '')
    .replace(/\s*\(vermoedelijke aanvalsdatum:\s*\d{4}-\d{2}-\d{2}\)/gi, '')
    .replace(/^(Actuele melding rechtstreeks ingelezen uit [^:]+:\s*)/i, '')
    .replace(/^(Internationale beveiligingsbronnen melden een datalek of hackincident bij [^.]+\.\s*)/i, '')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function getDomainFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

function buildReadableSourceLabel(url: string, fallbackName?: string): string {
  const domain = getDomainFromUrl(url).toLowerCase();
  if (domain.includes('ransomware.live')) return 'Ransomware.live dossier';
  if (domain.includes('nctv.nl') && url.includes('/documenten/')) return 'NCTV DTN Rapport december 2026 (PDF)';
  if (domain.includes('nctv.nl') && url.includes('/onderwerpen/d/dtn')) return 'NCTV Actueel Dreigingsniveau (DTN)';
  if (domain.includes('nctv.nl')) return 'NCTV nieuwsbericht';
  if (domain.includes('rijksoverheid.nl') && url.includes('openbaar-jaarverslag-mivd-2025')) {
    return 'Rijksoverheid: Openbaar Jaarverslag MIVD 2025';
  }
  if (domain.includes('rijksoverheid.nl')) return 'Rijksoverheid publicatie';
  if (domain.includes('eerstekamer.nl')) return 'Eerste Kamer (dossier 29.924)';
  if (domain.includes('tweedekamer.nl')) return 'Tweede Kamer Kamerstuk';
  if (domain.includes('defensie.nl') && url.includes('/mivd')) return 'Defensie.nl — MIVD';
  if (domain.includes('jeroengui.be')) return 'Jeroen Gui — Technische analyse (NFC-relay)';
  if (domain.includes('fraudehelpdesk.nl')) return 'Fraudehelpdesk.nl waarschuwing';
  if (domain.includes('totalenergies.be')) return 'TotalEnergies België (officiële website)';
  if (domain.includes('brf.be')) return 'BRF.be nieuwsbericht';
  if (domain.includes('upinthesky.nl')) return 'Up in the Sky (luchtvaartnieuws)';
  if (domain.includes('proximus.com')) return 'Proximus (officiële website)';
  if (domain.includes('ayvensbank.nl')) return 'Ayvens Bank (officiële statusmelding)';
  if (domain.includes('bankingsupervision.europa.eu')) return 'ECB Banking Supervision';
  if (domain.includes('dnb.nl')) return 'De Nederlandsche Bank (DNB)';
  if (domain.includes('ubeeo.nl')) return 'Ubeeo (officiële incidentverklaring)';
  if (domain.includes('aivd.nl')) return 'AIVD — Quantum & PQC-publicaties';
  if (domain.includes('cwi.nl')) return 'CWI — PQC-migratiehandboek';
  if (domain.includes('thehackernews.com')) return 'The Hacker News';
  if (domain.includes('ncsc.nl')) return 'NCSC-NL (officiële website)';
  if (domain.includes('security.nl')) return 'Security.NL';
  if (domain.includes('computable.nl')) return 'Computable.nl';
  if (domain.includes('divd.nl')) return 'DIVD CSIRT Advisory';
  if (domain.includes('nos.nl')) return 'NOS Nieuws';
  if (domain.includes('vrt.be')) return 'VRT NWS';
  if (domain.includes('telegraaf.nl')) return 'De Telegraaf';
  if (domain.includes('nu.nl')) return 'NU.nl';
  if (domain.includes('rtl.nl')) return 'RTL Nieuws';
  if (domain.includes('infostealers.com') || domain.includes('hudsonrock.com')) {
    return 'Hudson Rock / InfoStealers';
  }
  if (domain.includes('darkwebinformer.com')) return '@DarkWebInformer';
  if (domain.includes('cert.europa.eu')) return 'CERT-EU Advisory';
  if (domain.includes('theregister.com')) return 'The Register';
  if (domain.includes('krebsonsecurity.com')) return 'KrebsOnSecurity';
  if (domain.includes('bleepingcomputer.com')) return 'BleepingComputer';
  if (domain.includes('cisa.gov')) return 'CISA KEV Catalogus';
  if (domain.includes('tweakers.net')) return 'Tweakers';
  if (domain.includes('bedreigingsmonitor.nl')) return 'Bedreigingsmonitor.nl';
  if (domain.includes('news.google.com') && fallbackName) {
    return fallbackName;
  }
  if (domain.includes('news.google.com')) return 'Nieuwsbericht (Google News)';
  if (fallbackName && fallbackName.length <= 45) return `${fallbackName} (${domain})`;
  return `Bronrapport (${domain})`;
}

type BriefCategory =
  | 'NCTV_DTN'
  | 'STRAFZAAK'
  | 'TREND'
  | 'RANSOMWARE_CLAIM'
  | 'DATALEK'
  | 'STORING_AANVAL'
  | 'INFOSTEALER'
  | 'KWETSBAARHEID'
  | 'ALGEMEEN';

function classifyBriefCategory(threat: ThreatItem, headline: string, cleanedDesc: string): {
  kind: BriefCategory;
  label: string;
  tone: 'rose' | 'amber' | 'sky' | 'emerald' | 'slate';
} {
  const combined = `${headline} ${cleanedDesc} ${threat.attackVector || ''}`.toLowerCase();

  if (
    combined.includes('dreigingsbeeld terrorisme') ||
    combined.includes('geweldsintenties') ||
    combined.includes('terrorism as a service') ||
    (combined.includes('jihadisme') && combined.includes('nctv'))
  ) {
    return { kind: 'NCTV_DTN', label: 'Landelijk Dreigingsbeeld', tone: 'rose' };
  }

  if (
    combined.includes('moordopdracht') ||
    combined.includes('rechtbank') ||
    combined.includes('openbaar ministerie') ||
    combined.includes('strafzaak') ||
    combined.includes('aangehouden') && combined.includes('verdachte') ||
    combined.includes('veroordeeld') ||
    combined.includes('gevangenisstraf')
  ) {
    return { kind: 'STRAFZAAK', label: 'Strafzaak & Cybercrime', tone: 'sky' };
  }

  if (
    combined.includes('paradox') ||
    combined.includes('minder losgeld') ||
    combined.includes('meer slachtoffers') ||
    combined.includes('trendrapport') ||
    combined.includes('column') ||
    combined.includes('opinie')
  ) {
    return { kind: 'TREND', label: 'Achtergrond & Trend', tone: 'slate' };
  }

  if (
    (threat.proofSampleUrl || '').toLowerCase().includes('ransomware.live') ||
    combined.includes('claimt nederlands slachtoffer') ||
    combined.includes('has just published a new victim') ||
    combined.includes('data extortion') ||
    (combined.includes('ransomware') && (combined.includes('claimt') || combined.includes('leaked') || combined.includes('publicatie')))
  ) {
    return { kind: 'RANSOMWARE_CLAIM', label: 'Ransomwareclaim', tone: 'rose' };
  }

  if (
    combined.includes('infostealer') ||
    combined.includes('hudson rock') ||
    combined.includes('nemesiis') ||
    combined.includes('stolen credentials')
  ) {
    return { kind: 'INFOSTEALER', label: 'Infostealer / Accounts', tone: 'amber' };
  }

  if (
    combined.includes('datalek') ||
    combined.includes('data breach') ||
    combined.includes('gegevens') && (combined.includes('gestolen') || combined.includes('stelen') || combined.includes('buitgemaakt') || combined.includes('gelekt')) ||
    combined.includes('hubspot') ||
    combined.includes('patiëntengegevens')
  ) {
    return { kind: 'DATALEK', label: 'Datalek & Diefstal', tone: 'rose' };
  }

  if (
    combined.includes('uit de lucht') ||
    combined.includes('offline') ||
    combined.includes('ddos') ||
    combined.includes('cadeaukaarten') ||
    combined.includes('storing') ||
    (combined.includes('cyberaanval') && (combined.includes('bank') || combined.includes('website') || combined.includes('systeem')))
  ) {
    return { kind: 'STORING_AANVAL', label: 'Cyberaanval & Verstoring', tone: 'amber' };
  }

  if (
    (threat.iocs?.cves && threat.iocs.cves.length > 0) ||
    combined.includes('cve-20') ||
    combined.includes('zero-day') ||
    combined.includes('0-day') ||
    combined.includes('kwetsbaarheid') ||
    combined.includes('beveiligingsupdate') ||
    combined.includes('hotfix') ||
    combined.includes('vulnerability') ||
    combined.includes('ncsc-20')
  ) {
    return { kind: 'KWETSBAARHEID', label: 'Kwetsbaarheid & Patch', tone: 'amber' };
  }

  return { kind: 'ALGEMEEN', label: 'Actuele Cybermelding', tone: 'slate' };
}

function translateEnglishCompanyFactsToNl(text: string): string | null {
  const lower = text.toLowerCase();
  const hqMatch = text.match(/headquartered in\s+([A-Za-z][A-Za-z\s'-]{2,30}?)(?:[.,]|$)/i);
  const foundedMatch = text.match(/founded in\s+(\d{4})/i);
  const employeesMatch = text.match(/employs\s+~?([\d.,]+)\s+(?:people|employees|staff)/i);
  const vesselsMatch = text.match(/fleet of\s+~?([\d.,]+)\s+vessels\s+in\s+(\d+)\s+countries/i);
  const activitiesMatch = text.match(/activities:\s*([^.]+?)(?:\.\.\.|[.]|$)/i);

  const isCompanyProfile =
    lower.includes('headquartered in') ||
    lower.includes('global leader in') ||
    lower.includes('founded in') ||
    lower.includes('operates a fleet');

  if (!isCompanyProfile) return null;

  const bits: string[] = [];
  if (lower.includes('dredging') || lower.includes('marine services')) {
    bits.push('het Nederlandse maritieme en baggerbedrijf');
  }
  if (hqMatch) {
    bits.push(`gevestigd in ${hqMatch[1].trim()}`);
  }
  if (foundedMatch) {
    bits.push(`opgericht in ${foundedMatch[1]}`);
  }
  if (employeesMatch) {
    bits.push(`met circa ${employeesMatch[1].replace(/,/g, '.')} medewerkers`);
  }
  if (bits.length === 0) return null;
  let sentence = `Het gaat om ${bits.join(', ')}`;
  if (vesselsMatch) {
    sentence += ` en een vloot van ongeveer ${vesselsMatch[1].replace(/,/g, '.')} schepen in ${vesselsMatch[2]} landen`;
  }
  sentence = `${sentence}.`;
  if (activitiesMatch && lower.includes('dredging')) {
    sentence += ' De activiteiten omvatten onder meer baggerwerk, havenbouw en landaanwinning.';
  }
  return sentence;
}

function extractEnglishRansomwareFactsNl(rawDesc: string, victim: string, actor: string): string | null {
  const lower = rawDesc.toLowerCase();
  const isRansomOrExtortion =
    lower.includes('hubspot') ||
    lower.includes('data extortion') ||
    lower.includes('status: leaked') ||
    lower.includes('stolen data') ||
    lower.includes('azure blob') ||
    lower.includes('records:') ||
    lower.includes('cleartext phone');

  if (!isRansomOrExtortion) return null;

  const cleanVictim = victim.replace(/\s*\([^)]*\)\s*/g, '').trim() || 'de getroffen organisatie';
  const cleanActor = actor.replace(/\s*Ransomware Group/i, '').trim() || 'de afpersingsgroep';

  const parts: string[] = [];
  if (lower.includes('hubspot') && lower.includes('crm')) {
    parts.push(
      `Afpersingsgroep ${cleanActor} claimt een live HubSpot CRM-export van ${cleanVictim} (EU-portaal) te hebben buitgemaakt en gepubliceerd.`
    );
  } else if (lower.includes('azure blob')) {
    parts.push(
      `Afpersingsgroep ${cleanActor} claimt de volledige Azure Blob-documentopslag van ${cleanVictim} (verzekerings- en polissysteem) te hebben buitgemaakt.`
    );
  } else {
    parts.push(
      `Ransomwaregroep ${cleanActor} claimt vertrouwelijke bedrijfs- en persoonsgegevens van ${cleanVictim} te hebben ontvreemd en online te hebben geplaatst.`
    );
  }

  const toNlCount = (val: string) =>
    /^\d+(?:,\d{3})+$/.test(val) ? val.replace(/,/g, '.') : val;

  const metrics: string[] = [];
  const contactsMatch = rawDesc.match(/([\d.,]+k?)\s*(?:unique\s+)?contacts/i);
  if (contactsMatch) metrics.push(`${toNlCount(contactsMatch[1])} contactrecords`);
  const companiesMatch = rawDesc.match(/([\d.,]+)\s*companies/i);
  if (companiesMatch) metrics.push(`${toNlCount(companiesMatch[1])} bedrijven`);
  const phonesMatch = rawDesc.match(/([\d.,]+)\s*cleartext phone/i);
  if (phonesMatch) metrics.push(`${toNlCount(phonesMatch[1])} onversleutelde telefoonnummers`);
  const staffMatch = rawDesc.match(/(\d+)\s*internal staff/i);
  if (staffMatch) metrics.push(`${toNlCount(staffMatch[1])} interne medewerkersadressen`);
  const gbMatch = rawDesc.match(/([\d.,]+\s*(?:GB|TB|MB))/i);
  if (gbMatch) metrics.push(`datavolume: ${gbMatch[1].toUpperCase()}`);

  if (metrics.length > 0) {
    parts.push(`Volgens de claim omvat de gelekte dataset o.a. ${metrics.join(', ')}.`);
  } else if (lower.includes('policyholders') || lower.includes('invoices')) {
    parts.push('De buitgemaakte bestanden bevatten onder meer polisgegevens, facturen, namen en adressen.');
  }

  if (lower.includes('ready-made phishing')) {
    parts.push('Hierdoor ontstaat een verhoogd risico op gerichte phishing en CEO-fraude.');
  }

  return parts.join(' ');
}

function summarizeEnglishSecurityArticleNl(
  rawDesc: string,
  headline: string,
  threat: ThreatItem,
  originPartner?: string
): string | null {
  const dutchSignals = /\b(het|een|van|voor|door|bij|zijn|worden|heeft|hebben|op|met|naar|uit|over|datalek|kwetsbaarheid|verholpen|aanval|storing|criminelen|rechtbank|cadeaukaarten|losgeld)\b/i;
  if (dutchSignals.test(rawDesc)) {
    return null; // Tekst is al Nederlands
  }

  const lower = `${headline} ${rawDesc}`.toLowerCase();
  const cves = threat.iocs?.cves && threat.iocs.cves.length > 0 ? threat.iocs.cves.join(', ') : '';
  const cleanVictim = stripHtmlAndEntities(threat.targetVictim || '')
    .replace(/\s*\(Nederlands Slachtoffer[^)]*\)/gi, '')
    .replace(/\s*\(Nederland\s*—[^)]*\)/gi, '')
    .replace(/\s*\(Origin:\s*[^)]+\)/gi, '')
    .trim() || 'de genoemde organisatie';
  const cleanActor = stripHtmlAndEntities(threat.threatActor || '')
    .replace(/\s*Ransomware Group/i, '')
    .trim();

  if (lower.includes('ransomware') || (threat.proofSampleUrl || '').includes('ransomware.live') || lower.includes('global leader in')) {
    const companyNl = translateEnglishCompanyFactsToNl(rawDesc);
    const viaClause = originPartner ? ` Volgens de vermelding loopt de mogelijke herkomst via ketenpartner ${originPartner}.` : '';
    const actorPart = cleanActor && !cleanActor.toLowerCase().includes('actueel onderzoek') ? `Ransomwaregroep ${cleanActor}` : 'Een ransomwaregroep';
    const victimWithPeriod = /[.!?]$/.test(cleanVictim) ? cleanVictim : `${cleanVictim}.`;
    return `${actorPart} claimt op het darkweb gegevens te hebben buitgemaakt bij ${victimWithPeriod}${viaClause}${companyNl ? ` ${companyNl}` : ''} Let op: deze darkwebclaim is nog niet onafhankelijk bevestigd door het bedrijf zelf.`;
  }

  if (lower.includes('nemesiis') || lower.includes('infostealer')) {
    return `Dreigingsonderzoek van Hudson Rock wijst op actieve inzet van infostealer-malware en gestolen inloggegevens gericht op ${cleanVictim}. Daarbij worden vaak actieve sessiecookies en opgeslagen wachtwoorden buitgemaakt, waarmee tweefactorauthenticatie (MFA) kan worden omzeild.`;
  }

  if (lower.includes('flaw') || lower.includes('vulnerability') || lower.includes('zero-day') || cves) {
    return `Internationale beveiligingsbronnen melden een ernstige kwetsbaarheid${cves ? ` (${cves})` : ''} die actief kan worden misbruikt of zo snel mogelijk gepatcht moet worden. Organisaties die de betrokken software gebruiken, wordt aangeraden direct updates en logs te controleren.`;
  }

  if (lower.includes('breach') || lower.includes('leak') || lower.includes('hackers')) {
    return `Internationale beveiligingsbronnen melden een datalek of hackincident bij ${cleanVictim}. Onderzocht wordt welke gegevens precies zijn getroffen en of de claim onafhankelijk is bevestigd.`;
  }

  return null;
}

function shortenToCrispReport(text: string, maxChars = 1800): string {
  const cleaned = cleanBoilerplate(text);
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars);
  // Prefer a real sentence break (ignore single-letter initials like "S." or "B.V.")
  const sentenceBreaks = [...sliced.matchAll(/[.!?](?=\s+[A-Z0-9"“‘])/g)];
  for (let i = sentenceBreaks.length - 1; i >= 0; i--) {
    const idx = sentenceBreaks[i].index ?? -1;
    if (idx < maxChars * 0.45) break;
    const before = sliced.slice(Math.max(0, idx - 4), idx + 1);
    if (/(?:\s[A-Z]\.|B\.V\.|N\.V\.|o\.a\.|ca\.|dhr\.|mevr\.)$/i.test(before)) continue;
    return sliced.slice(0, idx + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  const safeCut = lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${safeCut.trim()}…`;
}

function buildActionableSolutionsByCategory(
  kind: BriefCategory,
  threat: ThreatItem,
  combinedLower: string
): { heading: string; impact: string; steps: string[] } {
  const cves = threat.iocs?.cves?.length ? threat.iocs.cves.join(', ') : '';

  if (kind === 'NCTV_DTN') {
    return {
      heading: 'Wat kunt u doen & aandachtspunten',
      impact:
        'Het landelijke dreigingsniveau blijft hoog: naast jihadistische dreiging groeit de zorg om snelle online radicalisering onder jongeren en uitbestede aanslagen (Terrorism as a Service).',
      steps: [
        'Wees alert op signalen van online radicalisering (geweldsverheerlijking, gesloten chat- of gaminggroepen) en schakel tijdig gemeente, school of veiligheidshuis in.',
        'Houd rekening met verhoogde waakzaamheid rond kwetsbare locaties, evenementen en maatschappelijke of religieuze instellingen.',
        'Meld verdachte voorbereidingen, online dreigementen of ronseling direct bij de Politie (0900-8844 / 112 bij spoed) of Meld Misdaad Anoniem (0800-7000).',
      ],
    };
  }

  if (kind === 'STRAFZAAK') {
    return {
      heading: 'Context & waarom dit belangrijk is',
      impact:
        'Deze strafzaak onderstreept dat georganiseerde cybercrime steeds vaker overgaat in fysieke intimidatie en geweld tegen onderzoekers en verdedigers.',
      steps: [
        'Geen directe software-update vereist: dit is een rechtszaak- en opsporingsbericht, geen nieuwe technische kwetsbaarheid.',
        'Beveiligingsteams en onderzoekers doen er verstandig aan om persoonlijke gegevens (OSINT-blootstelling) en fysieke/online beveiliging periodiek te controleren.',
        'Volg uitspraken van het Openbaar Ministerie en Politie voor nieuwe inzichten over de werkwijze van groepen zoals ShinyHunters.',
      ],
    };
  }

  if (kind === 'TREND') {
    return {
      heading: 'Wat u hiervan kunt leren',
      impact:
        'Het dalende aantal losgeldbetalingen laat zien dat betere back-ups en snellere detectie steeds vaker voorkomen dat bedrijven hoeven te betalen.',
      steps: [
        'Controleer of uw belangrijkste back-ups offline of onveranderlijk (immutable) zijn opgeslagen en test daadwerkelijk het herstelproces.',
        'Zorg dat een incidentplan klaarstaat voor communicatie, juridische meldingen (AVG/NIS2) en snelle isolatie van besmette systemen.',
        'Blijf alert op datadiefstal zonder versleuteling (afpersing met publicatie van gestolen documenten blijft toenemen).',
      ],
    };
  }

  if (kind === 'RANSOMWARE_CLAIM') {
    return {
      heading: 'Advies bij deze ransomwareclaim',
      impact:
        'Ook als een darkwebclaim nog niet bevestigd is, kan een lek bij een organisatie of toeleverancier risico geven op vervolgaanvallen, afpersing en gerichte phishing.',
      steps: [
        'Organisaties in dezelfde sector of keten: controleer leverancierskoppelingen, gedeelde VPN-/portaaltoegang en accounts op afwijkend gebruik.',
        'Zorg dat back-ups geïsoleerd en getest zijn en blokkeer eventueel bekende aanvalsindicatoren (IoC’s) op firewall en EDR.',
        'Wees voorzichtig met onverwachte facturen, contractverzoeken of e-mails uit naam van de genoemde organisatie tot er officiële duidelijkheid is.',
      ],
    };
  }

  if (kind === 'INFOSTEALER') {
    return {
      heading: 'Directe maatregelen tegen accountdiefstal',
      impact:
        'Infostealers stelen wachtwoorden én actieve sessiecookies uit browsers, waardoor aanvallers soms zonder wachtwoord of MFA kunnen inloggen.',
      steps: [
        'Trek per direct alle actieve sessiecookies, OAuth-tokens en VPN-/e-mailsessies van getroffen accounts in.',
        'Wijzig wachtwoorden pas nadat het besmette apparaat volledig is geschoond of opnieuw is geïnstalleerd.',
        'Activeer phishing-resistente MFA (FIDO2/passkeys) en controleer bedrijfsdomeinen op andere besmette apparaten.',
      ],
    };
  }

  if (kind === 'DATALEK') {
    const isBelgian = combinedLower.includes('belg') || combinedLower.includes('fod financi');
    return {
      heading: 'Wat kunt u doen bij dit datalek?',
      impact: isBelgian
        ? 'Gestolen namen, postcodes en rijksregisternummers maken het voor criminelen veel makkelijker om geloofwaardige phishingberichten namens de belastingdienst te versturen.'
        : 'Gelekte klant- en persoonsgegevens worden vaak gebruikt voor gerichte phishing, smishing of telefoonfraude (spoofing).',
      steps: [
        isBelgian
          ? 'Mensen met een Belgische relatie of aangifte: wees extra alert op e-mails, sms’jes of telefoontjes uit naam van FOD Financiën en klik nooit op betaal- of inloglinks.'
          : 'Waarschuw betrokken klanten en medewerkers actief voor gerichte spear-phishing, nep-facturen en spoofing-telefoontjes.',
        'Roteer wachtwoorden en API-sleutels van betrokken portalen en controleer auditlogs op ongeautoriseerde exports.',
        'Meld een datalek met persoonsgegevens binnen 72 uur bij de bevoegde privacytoezichthouder (in NL: Autoriteit Persoonsgegevens; in BE: Gegevensbeschermingsautoriteit).',
      ],
    };
  }

  if (kind === 'STORING_AANVAL') {
    const isGiftcard = combinedLower.includes('cadeaukaart') || combinedLower.includes('intersolve');
    const isBank = combinedLower.includes('bank') || combinedLower.includes('argenta');
    if (isGiftcard) {
      return {
        heading: 'Wat betekent dit voor gebruikers & winkels?',
        impact:
          'De uitval raakt een groot deel van de Nederlandse cadeaukaartmarkt juist in de drukke decembermaand, wat zowel consumenten als winkeliers treft.',
        steps: [
          'Houd rekening met vertragingen tot na de jaarwisseling en volg uitsluitend officiële statusupdates van Intersolve of de betreffende winkel.',
          'Wees extra alert op phishingberichten of nep-websites die beloven dat u uw cadeaukaart “nu direct” kunt omzetten of activeren.',
          'Bewaar aankoopbewijzen en kaartnummers veilig; deel deze nooit via e-mail of onbekende formulieren.',
        ],
      };
    }
    if (isBank) {
      return {
        heading: 'Wat kunnen klanten het beste doen?',
        impact:
          'Hoewel de publieke website tijdelijk offline is gehaald om de systemen te beschermen, blijven tegoeden en spaargeld volgens de bank veilig bereikbaar.',
        steps: [
          'Gebruik uitsluitend de officiële bank-app of typ het webadres zelf in — klik nooit op links in onverwachte berichten over “storingen” of “opnieuw inloggen”.',
          'Reageer niet op telefoontjes of sms’jes waarin zogenaamde bankmedewerkers om uw pincode, bevestigingscode of overboeking vragen.',
          'Controleer de officiële statuspagina of kanalen van de bank voor hersteltijden.',
        ],
      };
    }
    return {
      heading: 'Advies & beperking van schade',
      impact:
        'Een cyberaanval of verstoring kan dienstverlening langere tijd hinderen en wordt door criminelen vaak benut voor nepberichten.',
      steps: [
        'Isoleer getroffen systemen tijdelijk van het netwerk en schakel over op geteste, offline back-ups.',
        'Gebruik alleen officiële communicatiekanalen en wees alert op phishing die inspeelt op de storing.',
        'Schakel bij vitale diensten met NCSC-NL of de eigen Sector-CERT voor ondersteuning en opvolging.',
      ],
    };
  }

  if (kind === 'KWETSBAARHEID') {
    return {
      heading: 'Directe beveiligingsmaatregelen',
      impact:
        `Een bevestigde kwetsbaarheid${cves ? ` (${cves})` : ''} vormt een direct risico wanneer kwetsbare systemen vanaf het internet bereikbaar zijn.`,
      steps: [
        `Installeer zo snel mogelijk de officiële beveiligingsupdate of hotfix${cves ? ` voor ${cves}` : ''} volgens het advies van de leverancier of NCSC-NL.`,
        'Controleer logs van internet-facing VPN-, firewall- en webservers op onbekende logins, webshells of verdachte commando’s.',
        'Scherm beheerinterfaces af tot vertrouwde IP-adressen en verplicht MFA voor beheerders.',
      ],
    };
  }

  return {
    heading: 'Wat kunt u doen?',
    impact:
      'Een actuele beveiligingsmelding die aanleiding geeft om eigen systemen, toegangen en alertheid van medewerkers te controleren.',
    steps: [
      'Controleer of eigen systemen, leveranciers of domeinen overeenkomen met het beschreven risico.',
      'Houd authenticatie- en netwerklogs in de gaten op onbekende inloglocaties of grote downloads.',
      'Raadpleeg het gekoppelde brondossier voor de laatste stand van zaken en officiële updates.',
    ],
  };
}

export function buildStructuredThreatBrief(threat: ThreatItem): StructuredThreatBrief {
  const rawTitle = threat.title || '';
  const rawDesc = threat.description || '';

  const extractedPublisher = extractPublisherFromRaw(rawTitle, rawDesc);

  // Extract optional "(Origin: ...)" chain partner from ransomware.live titles
  const originPartnerMatch = stripHtmlAndEntities(rawTitle).match(/\(Origin:\s*([^)]+)\)/i);
  const originPartner = originPartnerMatch ? originPartnerMatch[1].trim() : undefined;

  let headline = stripHtmlAndEntities(rawTitle)
    .replace(/^\[(?:LIVE|NCSC-NL|CISA KEV|AIVD|MIVD|DATALEKT\.NL)[^\]]*\]\s*/i, '')
    .replace(/\s*\(Origin:\s*[^)]+\)\s*/gi, ' ')
    .replace(/\s[-–|]\s(De Telegraaf|Computable\.nl|Computable|NOS|NU\.nl|RTL Nieuws|AD\.nl|de Volkskrant|NRC|FD\.nl|Tweakers|Security\.NL|VRT NWS|De Standaard|HLN|De Tijd|BleepingComputer|The Register|Reuters|BNR)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Make ransomware.live headline read naturally in Dutch
  const rwTitleMatch = headline.match(/^([A-Za-z0-9_.-]+)\s+claimt\s+Nederlands\s+slachtoffer\s*:\s*(.+)$/i);
  if (rwTitleMatch) {
    headline = `Ransomwareclaim (${rwTitleMatch[1]}) tegen ${rwTitleMatch[2].trim()}`;
  }

  const cleanedDesc = cleanBoilerplate(rawDesc);
  const cat = classifyBriefCategory(threat, headline, cleanedDesc);
  const combinedLower = `${headline} ${cleanedDesc} ${threat.attackVector || ''}`.toLowerCase();

  // Determine clean source name
  let sourceLabel = extractedPublisher || '';
  if (!sourceLabel && threat.proofSampleUrl) {
    sourceLabel = buildReadableSourceLabel(threat.proofSampleUrl);
  }
  if (!sourceLabel) {
    sourceLabel = 'Bedreigingsmonitor.nl';
  }

  const attackEstMatch = rawDesc.match(/vermoedelijke aanvalsdatum:\s*(\d{4}-\d{2}-\d{2})/i);
  const attackEst = attackEstMatch ? attackEstMatch[1] : undefined;

  // Extract helpful timeline context when news is a follow-up on an earlier event
  let timelineContext: string | undefined;
  if (combinedLower.includes('in september') && (combinedLower.includes('aangehouden') || combinedLower.includes('opgepakt'))) {
    timelineContext = 'De aanhouding vond plaats in september 2026; het OM maakte dit nu in de rechtbank bekend.';
  } else if (combinedLower.includes('begin deze maand') && combinedLower.includes('gehackt')) {
    timelineContext = 'De oorspronkelijke hack vond begin december 2026 plaats; dit is een nieuwe update over het herstel.';
  } else if (cat.kind === 'RANSOMWARE_CLAIM') {
    timelineContext = 'Datum waarop de claim op het darkweb/ransomware.live werd opgemerkt (claim nog onbevestigd).';
  }

  // Build crisp, slightly detailed Dutch summary ("Wat is er gebeurd")
  const rwSummaryNl = extractEnglishRansomwareFactsNl(rawDesc, threat.targetVictim, threat.threatActor);
  const enArticleNl = !rwSummaryNl ? summarizeEnglishSecurityArticleNl(cleanedDesc, headline, threat, originPartner) : null;

  let wat = rwSummaryNl || enArticleNl || '';
  if (!wat) {
    // Avoid Google News RSS repeating only the title + source name with no body
    const descWithoutTitle = cleanedDesc
      .replace(headline, '')
      .replace(new RegExp(sourceLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '')
      .replace(/^[.,:;\-–\s]+/, '')
      .trim();

    if (descWithoutTitle.length < 35) {
      if (cat.kind === 'TREND' && combinedLower.includes('ransomware')) {
        wat = `${sourceLabel} analyseert een opvallende ontwikkeling in ransomware-aanvallen: het aantal slachtoffers blijft stijgen, terwijl steeds minder organisaties bereid of genoodzaakt zijn losgeld te betalen.`;
      } else if (combinedLower.includes('bank') && combinedLower.includes('uit de lucht')) {
        const bankMatch = headline.match(/bank\s+([A-Z][a-zA-Z0-9-]+)/i);
        const bankName = bankMatch ? bankMatch[1] : 'de getroffen bank';
        wat = `Bank ${bankName} heeft haar publieke website tijdelijk uit de lucht gehaald na een cyberaanval. Volgens het bericht blijven klanten wel toegang houden tot hun spaargeld.`;
      } else {
        wat = shortenToCrispReport(cleanedDesc || headline, 4200);
      }
    } else {
      wat = shortenToCrispReport(cleanedDesc, 4200);
    }
  }

  // Clean trailing broken quote or punctuation glitches
  wat = wat.replace(/\s+"[^"]{0,4}$/, '').trim();
  if (wat && !/[.!?…]$/.test(wat)) {
    wat = `${wat}.`;
  }

  const gemeld =
    threat.attackDate && threat.attackTime
      ? `${threat.attackDate} om ${threat.attackTime}`
      : threat.timestamp || 'Recent gemeld';

  const statusMap: Record<string, string> = {
    ACTIEF_LEK: 'Actief datalek / gepubliceerd',
    IN_BEHANDELING_NCSC: 'In onderzoek / actuele opvolging',
    IN_ONDERZOEK: 'Onderzoek loopt',
    VERHOOGD_RISICO: 'Verhoogd risico — extra alertheid vereist',
  };
  let status =
    statusMap[threat.leakStatus || ''] ||
    (threat.realtimeStatus === 'DATA_EXFILTRATIE_LIVE' ? 'Data-exfiltratie actief' : 'Actuele melding');
  if (cat.kind === 'STRAFZAAK') status = 'Lopende strafzaak (OM / Rechtbank)';
  if (cat.kind === 'TREND') status = 'Achtergrondanalyse / rapportage';
  if (cat.kind === 'RANSOMWARE_CLAIM') status = 'Darkwebclaim (nog niet bevestigd)';

  // Accurate sector + victim + actor + chain/authorities attribution (fixes Rotterdam court & Belgian tax false positives!)
  let sectorLabel = formatDutchSectorLabel(threat.targetSector);
  let slachtofferLabel = 'Getroffen organisatie / doelwit';
  let slachtoffer = stripHtmlAndEntities(threat.targetVictim || 'Nederlandse digitale infrastructuur')
    .replace(/\s*\(Nederlands Slachtoffer[^)]*\)/gi, '')
    .replace(/\s*\(Origin:\s*[^)]+\)/gi, '')
    .replace(/\s*\(Nederland\s*—[^)]*\)/gi, '')
    .trim();
  let locatie = threat.targetLocation || 'Nederland';
  let actorLabel = 'Dader / betrokken groep';
  let actor = stripHtmlAndEntities(threat.threatActor || 'Nog niet bevestigd');
  let herkomst = (threat.originCountry || 'Onbekend')
    .replace(/^Live Bron:\s*/i, 'Bron: ')
    .trim();
  let ketenOfInstanties: string | undefined;

  if (actor.toLowerCase().includes('actueel onderzoek (ncsc-nl')) {
    actor = 'Nog niet publiekelijk bevestigd';
  }

  if (combinedLower.includes('google-onderzoeker') || (combinedLower.includes('moordopdracht') && combinedLower.includes('shinyhunters'))) {
    sectorLabel = 'Justitie & Cybercrime';
    slachtofferLabel = 'Doelwit';
    slachtoffer = 'Beveiligingsonderzoeker (tot december werkzaam bij Google)';
    locatie = 'Rotterdam (rechtbank) / Internationaal';
    actorLabel = 'Verdachte & groep';
    actor = '24-jarige Nederlandse verdachte (Pepijn van der S., gelinkt aan ShinyHunters)';
    herkomst = 'Nederland';
    ketenOfInstanties = 'Openbaar Ministerie, Politie en rechtbank Rotterdam';
  } else if (combinedLower.includes('belgische belastingdienst') || combinedLower.includes('fod financi')) {
    sectorLabel = 'Overheid & Belastingen (BE)';
    slachtofferLabel = 'Getroffen organisatie & burgers';
    slachtoffer = 'FOD Financiën (Belgische belastingdienst) — ca. 600.000 mensen';
    locatie = 'België (ook relevant voor NL-grensarbeiders)';
    actorLabel = 'Dader / groep';
    actor = 'Onbekende cybercriminelen';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'Belgische autoriteiten / VRT NWS';
  } else if (combinedLower.includes('intersolve')) {
    sectorLabel = 'Financiële Sector & Betaalverkeer';
    slachtofferLabel = 'Getroffen organisatie & gebruikers';
    slachtoffer = 'Intersolve (systemen achter o.a. Bol-, HEMA- en VVV-cadeaukaarten)';
    locatie = 'Nederland';
    ketenOfInstanties = 'Consumenten en winkeliers die cadeaukaarten uitgeven of accepteren';
  } else if (combinedLower.includes('argenta')) {
    sectorLabel = 'Financiële Sector & Banken';
    slachtofferLabel = 'Getroffen organisatie';
    slachtoffer = 'Bank Argenta';
    locatie = 'België / Benelux';
  } else if (cat.kind === 'TREND') {
    sectorLabel = 'Cybercrime & Trendanalyse';
    slachtofferLabel = 'Onderwerp';
    slachtoffer = 'Bedrijven en organisaties (wereldwijd en Nederland)';
    actorLabel = 'Publicatie / bron';
    actor = `${sourceLabel} (onderzoeksartikel)`;
    herkomst = 'Nederland / Internationaal';
  } else if (cat.kind === 'RANSOMWARE_CLAIM' && originPartner) {
    if (combinedLower.includes('boskalis')) {
      sectorLabel = 'Haven, Maritiem & Logistiek';
      locatie = 'Papendrecht, Nederland';
    }
    slachtofferLabel = 'Genoemd doelwit';
    actorLabel = 'Ransomwaregroep';
    ketenOfInstanties = `Mogelijke herkomst via ketenpartner/dochter: ${originPartner}`;
  } else if (cat.kind === 'NCTV_DTN') {
    sectorLabel = 'Nationale Veiligheid (NCTV)';
    slachtofferLabel = 'Betreft';
    slachtoffer = 'Nederland (publieke veiligheid & maatschappelijke instellingen)';
    actorLabel = 'Beoordelende dienst';
    actor = 'NCTV (Nationaal Coördinator Terrorismebestrijding en Veiligheid)';
  } else if (
    threat.id === 'th-mivd-openbaar-jaarverslag-2025-samenvatting' ||
    (combinedLower.includes('mivd') && combinedLower.includes('jaarverslag 2025'))
  ) {
    sectorLabel = 'Defensie & Nationale Veiligheid (MIVD)';
    slachtofferLabel = 'Focusgebieden';
    slachtoffer = 'Overheid, Defensie, Noordzee, energie, telecom & hightech/halfgeleiders';
    locatie = 'Nederland & Noordzee';
    actorLabel = 'Genoemde statelijke actoren';
    actor = 'Rusland, China en Iran (bron: MIVD Jaarverslag 2025)';
    herkomst = 'Internationaal';
    ketenOfInstanties = 'MIVD, AIVD, Unit Veiligheidsonderzoeken (UVO) & Staten-Generaal (dossier 29.924)';
  } else if (threat.id === 'th-ncsc-nep-app-nfc-relay-carrefour-dec2026') {
    sectorLabel = 'Financiële Sector & Bankhelpdeskfraude';
    slachtofferLabel = 'Doelwit';
    slachtoffer = 'Nederlandse & Belgische bankklanten (Android-telefoons en fysieke bankpassen)';
    locatie = 'Nederland & België';
    actorLabel = 'Methode & aanval';
    actor = 'Malafide Android-app vermomd als NCSC (live NFC-relay + pincode)';
    herkomst = 'Onbekend (bankhelpdeskfraude)';
    ketenOfInstanties = 'Fraudehelpdesk, NCSC-NL, Security.NL en Jeroen Gui';
  } else if (threat.id === 'th-totalenergies-belgium-klantenzone-cyberaanval-dec2026') {
    sectorLabel = 'Energie & Nutsvoorzieningen (BE)';
    slachtofferLabel = 'Getroffen organisatie';
    slachtoffer = 'TotalEnergies Power & Gas Belgium (online klantenzone & mobiele app)';
    locatie = 'België (Benelux)';
    actorLabel = 'Dader / toegang';
    actor = 'Onbekend (ongeautoriseerde toegang, onderzoek loopt)';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'Belgische autoriteiten & privacytoezichthouder (gemeld door TotalEnergies)';
  } else if (threat.id === 'th-klm-schijvens-datalek-30000-dec2026') {
    sectorLabel = 'Transport & Luchtvaart (NL)';
    slachtofferLabel = 'Getroffen organisatie';
    slachtoffer = 'KLM & Transavia (via extern kledingbestelplatform Schijvens)';
    locatie = 'Nederland (Schiphol / landelijk)';
    actorLabel = 'Aanvalstype';
    actor = 'Onbekend (ketenaanval bij externe leverancier Schijvens)';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'Gemeld bij Autoriteit Persoonsgegevens (AP); ca. 30.000 medewerkers geïnformeerd';
  } else if (threat.id === 'th-proximus-website-logs-datalek-dec2026') {
    sectorLabel = 'Telecom & Internet (BE)';
    slachtofferLabel = 'Getroffen organisatie';
    slachtoffer = 'Proximus (technische logbestanden website)';
    locatie = 'België (Benelux)';
    actorLabel = 'Toegang / incident';
    actor = 'Onbekend (ongeautoriseerde toegang website-logbestanden)';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'Proximus / Belga';
  } else if (threat.id === 'th-whitearmor-lyondellbasell-dec2026') {
    sectorLabel = 'Chemie & Industrie (Rotterdam relevant)';
    slachtofferLabel = 'Geclaimd doelwit';
    slachtoffer = 'LyondellBasell (grote vestigingen in Rotterdam/Botlek)';
    locatie = 'Rotterdam & Internationaal';
    actorLabel = 'Ransomwaregroep';
    actor = 'Whitearmor (Rust-tooling, actief sinds okt 2026)';
    herkomst = 'Dark web syndicaat';
  } else if (threat.id === 'th-cisa-kev-catdv-zerodays-dec2026') {
    sectorLabel = 'Media & Enterprise Software (CISA KEV)';
    slachtofferLabel = 'Kwetsbaar product';
    slachtoffer = 'Quantum CatDV Server (versies ouder dan 10.8.1)';
    locatie = 'Wereldwijd / Europa';
    actorLabel = 'Exploitatie';
    actor = 'Actieve zero-day exploitatie (CVE-2026-156441 & CVE-2026-156442)';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'CISA KEV Catalogus & Quantum';
  } else if (threat.id === 'th-nl-banken-ayvens-nibc-bng-dec2026') {
    sectorLabel = 'Financiële Sector & Betaalverkeer (NL)';
    slachtofferLabel = 'Getroffen instellingen';
    slachtoffer = 'Ayvens Bank, NIBC & BNG Bank (systemen uit voorzorg offline)';
    locatie = 'Nederland (landelijk)';
    actorLabel = 'Status / oorzaak';
    actor = 'Verhoogde cyberactiviteit & beveiligingsincident (onderzoek loopt)';
    herkomst = 'Onbekend';
    ketenOfInstanties = 'DNB, Nederlandse gemeenten (o.a. Oss en Raalte) & MOB';
  } else if (threat.id === 'th-ecb-verdubbeling-banken-canada-cashrun-dec2026') {
    sectorLabel = 'Financiële Sector & Toezicht (EU / Canada)';
    slachtofferLabel = 'Getroffen sector';
    slachtoffer = 'Europese banken (90 cyberincidenten in 2026) & betalingsverkeer Canada';
    locatie = 'Europese Unie & Canada';
    actorLabel = 'Oorzaak / dreiging';
    actor = 'AI-versnelde aanvallen & IT-leveranciers (~40% via derden)';
    herkomst = 'Meerdere actoren / wereldwijd';
    ketenOfInstanties = 'ECB Banking Supervision, DNB, Bank of Canada & CDIC';
  } else if (threat.id === 'th-ubeeo-shinyhunters-odido-politie-jan2027') {
    sectorLabel = 'Overheid, Telecom & Ketenaanval (NL)';
    slachtofferLabel = 'Getroffen platform & klanten';
    slachtoffer = 'Ubeeo (o.a. Odido, Politie, NS, Efteling, Erasmus MC, Universiteit Utrecht)';
    locatie = 'Nederland (landelijk)';
    actorLabel = 'Afpersingsgroep';
    actor = 'ShinyHunters (losgeld geëist onder dreiging publicatie)';
    herkomst = 'Dark web syndicaat';
    ketenOfInstanties = 'Autoriteit Persoonsgegevens (AP) & opsporingsonderzoek Politie';
  } else if (threat.id === 'th-aivd-pqc-migratie-ai-jan2027') {
    sectorLabel = 'Cryptografie & Nationale Veiligheid (AIVD / NBV)';
    slachtofferLabel = 'Doelgroep / urgent';
    slachtoffer = 'Overheden, vitale sectoren & bedrijven met langdurig vertrouwelijke data';
    locatie = 'Nederland (landelijk)';
    actorLabel = 'Dreiging';
    actor = 'Store now, decrypt later & AI-versnelling (RSA / ECC)';
    herkomst = 'Statelijke actoren (preventieve oproep)';
    ketenOfInstanties = 'AIVD, NBV, TNO, CWI & NCSC-NL';
  }

  const solutionBundle = buildActionableSolutionsByCategory(cat.kind, threat, combinedLower);

  // Build non-vague, clickable links with descriptive labels
  const seenUrls = new Set<string>();
  const links: ThreatBriefLink[] = [];
  const pushLink = (url: string, label?: string) => {
    const trimmed = url.trim().replace(/[).,;]+$/, '');
    if (!/^https?:\/\//i.test(trimmed) || seenUrls.has(trimmed)) return;
    seenUrls.add(trimmed);
    links.push({
      label: buildReadableSourceLabel(trimmed, label),
      url: trimmed,
      domain: getDomainFromUrl(trimmed),
    });
  };

  if (threat.proofSampleUrl) {
    pushLink(threat.proofSampleUrl, extractedPublisher || undefined);
  }

  if (Array.isArray(threat.verificationSources)) {
    for (const src of threat.verificationSources) {
      const matches = (src.evidenceSummary || '').match(/https?:\/\/[^\s)<>"]+/gi) || [];
      for (const m of matches) {
        if (links.length >= 4) break;
        pushLink(m, extractedPublisher || src.sourceName);
      }
    }
  }

  pushLink('https://bedreigingsmonitor.nl', 'Live Dossier: Bedreigingsmonitor.nl');

  const iocsSummary: Array<{ label: string; value: string }> = [];
  if (threat.iocs?.cves && threat.iocs.cves.length > 0) {
    iocsSummary.push({ label: 'CVE', value: threat.iocs.cves.join(', ') });
  }
  if (threat.mitreTechniques && threat.mitreTechniques.length > 0) {
    iocsSummary.push({ label: 'MITRE ATT&CK', value: threat.mitreTechniques.slice(0, 4).join(', ') });
  }
  if (threat.darkwebOnionSite) {
    iocsSummary.push({ label: 'Darkweb / Leksite', value: threat.darkwebOnionSite });
  }
  if (threat.iocs?.ips && threat.iocs.ips.length > 0) {
    iocsSummary.push({ label: 'IP / Bron', value: threat.iocs.ips.slice(0, 3).join(', ') });
  }

  return {
    headline,
    sectorLabel,
    categoryLabel: cat.label,
    categoryTone: cat.tone,
    sourceLabel,
    wat,
    wanneer: {
      gemeld,
      aanvalDatum: attackEst,
      context: timelineContext,
      status,
    },
    wie: {
      slachtofferLabel,
      slachtoffer,
      locatie,
      actorLabel,
      actor,
      herkomst,
      ketenOfInstanties,
    },
    impact: solutionBundle.impact,
    solutionHeading: solutionBundle.heading,
    oplossing: solutionBundle.steps,
    links,
    iocsSummary,
  };
}

export interface CtiAnalysisInput {
  threat?: ThreatItem | null;
  threatName?: string;
  threatActor?: string;
  origin?: string;
  targetSector?: string;
  targetVictim?: string;
  targetLocation?: string;
  timestamp?: string;
  attackVector?: string;
  mitreTechniques?: string[];
  iocs?: ThreatItem['iocs'];
  dataVolume?: string;
  ransomDemanded?: string;
  description?: string;
  userPrompt?: string;
}

function getSpecialDossierAnalysis(combinedLower: string, titleLabel: string, hasUserQuestion: boolean): string | null {
  const q = combinedLower;

  if (
    q.includes('aivd') ||
    q.includes('laundry bear') ||
    q.includes('void blizzard') ||
    q.includes('simone smit') ||
    q.includes('akerboom') ||
    q.includes('harvest now') ||
    q.includes('kwantum') ||
    q.includes('quantum') ||
    q.includes('edge device') ||
    q.includes('kroonjuwel')
  ) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}AIVD & NBV Inlichtingendossier 2026 (Simone Smit / Erik Akerboom)`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **Laundry Bear (Void Blizzard) & Politie-Hack:** De AIVD en MIVD onthulden dat de Russische staatsgroep **Laundry Bear** achter de inbraak bij de Nederlandse Nationale Politie zat (~65.000 werkgerelateerde contactgegevens buitgemaakt). De groep gebruikt *Pass-the-Cookie* (gestolen sessiecookies uit infostealers om MFA te omzeilen), *password spraying* en kwetsbaarheden in Microsoft Exchange en Zimbra.',
      '* **Chinese AI-Aanvallen op Edge Devices:** AIVD en MIVD waarschuwen dat Chinese staatshackers AI inzetten om razendsnel zero-days te vinden in firewalls, VPN-gateways en routers, naast economische spionage op Nederlandse chip- en kwantumtechnologie (ASML/NXP, TU Delft, TNO).',
      '* **Kwantumdreiging ("Harvest Now, Decrypt Later"):** Het AIVD-NBV waarschuwt dat versleuteld Nederlands verkeer nu al wordt opgeslagen om later met een kwantumcomputer te ontsleutelen.',
      '',
      '#### 2. Concrete Oplossing & Directe Maatregelen',
      '1. **Dicht sessie-overname (Pass-the-Cookie):** Dwing apparaatgebonden `FIDO2/WebAuthn` en `Token Binding / Conditional Access` af en beperk exportrechten op het volledige bedrijfsadresboek (GAL).',
      '2. **Hardening Edge Devices:** Segmenteer VPN- en firewall-beheerpoorten weg van het publieke internet en controleer direct op onbekende accounts of aangepaste configuraties.',
      '3. **Post-Quantum Migratie:** Start met migratie naar `Post-Quantum Cryptografie (ML-KEM / ML-DSA)` voor langdurig vertrouwelijke data.',
    ].join('\n');
  }

  if (q.includes('kushner') || q.includes('princes and thieves') || q.includes('matthew cole') || q.includes('abu dhabi') || q.includes('mirroring')) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}MIVD & JSCU Counter-Intelligence Dossier (${titleLabel})`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **MIVD Counter-Hack via Russische GRU:** Nadat de Russische GRU de iPhone X van Witte Huis-adviseur Jared Kushner had geïnfecteerd, wisten Nederlandse en Britse diensten een betrokken GRU-hacker in het VK om te draaien tot informant.',
      '* **Reverse-Engineering door JSCU:** Hackers van de MIVD (*Joint Sigint Cyber Unit*) reverse-engineerden de gebruikte iOS zero-day op een Russische C2-server en keken via *live screen mirroring* mee op Kushners toestel (o.a. bij inloggen op een rekening van circa $750 miljoen bij First Abu Dhabi Bank).',
      '* **Toezicht:** Het Ministerie van Defensie doet publiekelijk geen uitspraken over werkwijze en bronnen; verantwoording loopt vertrouwelijk via de Commissie-Stiekem (CIVD) en de CTIVD.',
      '',
      '#### 2. Concrete Oplossing & Beveiligingsadvies',
      '1. **Mobiele Zero-Day Mitigatie:** Schakel bij bestuurders en diplomaten `iOS Lockdown Mode (Isolatiemodus)` in en herstart smartphones dagelijks om niet-persistente geheugen-implants te wissen.',
      '2. **Gerubriceerde Communicatie:** Gebruik voor gevoelige staats- of bedrijfsinformatie uitsluitend door AIVD/NBV gecertificeerde crypto-telefoons in plaats van reguliere smartphones.',
    ].join('\n');
  }

  if (q.includes('reesink') || q.includes('camera') || q.includes('coathanger') || q.includes('signal') || q.includes('whatsapp') || q.includes('noordzee')) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}MIVD & AIVD Operationeel Advies 2026 (Viceadmiraal Peter Reesink)`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **AI-Spionage via IP-Camera’s:** Russische staatshackers kraken internet-gekoppelde beveiligings- en verkeerscamera’s langs Nederlandse havens, spoorlijnen en kazernes om met AI-beeldherkenning militaire transporten voor Oekraïne te volgen.',
      '* **Signal & WhatsApp Kapingen:** Via nep-*"Signal Support"* accounts en QR-koppelingen (*Gekoppelde Apparaten*) lezen aanvallers ongemerkt mee in groepschats van militairen en ambtenaren.',
      '* **Chinese COATHANGER & Noordzee-Sabotage:** MIVD ontdekte de persistente FortiGate-implant `COATHANGER` (`CVE-2022-42475`) en waarschuwt voor Russische sabotagevoorbereidingen nabij onderzeese kabels en pijpleidingen.',
      '',
      '#### 2. Concrete Oplossing & Directe Maatregelen',
      '1. **IP-Camera’s isoleren:** Haal camera’s van het publieke internet (achter VPN/VLAN), zet `UPnP` en `RTSP/ONVIF` (poort `554`/`8000`) dicht en wijzig standaardwachtwoorden.',
      '2. **Chat-sessies opschonen:** Controleer in Signal en WhatsApp direct *Instellingen → Gekoppelde Apparaten*, verwijder onbekende sessies en activeer registratievergrendeling (PIN).',
      '3. **FortiGate Forensische Check:** Controleer Fortinet-firewalls op sporen van `COATHANGER`; omdat de rootkit updates overleeft, is bij infectie volledige herinstallatie of vervanging nodig.',
    ].join('\n');
  }

  if (q.includes('php2shell') || q.includes('109618') || q.includes('109619') || (q.includes('php') && (q.includes('worker') || q.includes('fpm') || q.includes('ram')))) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}NCSC-NL Technische Analyse — PHP2Shell (CVE-2026-109618 & CVE-2026-109619)`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **Actief Misbruik (CVSS 9.2):** NCSC-NL bevestigt de eerste succesvolle inbraken via de gecombineerde kwetsbaarheden `CVE-2026-109618` (Out-of-Memory corruptie bij grote `multipart/form-data` uploads) en `CVE-2026-109619` (*Stale Global State* op PHP-workers).',
      '* **RAM-Diefstal zonder Inlog:** Door vervuilde geheugenstatus in een PHP-worker kan een volgend verzoek wachtwoorden, API-sleutels en sessietokens rechtstreeks uit het server-RAM uitlezen en code uitvoeren (RCE).',
      '',
      '#### 2. Verplichte Oplossing & Actiepunten',
      '1. **Update direct** naar `PHP 8.5.12`, `PHP 8.4.27`, `PHP 8.3.36` of `PHP 8.2.35` (workarounds zijn niet waterdicht).',
      '2. **HERSTART alle PHP-FPM / PHP-workers:** Voer verplicht `systemctl restart php-fpm` (of webserver-herstart) uit, anders blijft zowel de kwetsbare code als de vervuilde *stale state* in het RAM actief.',
      '3. **End-of-Life PHP 5.4 t/m 8.1:** Upgrade direct naar een ondersteunde versie of haal verouderde PHP-endpoints offline.',
      '4. **Roteer geheimen:** Vervang direct databasewachtwoorden, `APP_KEY`/`JWT_SECRET` en API-sleutels als een kwetsbare server publiek bereikbaar was.',
    ].join('\n');
  }

  if (q.includes('pepijn') || q.includes('umbreon') || q.includes('shinyhunters') || q.includes('shinywire')) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}Dossier Pepijn van der Stap ("Umbreon") & ShinyHunters`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **Arrestatie & Schaal:** De 24-jarige Nederlander Pepijn van der Stap (`Umbreon`) werd door de Nederlandse politie (THTC) en de FBI aangehouden als vermeend kopstuk van **ShinyHunters** (ruim 140 getroffen organisaties, $70+ miljoen schade).',
      '* **Signal-bewijs & Shinywire:** Bij de inval stond zijn Signal-account open, waaruit samenwerking bleek tussen ShinyHunters en Noord-Amerikaanse ransomware-onderhandelaars rond de afpersingssite **Shinywire**.',
      '',
      '#### 2. Concrete Oplossing & SaaS-Bescherming',
      '1. **Verhard SaaS- & Cloud-omgevingen:** Beveilig `Snowflake`, `Salesforce` en `Okta/Entra SSO` met verplichte `FIDO2` passkeys en IP-allowlisting.',
      '2. **Blokkeer OAuth & Vishing:** Schakel vrije OAuth-app koppelingen uit en verifieer telefonische wachtwoord- of MFA-resets bij de servicedesk via strikte terugbelprocedures.',
    ].join('\n');
  }

  if (q.includes('philips') || q.includes('windchill') || q.includes('flexplm') || q.includes('12569')) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}Dark Web Dossier — Koninklijke Philips N.V. (Cl0p / CVE-2026-12569)`,
      '',
      '#### 1. Wat is er gebeurd?',
      '* **13,5 GB Publicatie:** Afpersingsgroep **Cl0p** publiceerde 13,5 GB aan gestolen Philips-bestanden via exploitatie van `CVE-2026-12569` in **PTC Windchill / FlexPLM**.',
      '* **Inhoud & Scope:** Het lek bevat bouwtekeningen en interne IT-documentatie van één geïsoleerde enterprise PLM-server; ziekenhuisnetwerken, actieve MRI-scanners en patiëntendossiers (EPD) zijn **niet** getroffen.',
      '',
      '#### 2. Concrete Oplossing & Directe Maatregelen',
      '1. **Patch direct:** Werk `PTC Windchill` en `FlexPLM` bij tegen `CVE-2026-12569` en haal PLM/CAD-portalen van het publieke internet.',
      '2. **Spear-phishing bewustzijn:** Waarschuw IT- en biomedische teams voor gerichte phishing op basis van gelekte infrastructuurschema’s.',
    ].join('\n');
  }

  if (
    q.includes('dreigingsbeeld terrorisme') ||
    q.includes('dtn') ||
    q.includes('geweldsintenties') ||
    q.includes('terrorism as a service') ||
    q.includes('jihadisme') ||
    q.includes('nihilistisch') ||
    q.includes('marc kuipers')
  ) {
    return [
      `### ${hasUserQuestion ? 'Direct Antwoord: ' : ''}NCTV Dreigingsbeeld Terrorisme Nederland — December 2026 (Niveau 4/5)`,
      '',
      '#### 1. Wat is er gebeurd & Kernbevindingen (18 december 2026)',
      '* **Dreigingsniveau 4 (Substantieel):** De NCTV handhaaft het dreigingsniveau op **4 van 5**: er bestaat een **reële kans op een terroristische aanslag door aanhoudende geweldsintenties**.',
      '* **Jihadisme blijft grootste factor:** Circa `500` personen in de jihadistische beweging in Nederland; gedecentraliseerde ISIS-netwerken inspireren en activeren eenlingen en lokale groepjes.',
      '* **Online radicalisering van jongeren:** Via sociale media, besloten chatgroepen en gamingplatformen komen jongeren snel in aanraking met gewelddadige content en subculturen zoals *de Com* en de *True Crime Community* (nihilistisch extremisme; recente aanhoudingen in NL).',
      '* **Terrorism as a Service (TaaS):** Pro-Iraanse groepen en statelijke actoren besteden online het ronselen en uitvoeren van aanslagen uit aan derden (zoals onderzocht rond de aanval op de Rotterdamse synagoge).',
      '* **Overige richtingen:** Enkele honderden Nederlanders zijn actief in rechts-terroristische online milieus (intimidatie rond asiel/migratie), en enkele tientallen anti-institutionele extremisten zijn geweldsbereid.',
      '',
      '#### 2. Concrete Oplossing & Directe Maatregelen',
      '1. **Vroegsignalering bij jongeren & online netwerken:** Betrek ouders, onderwijs, jongerenwerk en online platformen bij het herkennen van snelle, vaak verborgen online radicalisering.',
      '2. **Waakzaamheid bij vitale & maatschappelijke objecten:** Verhoog fysieke beveiliging en toegangsmonitoring rond publieke gebouwen, gebedshuizen en evenementen vanwege het TaaS-risico.',
      '3. **Direct melden & opvolgen:** Geef verdachte geweldsintenties of ronseling onverwijld door aan Politie (`0900-8844` / `112`), Meld Misdaad Anoniem (`0800-7000`) of de NCTV/AIVD.',
    ].join('\n');
  }

  return null;
}

export function buildCleanCtiAnalysis(input: CtiAnalysisInput): string {
  const userPrompt = (input.userPrompt || '').trim();
  const baseThreat: ThreatItem = input.threat || {
    id: 'analysis-context',
    title: input.threatName || 'Cyberdreigingsdossier',
    threatActor: input.threatActor || 'Onbekende dreigingsactor',
    threatActorType: 'RANSOMWARE_CARTEL',
    origin: 'ONBEKEND',
    originCountry: input.origin || 'Onbekend',
    originFlag: '',
    targetVictim: input.targetVictim || input.targetSector || 'Nederlandse organisatie / keten',
    targetSector: (input.targetSector as VitalSectorNL) || 'TELECOM_EN_INTERNET',
    targetLocation: input.targetLocation || 'Nederland',
    isDutchVitalInfra: true,
    severity: 'HOOG',
    notificationTier: 'TIER_1_NL_VITAAL',
    timestamp: input.timestamp || 'Recent gemeld',
    attackVector: input.attackVector || 'Exploitatie of ongeautoriseerde toegang',
    mitreTechniques: input.mitreTechniques || [],
    description: input.description || input.threatName || 'Actuele melding uit dreigingsfeed.',
    leakStatus: 'IN_BEHANDELING_NCSC',
    verifiedByCsirt: true,
    verificationSources: [],
    verificationConfidenceScore: 90,
    dataVolume: input.dataVolume,
    ransomDemanded: input.ransomDemanded,
    iocs: input.iocs,
  };

  const brief = buildStructuredThreatBrief(baseThreat);

  // Check special curated intelligence dossiers when user asks about one or opens that specific dossier
  const specialScopeText = userPrompt
    ? userPrompt.toLowerCase()
    : `${brief.headline} ${baseThreat.threatActor} ${baseThreat.attackVector} ${baseThreat.description}`.toLowerCase();

  const specialMatch = getSpecialDossierAnalysis(specialScopeText, brief.headline, Boolean(userPrompt));
  if (specialMatch) {
    return specialMatch;
  }

  const cves = baseThreat.iocs?.cves?.length ? baseThreat.iocs.cves.join(', ') : '';
  const ips = baseThreat.iocs?.ips?.length ? baseThreat.iocs.ips.join(', ') : '';
  const sha256 = baseThreat.iocs?.sha256?.length ? baseThreat.iocs.sha256.join(', ') : '';
  const mitre = baseThreat.mitreTechniques?.length ? baseThreat.mitreTechniques.join(', ') : '';

  // If the user asked a specific follow-up question, answer ONLY that question clearly without repeating the whole report
  if (userPrompt) {
    const qLower = userPrompt.toLowerCase();

    if (qLower.includes('ioc') || qLower.includes('log') || qLower.includes('detect') || qLower.includes('control')) {
      return [
        `### Gerichte Log- & IoC-Controle: ${brief.wie.slachtoffer}`,
        '',
        '#### 1. Technische Indicatoren om te Controleren',
        cves ? `* **Kwetsbaarheden (CVE):** \`${cves}\`` : `* **Aanvalspad:** Controleer systemen blootgesteld aan \`${baseThreat.attackVector}\``,
        ips ? `* **Netwerk-IoC's (IP/C2):** \`${ips}\`` : '* **Netwerksporen:** Controleer firewall- en proxylogs op ongebruikelijke uitgaande verbindingen of grote data-exports.',
        sha256 ? `* **Bestandshashes (SHA-256):** \`${sha256}\`` : '',
        mitre ? `* **MITRE ATT&CK Technieken:** \`${mitre}\`` : '',
        '',
        '#### 2. Waar u Direct in Logs op Moet Zoeken',
        `1. **Authenticatie & Sessies:** Zoek naar afwijkende aanmeldingen, nieuwe API-sleutels of OAuth-koppelingen rond \`${brief.wanneer.aanvalDatum || brief.wanneer.gemeld}\`.`,
        `2. **Activiteit van ${brief.wie.actor}:** Controleer EDR- en SIEM-meldingen op laterale beweging en ongeautoriseerde exports richting onbekende domeinen.`,
      ]
        .filter(Boolean)
        .join('\n');
    }

    if (qLower.includes('gevolg') || qLower.includes('meldplicht') || qLower.includes('nis2') || qLower.includes('avg') || qLower.includes('impact')) {
      return [
        `### Gevolgen & Meldplichten: ${brief.wie.slachtoffer}`,
        '',
        '#### 1. Operationele & Juridische Impact',
        `* **Kernrisico:** ${brief.wat}`,
        `* **Betrokken Sector:** ${brief.sectorLabel} (${brief.wie.locatie})`,
        baseThreat.dataVolume ? `* **Omvang / Claim:** \`${baseThreat.dataVolume}\`` : '',
        '',
        '#### 2. Verplichte Meldstappen (NL / EU)',
        '1. **Autoriteit Persoonsgegevens (AVG):** Meld bij (vermoedelijke) blootstelling van persoonsgegevens binnen **72 uur** en informeer betrokkenen bij hoog risico op phishing of identiteitsfraude.',
        '2. **NCSC-NL / Sector-CERT (NIS2):** Dien voor essentiële of vitale entiteiten binnen **24 uur** een vroege waarschuwing in, gevolgd door een inhoudelijke melding binnen **72 uur**.',
        `3. **Directe Beperking:** ${brief.oplossing[0]}`,
      ]
        .filter(Boolean)
        .join('\n');
    }

    if (qLower.includes('maatregel') || qLower.includes('oplossing') || qLower.includes('stop') || qLower.includes('verhelpen') || qLower.includes('doen')) {
      return [
        `### Concrete Oplossing & Mitigaties: ${brief.headline}`,
        '',
        '#### Directe Acties Tegen Deze Aanvalsvector',
        `* **Aanvalsvector:** \`${baseThreat.attackVector}\`${cves ? ` (${cves})` : ''}`,
        '',
        ...brief.oplossing.map((step, idx) => `${idx + 1}. ${step}`),
      ].join('\n');
    }

    // General focused response to any other custom question (zero duplicate dossier dump)
    return [
      `### Analyse op Vraag: "${userPrompt}"`,
      '',
      '#### Dossiercontext in het Kort',
      `* **Incident:** ${brief.wat}`,
      `* **Actor & Vector:** **${brief.wie.actor}** via \`${baseThreat.attackVector}\` (${brief.wanneer.gemeld})`,
      cves || ips ? `* **Indicatoren:** ${[cves, ips].filter(Boolean).join(' · ')}` : '',
      '',
      '#### Aanbevolen Vervolgstappen',
      ...brief.oplossing.map((step, idx) => `${idx + 1}. ${step}`),
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Default full dossier analysis (4 distinct, non-overlapping sections — zero repetition!)
  const techLines: string[] = [];
  if (cves) techLines.push(`* **CVE-nummers:** \`${cves}\``);
  if (mitre) techLines.push(`* **MITRE ATT&CK:** \`${mitre}\``);
  if (ips) techLines.push(`* **Netwerk-IoC's:** \`${ips}\``);
  if (sha256) techLines.push(`* **Malware Hashes:** \`${sha256}\``);
  if (baseThreat.dataVolume) techLines.push(`* **Datavolume / Omvang:** ${baseThreat.dataVolume}`);
  if (baseThreat.ransomDemanded) techLines.push(`* **Afpersing / Eis:** ${baseThreat.ransomDemanded}`);
  if (baseThreat.darkwebOnionSite) techLines.push(`* **Lekplatform / Bron:** \`${baseThreat.darkwebOnionSite}\``);

  const sections = [
    `### ${brief.headline}`,
    '',
    '#### 1. Wat is er gebeurd?',
    brief.wat,
    '',
    '#### 2. Wanneer, Wie & Aanvalsvector',
    `* **Gemeld / Status:** ${brief.wanneer.gemeld}${brief.wanneer.aanvalDatum ? ` (vermoedelijke aanvalsdatum: ${brief.wanneer.aanvalDatum})` : ''} — *${brief.wanneer.status}*`,
    `* **Slachtoffer & Sector:** **${brief.wie.slachtoffer}** (${brief.wie.locatie} · ${brief.sectorLabel})`,
    `* **Dreigingsactor:** **${brief.wie.actor}** (${brief.wie.herkomst})`,
    `* **Aanvalsvector:** \`${baseThreat.attackVector || 'In onderzoek'}\``,
  ];

  if (techLines.length > 0) {
    sections.push('', '#### 3. Technische Indicatoren & Impact', ...techLines);
  }

  sections.push(
    '',
    `#### ${techLines.length > 0 ? '4' : '3'}. Concrete Oplossing & Directe Maatregelen`,
    ...brief.oplossing.map((step, idx) => `${idx + 1}. ${step}`)
  );

  return sections.join('\n');
}
