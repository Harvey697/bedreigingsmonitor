import type { ThreatItem, VitalSectorNL } from '../types/threat.ts';

export interface ThreatBriefLink {
  label: string;
  url: string;
  domain: string;
}

export interface StructuredThreatBrief {
  headline: string;
  sectorLabel: string;
  wat: string;
  wanneer: {
    gemeld: string;
    aanvalDatum?: string;
    status: string;
  };
  wie: {
    slachtoffer: string;
    locatie: string;
    actor: string;
    herkomst: string;
  };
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

function cleanBoilerplate(text: string): string {
  return (text || '')
    .replace(/\s*—\s*\[Automatisch ingelezen uit[^\]]*\]\.?/gi, '')
    .replace(/\s*\[Automatisch ingelezen uit[^\]]*\]\.?/gi, '')
    .replace(/\s*\[Gescrapete primaire bronnen:[^\]]*\]\.?/gi, '')
    .replace(/\s*\(vermoedelijke aanvalsdatum:\s*\d{4}-\d{2}-\d{2}\)/gi, '')
    .replace(/^(Actuele melding rechtstreeks ingelezen uit [^:]+:\s*)/i, '')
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
  if (domain.includes('ransomware.live')) return 'Ransomware.live Darkweb Dossier';
  if (domain.includes('nctv.nl') && url.includes('/documenten/')) return 'NCTV DTN Rapport December 2026 (PDF)';
  if (domain.includes('nctv.nl') && url.includes('/onderwerpen/d/dtn')) return 'NCTV Actueel Dreigingsniveau (DTN)';
  if (domain.includes('nctv.nl')) return 'Officieel NCTV Nieuwsbericht (nctv.nl)';
  if (domain.includes('rijksoverheid.nl')) return 'Rijksoverheid Publicatie';
  if (domain.includes('ncsc.nl')) return 'Officieel NCSC-NL Beveiligingsadvies';
  if (domain.includes('security.nl')) return 'Security.NL Bericht & Bronnen';
  if (domain.includes('computable.nl')) return 'Computable.nl Security Artikel';
  if (domain.includes('divd.nl')) return 'DIVD CSIRT Advisory';
  if (domain.includes('nos.nl')) return 'NOS Nieuwsbericht';
  if (domain.includes('infostealers.com') || domain.includes('hudsonrock.com')) {
    return 'Hudson Rock / InfoStealers Rapport';
  }
  if (domain.includes('darkwebinformer.com')) return '@DarkWebInformer Melding';
  if (domain.includes('cert.europa.eu')) return 'CERT-EU Security Advisory';
  if (domain.includes('theregister.com')) return 'The Register Security';
  if (domain.includes('krebsonsecurity.com')) return 'KrebsOnSecurity Analyse';
  if (domain.includes('bleepingcomputer.com')) return 'BleepingComputer Dossier';
  if (domain.includes('cisa.gov')) return 'CISA KEV Zero-Day Catalogus';
  if (domain.includes('tweakers.net')) return 'Tweakers Nieuwsbericht';
  if (domain.includes('bedreigingsmonitor.nl')) return 'Live Dossier op Bedreigingsmonitor.nl';
  if (fallbackName && fallbackName.length <= 45) return `${fallbackName} (${domain})`;
  return `Bronrapport (${domain})`;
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

function summarizeEnglishSecurityArticleNl(rawDesc: string, headline: string, threat: ThreatItem): string | null {
  const dutchSignals = /\b(het|een|van|voor|door|bij|zijn|worden|heeft|hebben|op|met|naar|uit|over|datalek|kwetsbaarheid|verholpen|aanval|storing)\b/i;
  if (dutchSignals.test(rawDesc)) {
    return null; // Tekst is al Nederlands
  }

  const lower = `${headline} ${rawDesc}`.toLowerCase();
  const cves = threat.iocs?.cves && threat.iocs.cves.length > 0 ? threat.iocs.cves.join(', ') : '';

  if (lower.includes('nemesiis') || lower.includes('infostealer')) {
    return `Dreigingsonderzoek van Hudson Rock wijst op actieve inzet van infostealer-malware en gestolen inloggegevens (${threat.targetVictim}). ${
      rawDesc.length > 40 ? `Kernbevinding: ${rawDesc.slice(0, 260).trim()}${rawDesc.length > 260 ? '...' : ''}` : ''
    }`;
  }

  if (lower.includes('flaw') || lower.includes('vulnerability') || lower.includes('zero-day') || cves) {
    return `Er is een ernstige kwetsbaarheid${cves ? ` (${cves})` : ''} gemeld die actief wordt misbruikt of direct gepatcht moet worden. ${
      rawDesc.slice(0, 250).trim()
    }${rawDesc.length > 250 ? '...' : ''}`;
  }

  if (lower.includes('breach') || lower.includes('leak') || lower.includes('hackers')) {
    return `Internationale beveiligingsbronnen melden een datalek of hackincident bij ${threat.targetVictim}. ${
      rawDesc.slice(0, 250).trim()
    }${rawDesc.length > 250 ? '...' : ''}`;
  }

  return null;
}

function shortenToCrispReport(text: string, maxChars = 420): string {
  const cleaned = cleanBoilerplate(text);
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars);
  const lastPeriod = sliced.lastIndexOf('.');
  if (lastPeriod > maxChars * 0.55) {
    return sliced.slice(0, lastPeriod + 1);
  }
  return `${sliced.trim()}...`;
}

function buildActionableSolutions(threat: ThreatItem, combinedLower: string): string[] {
  const cves = threat.iocs?.cves?.length ? threat.iocs.cves.join(', ') : '';

  if (
    combinedLower.includes('infostealer') ||
    combinedLower.includes('hudson rock') ||
    combinedLower.includes('nemesiis') ||
    combinedLower.includes('stolen credentials')
  ) {
    return [
      'Trek per direct alle actieve sessiecookies, OAuth-tokens en VPN/OWA-sessies van getroffen accounts in.',
      'Laat wachtwoorden pas wijzigen nadat het besmette eindapparaat volledig is geschoond of opnieuw is geïnstalleerd.',
      'Activeer phishing-resistente MFA (FIDO2/hardware token) en controleer domeinen op extra stealer-infecties.',
    ];
  }

  if (
    combinedLower.includes('kwetsbaarheid') ||
    combinedLower.includes('verholpen') ||
    combinedLower.includes('cve-') ||
    combinedLower.includes('zero-day') ||
    combinedLower.includes('0-day') ||
    combinedLower.includes('ncsc-20') ||
    combinedLower.includes('patch') ||
    combinedLower.includes('flaw')
  ) {
    return [
      `Installeer direct de uitgebrachte beveiligingsupdate of hotfix${cves ? ` voor ${cves}` : ''} conform het NCSC-NL advies.`,
      'Controleer logs van internet-facing VPN-, firewall- en webservers op onbekende logins, webshells of misbruik-IoC’s.',
      'Scherm beheerinterfaces (admin/management) af tot vertrouwde IP-ranges met verplichte MFA.',
    ];
  }

  if (
    combinedLower.includes('hubspot') ||
    combinedLower.includes('crm') ||
    combinedLower.includes('datalek') ||
    combinedLower.includes('data breach') ||
    combinedLower.includes('data extortion') ||
    combinedLower.includes('leaked') ||
    combinedLower.includes('klanten') ||
    combinedLower.includes('persoonsgegevens') ||
    combinedLower.includes('patiënt') ||
    threat.id.includes('rwnl')
  ) {
    return [
      'Roteer direct wachtwoorden, API-sleutels en CRM-/portaaltoegang voor beheerders en controleer auditlogs op ongeautoriseerde exports.',
      'Waarschuw betrokken gebruikers, klanten en medewerkers actief voor gerichte spear-phishing, smishing en telefoonfraude met gelekte gegevens.',
      'Meld het incident (indien nog niet verricht) binnen 72 uur bij de Autoriteit Persoonsgegevens en monitor op verdere verspreiding.',
    ];
  }

  if (
    combinedLower.includes('ddos') ||
    combinedLower.includes('storing') ||
    combinedLower.includes('offline') ||
    combinedLower.includes('cyberaanval') ||
    combinedLower.includes('ransomware') ||
    combinedLower.includes('takedown')
  ) {
    return [
      'Isoleer getroffen servers/segmenten direct van het netwerk en schakel over op geteste, onveranderlijke (offline) back-ups.',
      'Blokkeer kwaadaardige IP-ranges/hashes uit dit dossier op firewall/EDR en monitor domeincontrollers op laterale beweging.',
      'Schakel bij vitale processen direct met NCSC-NL / Sector-CERT en Team Cybercrime (Politie) voor forensische opvolging.',
    ];
  }

  if (
    combinedLower.includes('dreigingsbeeld terrorisme') ||
    combinedLower.includes('geweldsintenties') ||
    combinedLower.includes('terrorism as a service') ||
    combinedLower.includes('jihadisme') ||
    combinedLower.includes('nihilistisch')
  ) {
    return [
      'Signaleer vroege radicalisering (online afstomping, geweldsverheerlijking, gesloten chat/gaming-groepen) en schakel tijdig gemeente, school of wijkagent/veiligheidshuis in.',
      'Verhoog fysieke en digitale waakzaamheid rond kwetsbare locaties, evenementen en religieuze of maatschappelijke instellingen (o.a. risico op Terrorism as a Service via uitbestede uitvoerders).',
      'Meld verdachte voorbereidingen, online dreigementen of ronseling direct bij de Politie (0900-8844 / 112 bij spoed), Meld Misdaad Anoniem (0800-7000) of het Team AIVD/NCTV.',
    ];
  }

  return [
    'Verifieer of eigen systemen, ketenpartners of domeinen binnen de beschreven aanvalsvector vallen en schakel MFA in.',
    'Monitor authenticatie- en netwerklogs extra scherp op afwijkende sessies, downloads en onbekende inloglocaties.',
    'Raadpleeg het gekoppelde brondossier en deel relevante IoC’s met het interne SOC of NCSC-NL.',
  ];
}

export function buildStructuredThreatBrief(threat: ThreatItem): StructuredThreatBrief {
  const headline = (threat.title || '')
    .replace(/^\[(?:LIVE|NCSC-NL|CISA KEV|AIVD|MIVD|DATALEKT\.NL)[^\]]*\]\s*/i, '')
    .trim();

  const rawDesc = threat.description || '';
  const cleanedDesc = cleanBoilerplate(rawDesc);

  const attackEstMatch = rawDesc.match(/vermoedelijke aanvalsdatum:\s*(\d{4}-\d{2}-\d{2})/i);
  const attackEst = attackEstMatch ? attackEstMatch[1] : undefined;

  const rwSummaryNl = extractEnglishRansomwareFactsNl(rawDesc, threat.targetVictim, threat.threatActor);
  const enArticleNl = !rwSummaryNl ? summarizeEnglishSecurityArticleNl(cleanedDesc, headline, threat) : null;
  const wat = rwSummaryNl || enArticleNl || shortenToCrispReport(cleanedDesc || headline, 430);

  const gemeld =
    threat.attackDate && threat.attackTime
      ? `${threat.attackDate} om ${threat.attackTime}`
      : threat.timestamp || 'Recent gemeld';

  const statusMap: Record<string, string> = {
    ACTIEF_LEK: 'Actief datalek / gepubliceerd',
    IN_BEHANDELING_NCSC: 'In onderzoek / advies actief',
    IN_ONDERZOEK: 'Onderzoek loopt',
    VERHOOGD_RISICO: 'Verhoogd risico — directe actie vereist',
  };
  const status =
    statusMap[threat.leakStatus || ''] ||
    (threat.realtimeStatus === 'DATA_EXFILTRATIE_LIVE' ? 'Data-exfiltratie actief' : 'Actuele dreiging');

  const cleanOrigin = (threat.originCountry || 'Onbekend')
    .replace(/^Live Bron:\s*/i, 'Bron: ')
    .trim();

  const combinedLower = `${headline} ${rawDesc} ${threat.attackVector || ''}`.toLowerCase();
  const oplossing = buildActionableSolutions(threat, combinedLower);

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
    pushLink(threat.proofSampleUrl);
  }

  if (Array.isArray(threat.verificationSources)) {
    for (const src of threat.verificationSources) {
      const matches = (src.evidenceSummary || '').match(/https?:\/\/[^\s)<>"]+/gi) || [];
      for (const m of matches) {
        if (links.length >= 4) break;
        pushLink(m, src.sourceName);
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
    sectorLabel: formatDutchSectorLabel(threat.targetSector),
    wat,
    wanneer: {
      gemeld,
      aanvalDatum: attackEst,
      status,
    },
    wie: {
      slachtoffer: threat.targetVictim || 'Nederlandse digitale infrastructuur',
      locatie: threat.targetLocation || 'Nederland',
      actor: threat.threatActor || 'Onbekende dreigingsactor',
      herkomst: cleanOrigin,
    },
    oplossing,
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
