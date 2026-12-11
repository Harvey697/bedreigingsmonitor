import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Network,
  CheckCircle2,
  ExternalLink,
  Lock,
  Activity,
  Users,
  ArrowUpRight,
  Building2,
  Radio,
  Award,
} from 'lucide-react';

interface CwnPillar {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  description: string;
  concreteOutputs: string[];
  partners: string;
}

interface LinkingPinType {
  id: string;
  badge: string;
  title: string;
  roleInCwn: string;
  examples: string[];
  benefit: string;
  officialUrl: string;
  officialLabel: string;
}

interface CyberMeasureItem {
  id: string;
  group: 'BASISPRINCIPES' | 'CBW_ZORGPLICHT';
  code: string;
  legalRef: string;
  title: string;
  priority: 'ESSENTIEEL' | 'VERPLICHT_CBW' | 'SPOED';
  whyItMatters: string;
  concreteSteps: string[];
  counteredThreats: string[];
  officialUrl: string;
  officialLabel: string;
}

interface ThreatCounterMatrixRow {
  id: string;
  category:
    | 'RANSOMWARE'
    | 'EDGE_ZERO_DAYS'
    | 'PHISHING_SESSIES'
    | 'SUPPLY_CHAIN'
    | 'OT_ICS'
    | 'SPIONAGE_QUANTUM';
  categoryLabel: string;
  threatExample: string;
  attackPattern: string;
  ncscMeasures: string[];
  cwnChannel: string;
  recommendedControl: string;
}

const CWN_STORAGE_KEY = 'bm_ncsc_cwn_measures_checked_v1';

const CWN_FIVE_PILLARS: CwnPillar[] = [
  {
    id: 'cwn-informatiedeling',
    number: '01',
    title: 'Informatiedeling (Sectorspecifiek & Ketenbreed)',
    subtitle: 'Van ruwe signalen naar direct toepasbaar handelingsperspectief',
    description:
      'Het NCSC fungeert als nationaal informatieknooppunt: inlichtingen van internationale partners, AIVD/MIVD, Nationale Politie en private partijen worden vertaald naar Security Advisories, Waarschuwingen en Flash-reports (MijnNCSC). Informatie gedeeld met het NCSC is wettelijk beschermd tegen Woo-verzoeken.',
    concreteOutputs: [
      'Security Advisories (met Kans/Schade-inschatting)',
      'Flash-reports via MijnNCSC (exclusief voor aangesloten organisaties)',
      'Twee-richtingsuitwisseling via ISAC’s & Schakelorganisaties (TLP)',
    ],
    partners: 'NCSC-NL · MijnNCSC · ISAC’s · Politie · AIVD/MIVD · Internationale CERT’s',
  },
  {
    id: 'cwn-notificatie',
    number: '02',
    title: 'Doelwit- & Slachtoffernotificatie',
    subtitle: 'Proactief waarschuwen vóórdat misbruik of versleuteling optreedt',
    description:
      'Via het Cyberweerbaarheidsnetwerk worden kwetsbare of reeds gecompromitteerde organisaties razendsnel opgespoord en gewaarschuwd. Schakelorganisaties bereiken ook partijen die geen directe aansluiting op het NCSC hebben.',
    concreteOutputs: [
      'Directe notificaties bij openstaande zero-days (zoals PHP2Shell, Ivanti VPN, Zammad)',
      'Samenwerking met OKTT’s, DTC, DIVD CSIRT en Shadowserver',
      'Sectorale alarmering bij gestolen sessiecookies of C2-verkeer',
    ],
    partners: 'NCSC-NL · DIVD CSIRT · Digital Trust Center (DTC) · IBD/VNG · Z-CERT',
  },
  {
    id: 'cwn-incidentafhandeling',
    number: '03',
    title: 'Incidentafhandeling & Crisisrespons',
    subtitle: 'Gezamenlijk opschalen wanneer een aanval sectoren raakt',
    description:
      'Bij grootschalige uitval, ransomware-golven of statelijke inbraken coördineert het NCSC met sectorale CSIRT’s en het CWN zodat organisaties niet alleen staan en schade over ketens heen wordt ingedamd.',
    concreteOutputs: [
      'Wettelijke 24-uurs vroege waarschuwing & 72-uurs melding (Cbw/NIS2)',
      'Gecoördineerde crisiscommunicatie en IoC-/Sigma-verspreiding',
      'Verbinding tussen publieke toezichthouders (RDI/CSIRT) en private IR-teams',
    ],
    partners: 'NCSC-NL CSIRT · Z-CERT · SURFcert · CERT-WM · Private IR-specialisten',
  },
  {
    id: 'cwn-kennisuitwisseling',
    number: '04',
    title: 'Kennisuitwisseling & NCSC Community',
    subtitle: '8.500+ IT- en securityspecialisten delen praktijkervaring',
    description:
      'Losse initiatieven volstaan niet meer tegen AI-versnelde dreigingen. Binnen het CWN wisselen schakelorganisaties, bedrijven en regionale cyberweerbaarheidscentra concrete verdedigingsmethoden, architectuurrichtlijnen en lessons learned uit.',
    concreteOutputs: [
      'NCSC Community (8.500+ specialisten & ondernemers op één platform)',
      'Landelijke & Caribische verankering (Koninkrijk der Nederlanden)',
      'Openbare ICT-beveiligingsrichtlijnen (o.a. TLS, DNS, Passkeys, PQC)',
    ],
    partners: 'NCSC Community · HSD Den Haag · Brabant House of Cyber · CVD Apeldoorn',
  },
  {
    id: 'cwn-oto',
    number: '05',
    title: 'Opleiden, Trainen en Oefenen (OTO)',
    subtitle: 'Voorbereid zijn op uitval voordat de crisis toeslaat',
    description:
      'Het Bouwplan CWN verankert gezamenlijke oefeningen en trainingen door sectoren heen. Door scenario’s zoals langdurige IT/OT-uitval of ketenransomware vooraf te oefenen, handelen teams rustig en effectief onder druk.',
    concreteOutputs: [
      'Sectorale en nationale cybercrisisoefeningen (ISIDOOR / tabletop)',
      'Forensic readiness & hersteloefeningen voor vitale en belangrijke entiteiten',
      'Kennisborging voor MBO/HBO/WO en zittende bestuurders (NIS2-bestuurdersverantwoordelijkheid)',
    ],
    partners: 'NCSC-NL · NCTV · Politieacademie · Regionale Cyber Hubs',
  },
];

const CWN_LINKING_PINS: LinkingPinType[] = [
  {
    id: 'pin-isacs',
    badge: 'SECTORALE VERTROUWENSKRINGEN',
    title: 'ISAC’s (Information Sharing and Analysis Centers)',
    roleInCwn:
      'Binnen een ISAC delen beveiligingsexperts uit concurrerende organisaties binnen dezelfde vitale sector vertrouwelijk dreigingsbeelden, IoC’s en kwetsbaarheden met elkaar én met het NCSC.',
    examples: [
      'FI-ISAC (Banken & Betaalverkeer)',
      'Energie-ISAC & Water-ISAC',
      'Telecom-ISAC & Luchtvaart-/Haven-ISAC',
    ],
    benefit: 'Snelle onderlinge waarschuwing als één partij in dezelfde sector wordt aangevallen.',
    officialUrl: 'https://www.ncsc.nl/over-ons/samenwerken-met-het-ncsc',
    officialLabel: 'Samenwerken met NCSC',
  },
  {
    id: 'pin-csirts',
    badge: 'OPERATIONELE RESPONSTEAMS',
    title: 'Sectorale CSIRT’s & CERT’s (incl. NCSC-NL)',
    roleInCwn:
      'Specialistische incidentresponsteams die advisories vertalen naar hun aangesloten achterban, kwetsbaarheden melden en ondersteuning bieden bij actieve inbraken of ransomware.',
    examples: [
      'NCSC-NL (Rijksoverheid & Vitale Infrastructuur)',
      'Z-CERT (Zorg) & SURFcert (Onderwijs/Onderzoek)',
      'IBD / CERT-WM (Gemeenten & Waterschappen) + DIVD CSIRT',
    ],
    benefit: 'Directe koppeling tussen sectorale meldplicht (Cbw/NIS2) en technische mitigatie.',
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht',
    officialLabel: 'NIS2 / Cbw Meldplicht',
  },
  {
    id: 'pin-oktt',
    badge: 'SCHAKELORGANISATIES & MKB',
    title: 'OKTT’s, Brancheverenigingen & Regionale Cyber Hubs',
    roleInCwn:
      'Organisaties met een Objectief Kenbaar tot Taak (OKTT) en regionale netwerken die NCSC-informatie doorgeleiden naar duizenden toeleveranciers, mkb-bedrijven en regio’s (inclusief het Caribisch deel van het Koninkrijk).',
    examples: [
      'Digital Trust Center (DTC) voor het Nederlandse bedrijfsleven',
      'CWB Brainport / Brabant House of Cyber (Maakindustrie)',
      'Security Delta (HSD Den Haag) & CVD Apeldoorn',
    ],
    benefit: 'Versterkt de gehele toeleveringsketen zodat een aanval op één schakel niet het hele netwerk raakt.',
    officialUrl: 'https://www.ncsc.nl/groeien-in-weerbaarheid',
    officialLabel: 'Groeien in Weerbaarheid',
  },
];

const NCSC_MEASURES: CyberMeasureItem[] = [
  // 5 BASISPRINCIPES
  {
    id: 'bp-1-risicos',
    group: 'BASISPRINCIPES',
    code: 'Basisprincipe 1',
    legalRef: 'NCSC Fundament · Stap 1',
    title: 'Breng je risico’s en kroonjuwelen in kaart',
    priority: 'ESSENTIEEL',
    whyItMatters:
      'Veel cyberaanvallen slagen doordat organisaties onvoldoende zicht hebben op welke systemen, API’s, subdomeinen en leveranciers echt bedrijfskritiek zijn.',
    concreteSteps: [
      'Inventariseer uw "kroonjuwelen": vitale bedrijfsprocessen, persoonsgegevens, IP en productiemachines.',
      'Koppel elke kwetsbaarheid aan mogelijke impact (uitval, afpersing, spionage) en bepaal uw risicotolerantie.',
      'Neem vergeten subdomeinen, testomgevingen en gekoppelde clouddiensten expliciet op in uw asset-overzicht.',
    ],
    counteredThreats: ['Vergeten subdomeinen (PHP2Shell)', 'Onbeheerde VPN/Edge-appliances', 'Ketenrisico’s'],
    officialUrl: 'https://www.ncsc.nl/risicomanagement/hoe-bepaal-ik-de-meest-relevante-risicos-voor-mijn-organisatie',
    officialLabel: 'NCSC Risicomanagement',
  },
  {
    id: 'bp-2-veilig-gedrag',
    group: 'BASISPRINCIPES',
    code: 'Basisprincipe 2',
    legalRef: 'NCSC Fundament · Stap 2',
    title: 'Bevorder veilig gedrag & een positieve meld-cultuur',
    priority: 'ESSENTIEEL',
    whyItMatters:
      'Phishing, ClickFix-trucs, helpdeskfraude en AI-deepfakes richten zich op medewerkers. Techniek moet veilig gedrag makkelijk maken — niet hinderen.',
    concreteSteps: [
      'Richt een laagdrempelige, blame-free meldknop in voor verdachte e-mails, WhatsApp/Signal-verzoeken of klikfouten.',
      'Elimineer onveilig wachtwoordhergebruik door gebruiksvriendelijke wachtwoordmanagers en passkeys beschikbaar te stellen.',
      'Oefen praktijkscenario’s (zoals CEO-deepfake betaalverzoeken of valse IT-support) per functiegroep.',
    ],
    counteredThreats: ['ClickFix / CastleRAT', 'Signal/WhatsApp-kaping (MIVD)', 'CEO- & Bankhelpdeskfraude'],
    officialUrl: 'https://www.ncsc.nl/groeien-in-weerbaarheid',
    officialLabel: 'NCSC Kennis & Gedrag',
  },
  {
    id: 'bp-3-systemen',
    group: 'BASISPRINCIPES',
    code: 'Basisprincipe 3',
    legalRef: 'NCSC Fundament · Stap 3',
    title: 'Bescherm systemen, applicaties en apparaten',
    priority: 'SPOED',
    whyItMatters:
      'Met circa 13.000 nieuwe CVE’s per maand en geautomatiseerde zero-day exploitatie binnen uren zijn snelle updates en systeem-hardening onmisbaar.',
    concreteSteps: [
      'Automatiseer patchmanagement en patch NCSC "Hoge Kans / Hoge Schade" & CISA KEV-lekken binnen 24–48 uur (en herstart workers/services!).',
      'Pas hardening toe: schakel ongebruikte poorten, standaardaccounts ("12345") en publieke beheerpagina’s op routers/VPN’s/OT uit.',
      'Segmenteer netwerken strikt: scheid kantoor-IT, gasten-wifi en OT/IoT (zoals koelinstallaties, camera’s en PLC’s).',
    ],
    counteredThreats: ['PHP2Shell / Brotli RCE', 'Ivanti/Fortinet Edge Zero-Days', 'Danfoss OT & IP-camera hacks'],
    officialUrl: 'https://www.ncsc.nl/alerts',
    officialLabel: 'Actuele NCSC Alerts',
  },
  {
    id: 'bp-4-toegang',
    group: 'BASISPRINCIPES',
    code: 'Basisprincipe 4',
    legalRef: 'NCSC Fundament · Stap 4',
    title: 'Beheer toegang tot data en diensten (Zero Trust & FIDO2)',
    priority: 'SPOED',
    whyItMatters:
      'Infostealers en staatsactoren zoals "Laundry Bear" omzeilen klassieke wachtwoorden én SMS-MFA met gestolen sessiecookies (Pass-the-Cookie).',
    concreteSteps: [
      'Gebruik phishing-resistente MFA (FIDO2 Passkeys / hardware tokens) voor internet-bereikbare accounts, admins en vitale systemen.',
      'Pas Least Privilege & Active Directory Tiering / LAPS toe: werk nooit met Domain Admin-rechten op reguliere laptops.',
      'Beperk sessieduur en koppel toegang aan beheerde, compliant apparaten (Device Binding / Conditional Access).',
    ],
    counteredThreats: ['Laundry Bear Pass-the-Cookie', 'Infostealer Credential Diefstal', 'Lateral Movement'],
    officialUrl: 'https://www.ncsc.nl/multifactor-authenticatie/aan-de-slag-met-passkeys',
    officialLabel: 'NCSC Passkeys Gids',
  },
  {
    id: 'bp-5-incidenten',
    group: 'BASISPRINCIPES',
    code: 'Basisprincipe 5',
    legalRef: 'NCSC Fundament · Stap 5',
    title: 'Bereid je voor op incidenten & uitval (Herstelbaar blijven)',
    priority: 'ESSENTIEEL',
    whyItMatters:
      'Wanneer aanvallers tóch binnenkomen of leveranciers uitvallen, bepalen onwijzigbare back-ups en een getest plan of u binnen uren herstelt zonder losgeld.',
    concreteSteps: [
      'Hanteer de 3-2-1 back-upregel met ten minste één offline of onwijzigbare (immutable) kopie én test herstel maandelijks.',
      'Leg een geprinte noodkaart klaar met telefoonnummers van IT-partner, CSIRT/NCSC, bestuur en verzekeraar.',
      'Zorg voor voldoende logging (EDR/SIEM, minimaal 90+ dagen) zodat forensisch onderzoek (forensic readiness) direct mogelijk is.',
    ],
    counteredThreats: ['DireWolf / Cl0p Ransomware', 'Wiper Malware', 'Langdurige Ketenuitval'],
    officialUrl: 'https://www.ncsc.nl/incidenten-en-herstellen/incidentrespons-waar-begin-ik',
    officialLabel: 'NCSC Incidentrespons',
  },

  // 10 WETTELIJKE CBW / NIS2 ZORGPLICHTMAATREGELEN (ART. 21 CBW)
  {
    id: 'cbw-01-risicoanalyse',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 1',
    legalRef: 'Art. 21 lid 3 sub a Cbw (NIS2)',
    title: 'Beleid inzake risicoanalyse & beveiliging van informatiesystemen',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Wettelijk startpunt onder de Cyberbeveiligingswet: passende maatregelen kiezen begint bij aantoonbaar inzicht in risico’s en bedrijfskritische assets.',
    concreteSteps: [
      'Stel een formeel risicomanagementproces op en herzie de risicoanalyse jaarlijks én bij grote wijzigingen.',
      'Betrek het bestuur aantoonbaar (onder Cbw geldt bestuurlijke verantwoordelijkheid en opleidingsplicht).',
    ],
    counteredThreats: ['Blinde vlekken in IT/OT', 'Niet-conforme leveranciers'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC Zorgplicht Art. 21',
  },
  {
    id: 'cbw-02-incidentrespons',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 2',
    legalRef: 'Art. 21 lid 3 sub b Cbw (NIS2)',
    title: 'Incidentenbehandeling, Incident Response Plan & Forensic Readiness',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Een vooraf getest Incident Response Plan (IRP) en digitale sporenvastlegging zorgen voor snelle isolatie én tijdige wettelijke melding (24u/72u).',
    concreteSteps: [
      'Stel een concreet draaiboek (IRP) op inclusief escalatiepad naar het sectorale CSIRT / NCSC (24u vroege waarschuwing).',
      'Borg "Forensic readiness": centrale beveiligde logretentie, tijdsynchronisatie (NTP) en vaste IR-contractpartij.',
    ],
    counteredThreats: ['AI-snelheid aanvallen (DIVD v2.1)', 'Traceerbaarheid & Meldplicht'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht',
    officialLabel: 'Cbw 24u/72u Meldplicht',
  },
  {
    id: 'cbw-03-continuiteit',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 3',
    legalRef: 'Art. 21 lid 3 sub c Cbw (NIS2)',
    title: 'Bedrijfscontinuïteit: back-upbeheer, herstelplannen & crisisbeheer',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Garandeert dat vitale dienstverlening kan doorgaan of gecontroleerd herstart tijdens cyberaanvallen, ransomware of grootschalige clouduitval.',
    concreteSteps: [
      'Leg Recovery Time Objectives (RTO) en Recovery Point Objectives (RPO) vast per kritiek systeem.',
      'Voer minimaal halfjaarlijks oefeningen uit op basis van een actueel Business Continuity & Disaster Recovery Plan.',
    ],
    counteredThreats: ['Dubbele afpersing & Encryptie', 'DDoS / Cloudprovider storingen'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC Continuïteit & Herstel',
  },
  {
    id: 'cbw-04-toeleveringsketen',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 4',
    legalRef: 'Art. 21 lid 2 sub d Cbw (NIS2)',
    title: 'Beveiliging van de toeleveringsketen & leveranciersrelaties',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Aanvallers kiezen steeds vaker de zwakste schakel (SaaS-leverancier, beheerpartner, CI/CD-extensie of softwarepakket) om bij tientallen bedrijven tegelijk binnen te dringen.',
    concreteSteps: [
      'Breng alle rechtstreekse IT-/OT-leveranciers en clouddiensten in kaart en classificeer ze op kritikaliteit.',
      'Neem contractuele eisen op voor patch-snelheid, MFA, incidentmelding en exit-/herstelstrategie (Data Act).',
    ],
    counteredThreats: ['Supply-Chain Hacks (Windchill / Zammad)', 'Managed Service Provider Inbraak'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC Ketenbeveiliging',
  },
  {
    id: 'cbw-05-cyberhygiene',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 5',
    legalRef: 'Art. 21 lid 3 sub g Cbw (NIS2)',
    title: 'Basispraktijken cyberhygiëne & structurele opleiding van personeel',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Verankert de 5 basisprincipes en periodieke trainingen als dagelijkse praktijk in de hele organisatie — van werkvloer tot directiekamer.',
    concreteSteps: [
      'Geef elke medewerker jaarlijks rol-specifieke training (phishing, bureau-/schermbeleid, dataminimalisatie).',
      'Meet en verbeter de veiligheidscultuur actief volgens de 6 NCSC-principes voor een positieve cybersecuritycultuur.',
    ],
    counteredThreats: ['Social Engineering & Phishing', 'Onbedoelde datalekken'],
    officialUrl: 'https://www.ncsc.nl/groeien-in-weerbaarheid',
    officialLabel: 'NCSC Cyberhygiëne',
  },
  {
    id: 'cbw-06-netwerk-systemen',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 6',
    legalRef: 'Art. 21 lid 2 sub e Cbw (NIS2)',
    title: 'Beveiliging bij aanschaf, ontwikkeling & onderhoud + CVD-meldpunt',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Voorkomt dat onveilige, end-of-life of slecht geconfigureerde systemen in productie komen én zorgt dat ethische hackers (zoals DIVD) lekken veilig kunnen melden.',
    concreteSteps: [
      'Stel bij inkoop eisen aan supporttermijn (EOL), Secure by Design en leverancier-hardeningrichtlijnen.',
      'Publiceer een Coordinated Vulnerability Disclosure (CVD / security.txt) beleid en strak patchmanagement.',
    ],
    counteredThreats: ['End-of-Life Edge Devices', 'Ongepatchte Web- & API-lekken'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC Systemen & Hardening',
  },
  {
    id: 'cbw-07-personeel-assets',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 7',
    legalRef: 'Art. 21 lid 3 sub i Cbw (NIS2)',
    title: 'Personeelsveiligheid (screening), toegangsbeleid (IAM) & assetbeheer',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Verouderde accounts van ex-medewerkers, buitensporige rechten en onbekende IT/OT-apparaten vormen een directe voedingsbodem voor interne en externe inbraken.',
    concreteSteps: [
      'Houd één actueel register bij van IT-, OT-apparaten én kritieke databestanden met aangewezen eigenaren.',
      'Automatiseer in- en uitdiensttreding (direct rechten intrekken) en vraag VOG/screening voor sleutelfuncties.',
    ],
    counteredThreats: ['Insider Threats (AIVD advies)', 'Verweesde Admin-accounts'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC IAM & Assetbeheer',
  },
  {
    id: 'cbw-08-passkeys-mfa',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 8',
    legalRef: 'Art. 21 lid 2 sub j Cbw (NIS2)',
    title: 'Passkeys (FIDO2), Multifactor-authenticatie & veilige noodcommunicatie',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Maakt credential stuffing en grootschalige accountovernames via gelekte wachtwoorden en EvilProxy vrijwel onmogelijk.',
    concreteSteps: [
      'Rol FIDO2/Passkeys en app-gebaseerde MFA met nummermatching uit voor alle externe toegang, admins en noodkanalen.',
      'Richt een onafhankelijk, versleuteld out-of-band noodcommunicatiekanaal in voor als e-mail of Teams uitvalt.',
    ],
    counteredThreats: ['Session Hijacking / EvilProxy', 'Out-of-band Crisisverlies'],
    officialUrl: 'https://www.ncsc.nl/multifactor-authenticatie/aan-de-slag-met-passkeys',
    officialLabel: 'NCSC Passkeys & MFA',
  },
  {
    id: 'cbw-09-cryptografie',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 9',
    legalRef: 'Art. 21 lid 2 sub h Cbw (NIS2)',
    title: 'Cryptografiebeleid, nieuwe NCSC TLS-richtlijnen (nov 2026) & Post-Quantum',
    priority: 'SPOED',
    whyItMatters:
      'In de herziene NCSC-NL TLS-beveiligingsrichtlijnen (27 nov 2026) wordt het gebruik van enkel TLS 1.2 aangemerkt als "uit te faseren", zijn applicatieprofielen toegevoegd en is het PQC-advies tegen "Harvest Now, Decrypt Later" aangescherpt.',
    concreteSteps: [
      'Stel jaarlijks getoetst cryptografiebeleid op en hanteer de NCSC-applicatieprofielen (nov 2026) met TLS 1.3 als standaard.',
      'Faseer systemen die uitsluitend TLS 1.2 ondersteunen uit en activeer hybride Post-Quantum sleuteluitwisseling (X25519MLKEM768 / ML-KEM) voor langlopend vertrouwelijke data.',
    ],
    counteredThreats: ['Enkel TLS 1.2 (Uit te faseren)', 'Harvest Now, Decrypt Later', 'Man-in-the-Middle'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC TLS & Zorgplicht (Art. 21)',
  },
  {
    id: 'cbw-10-effectiviteit',
    group: 'CBW_ZORGPLICHT',
    code: 'Zorgplicht 10',
    legalRef: 'Art. 21 lid 2 sub f Cbw (NIS2)',
    title: 'Periodieke toetsing & beoordeling van maatregelen (ISMS & Audits)',
    priority: 'VERPLICHT_CBW',
    whyItMatters:
      'Papieren beleid beschermt niet; periodieke kwetsbaarheidsscans, pentests en audits bewijzen dat beveiligingsmaatregelen in de praktijk echt werken.',
    concreteSteps: [
      'Toets technische maatregelen minimaal jaarlijks via penetratietests, purple-teaming of automatische aanvalsoppervlak-scans.',
      'Borg bevindingen cyclisch in een Information Security Management System (ISMS, bijv. ISO 27001 / BIO2).',
    ],
    counteredThreats: ['Configuratiedrift', 'Compliance-tekorten bij RDI-toezicht'],
    officialUrl: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht',
    officialLabel: 'NCSC Toetsing & ISMS',
  },
];

const THREAT_COUNTER_MATRIX: ThreatCounterMatrixRow[] = [
  {
    id: 'matrix-ransomware',
    category: 'RANSOMWARE',
    categoryLabel: 'Ransomware & Afpersing',
    threatExample: 'DireWolf (Wolters Kluwer ~18 TB), Cl0p (Philips), Akira & LockBit',
    attackPattern: 'Initiële toegang via VPN/phishing -> privilege escalation -> massale data-exfiltratie -> versleuteling & .onion lek-publicatie',
    ncscMeasures: [
      'Onwijzigbare (immutable) 3-2-1 back-ups losgekoppeld van Active Directory (Zorgplicht 3)',
      'DLP & detectie op afwijkende uitgaande datastromen (multi-GB/TB spikes)',
      'AD Tiering, Windows LAPS en uitschakelen van ongebruikte admin-shares (Basisprincipe 4)',
    ],
    cwnChannel: 'NCSC-NL CSIRT · Sectorale ISAC · 24u Cbw-meldplicht',
    recommendedControl: 'Basisprincipe 4 & 5 · Zorgplicht 2, 3 & 7',
  },
  {
    id: 'matrix-edge',
    category: 'EDGE_ZERO_DAYS',
    categoryLabel: 'Zero-Days op Edge Devices & Web',
    threatExample: 'PHP2Shell (CVE-2026-109618), Brotli (CVE-2026-111497), Ivanti VPN, Zammad (DIVD v2.1)',
    attackPattern: 'AI-versnelde broncode-analyse en scanning van internetgerichte firewalls, VPN’s, GitLab en PHP/Node-services',
    ncscMeasures: [
      'Publieke beheerinterfaces (WAN/admin portals) achter Zero-Trust VPN/IP-allowlist zetten',
      'NCSC "Hoge Kans / Hoge Schade" & CISA KEV patches binnen 24–48 uur toepassen + proces-herstart',
      'Geautomatiseerde inventarisatie van alle subdomeinen & API’s (incl. schaduw-IT)',
    ],
    cwnChannel: 'NCSC Advisories · MijnNCSC Flash-reports · DIVD CSIRT & IBD',
    recommendedControl: 'Basisprincipe 1 & 3 · Zorgplicht 6 & 10',
  },
  {
    id: 'matrix-phishing',
    category: 'PHISHING_SESSIES',
    categoryLabel: 'Phishing, Infostealers & Sessiekaping',
    threatExample: 'Russische "Laundry Bear" (Politie-hack), CastleRAT / ClickFix, Signal QR-kaping',
    attackPattern: 'Oogsten van sessiecookies of QR-koppelingen om wachtwoorden en klassieke 2FA/SMS direct te omzeilen',
    ncscMeasures: [
      'Verplichte FIDO2 Passkeys / hardware tokens + Token Binding op beheerde apparaten (Zorgplicht 8)',
      'Blokkeer PowerShell/Run-dialoog uitvoer vanuit browsers (anti-ClickFix EDR-regels)',
      'Maandelijks controleren van Gekoppelde Apparaten in Signal/WhatsApp & Microsoft Entra',
    ],
    cwnChannel: 'Politie Checkjehack.nl · NCSC-NL · MIVD/AIVD Waarschuwingen',
    recommendedControl: 'Basisprincipe 2 & 4 · Zorgplicht 5 & 8',
  },
  {
    id: 'matrix-supply',
    category: 'SUPPLY_CHAIN',
    categoryLabel: 'Toeleveringsketen & DevOps',
    threatExample: 'PTC Windchill (Cl0p), VS Code/Cursor Claude Code backdoor, Northflank secrets',
    attackPattern: 'Compromittering van één softwareleverancier, CI/CD-pipeline of ontwikkelomgeving om honderden klanten te treffen',
    ncscMeasures: [
      'Leveranciersregister met verplichte meldingsafspraken & beveiligingseisen (Zorgplicht 4)',
      'Kortlevende API-/deploy-tokens, gesigneerde extensies en directe rotatie bij incidenten',
      'Netwerkisolatie van PLM-, ERP- en CI/CD-buildservers',
    ],
    cwnChannel: 'NCSC Ketenbeveiliging · Digital Trust Center · CWB Brainport',
    recommendedControl: 'Basisprincipe 1 · Zorgplicht 4 & 6',
  },
  {
    id: 'matrix-ot',
    category: 'OT_ICS',
    categoryLabel: 'OT/ICS, Koeling & Camera’s',
    threatExample: 'Danfoss koelsystemen hack (wachtwoord "12345"), MIVD IP-camera spionage',
    attackPattern: 'Direct aan het internet gekoppelde 4G-modems, controllers en RTSP-camera’s met fabriekswachtwoorden',
    ncscMeasures: [
      'Geen directe internettoegang op PLC’s, gebouwbeheer, koelinstallaties en IP-camera’s (altijd achter VPN + allowlist)',
      'Standaard fabriekswachtwoorden onmiddellijk vervangen bij installatie door unieke wachtwoorden',
      'Fysieke/VLAN-scheiding tussen kantoor-IT, gastennetwerk en operationele techniek (OT)',
    ],
    cwnChannel: 'NCSC-NL OT Alerts · HSD IPCS · Vakorganisaties (OKTT)',
    recommendedControl: 'Basisprincipe 3 · Zorgplicht 6 & 7',
  },
  {
    id: 'matrix-quantum',
    category: 'SPIONAGE_QUANTUM',
    categoryLabel: 'Statelijke Spionage & Post-Quantum',
    threatExample: 'AIVD/NBV Quantum "Harvest Now, Decrypt Later", NCSC TLS-richtlijnen (nov 2026), Salt Typhoon',
    attackPattern: 'Langdurige stille spionage op kernrouters en onderschepping van TLS 1.2/RSA-verkeer voor latere ontsleuteling',
    ncscMeasures: [
      'NCSC TLS-richtlijnen (27 nov 2026): applicatieprofielen toepassen en gebruik van enkel TLS 1.2 uitfaseren (Zorgplicht 9)',
      'Activeer TLS 1.3 met hybride Post-Quantum Cryptografie (X25519MLKEM768 / ML-KEM / ML-DSA)',
      'Zero-Trust microsegmentatie & out-of-band integriteitschecks op core routers',
    ],
    cwnChannel: 'AIVD / NBV · NCSC TLS-beveiligingsrichtlijnen · MIVD / JSCU',
    recommendedControl: 'Basisprincipe 1 & 4 · Zorgplicht 9 & 10',
  },
];

interface NcscCwnMeasuresPortalProps {
  onOpenResilienceHub?: () => void;
  onOpenVitalInfra?: () => void;
}

export const NcscCwnMeasuresPortal: React.FC<NcscCwnMeasuresPortalProps> = ({
  onOpenResilienceHub,
  onOpenVitalInfra,
}) => {
  const [measureFilter, setMeasureFilter] = useState<'ALL' | 'BASISPRINCIPES' | 'CBW_ZORGPLICHT'>('ALL');
  const [matrixCategory, setMatrixCategory] = useState<'ALL' | ThreatCounterMatrixRow['category']>('ALL');
  const [checkedIds, setCheckedIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') {
      return ['bp-3-systemen', 'bp-4-toegang', 'cbw-08-passkeys-mfa'];
    }
    try {
      const saved = window.localStorage.getItem(CWN_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return ['bp-3-systemen', 'bp-4-toegang', 'cbw-08-passkeys-mfa'];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(CWN_STORAGE_KEY, JSON.stringify(checkedIds));
    } catch {
      // ignore storage errors
    }
  }, [checkedIds]);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const filteredMeasures = NCSC_MEASURES.filter((m) =>
    measureFilter === 'ALL' ? true : m.group === measureFilter
  );

  const filteredMatrix = THREAT_COUNTER_MATRIX.filter((row) =>
    matrixCategory === 'ALL' ? true : row.category === matrixCategory
  );

  const completionPct = Math.round((checkedIds.length / NCSC_MEASURES.length) * 100);

  return (
    <div className="space-y-6">
      {/* 1. HERO: NCSC-NL & CYBERWEERBAARHEIDSNETWERK (CWN) */}
      <section className="bg-white border border-sky-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5 pb-5 border-b border-slate-200">
          <div className="space-y-2.5 max-w-4xl">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-1 rounded-md bg-sky-700 text-white text-xs font-mono-code font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Network className="w-3.5 h-3.5" />
                <span>NCSC-NL · CYBERWEERBAARHEIDSNETWERK (CWN)</span>
              </span>
              <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-mono-code font-bold">
                Bouwplan CWN · 5 Basisprincipes · 10 Cbw/NIS2 Maatregelen
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              NCSC Cyberweerbaarheidsnetwerk (CWN) &amp; Maatregelen tegen Cyberdreigingen
            </h2>

            <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed">
              Het <strong className="text-slate-900">Cyberweerbaarheidsnetwerk (CWN)</strong> is het landelijke publiek-private samenwerkingsstelsel (de opvolger van het Landelijk Dekkend Stelsel) waarmee het{' '}
              <strong className="text-sky-900">Nationaal Cyber Security Centrum (NCSC)</strong> overheid, vitale sectoren, ISAC’s, CSIRT’s, schakelorganisaties en het Caribisch deel van het Koninkrijk verbindt. Op deze pagina vind je zowel de opbouw van het CWN als alle concrete NCSC-maatregelen om cyberdreigingen actief te keren.
            </p>
          </div>

          {/* Interactieve Voortgangsmeter */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 shrink-0 lg:w-80 space-y-2.5">
            <div className="flex items-center justify-between text-xs sm:text-sm">
              <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-emerald-700" />
                <span>Maatregelen-Gereedheid</span>
              </span>
              <span className="font-mono-code font-bold text-white bg-emerald-600 px-2.5 py-0.5 rounded-md text-xs tabular-nums">
                {completionPct}% ({checkedIds.length}/{NCSC_MEASURES.length})
              </span>
            </div>
            <div className="w-full h-2.5 bg-emerald-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${completionPct}%` }}
              />
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              Vink hieronder de NCSC-basisprincipes en wettelijke Cbw-maatregelen af die uw organisatie al heeft ingericht.
            </p>
          </div>
        </div>

        {/* Officiële NCSC Directe Bronlinks */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono-code font-bold text-slate-500 uppercase mr-1">
            Officiële NCSC.nl Portalen:
          </span>
          {[
            { label: 'Samenwerken & CWN', url: 'https://www.ncsc.nl/over-ons/samenwerken-met-het-ncsc' },
            { label: 'Samenwerking Starten', url: 'https://www.ncsc.nl/over-ons/samenwerken-met-het-ncsc/samenwerking-starten' },
            { label: 'Groeien in Weerbaarheid', url: 'https://www.ncsc.nl/groeien-in-weerbaarheid' },
            { label: 'Cyberbeveiligingswet (Cbw/NIS2)', url: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2' },
            { label: '10 Zorgplicht Maatregelen', url: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht' },
            { label: '24u/72u Meldplicht', url: 'https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht' },
            { label: 'MijnNCSC Portal', url: 'https://www.ncsc.nl/producten-en-diensten/mijnncsc' },
          ].map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-sky-50 text-sky-900 border border-slate-200 hover:border-sky-300 text-xs font-semibold transition-colors"
            >
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 text-sky-600 shrink-0" />
            </a>
          ))}
        </div>
      </section>

      {/* 2. HET CYBERWEERBAARHEIDSNETWERK (CWN): 5 KERNFUNCTIES & SCHAKELORGANISATIES */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200">
                <Radio className="w-4 h-4" />
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                De 5 Kernfuncties van het Cyberweerbaarheidsnetwerk (Bouwplan CWN)
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Het CWN brengt losse initiatieven samen tot één nationaal stelsel onder regie van het NCSC (Nederlandse Cybersecuritystrategie 2022–2028):
            </p>
          </div>
          <span className="text-xs font-mono-code font-bold bg-sky-50 text-sky-900 border border-sky-200 px-3 py-1 rounded-lg shrink-0">
            WOO-BESCHERMDE INFORMATIEDELING
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5">
          {CWN_FIVE_PILLARS.map((pillar) => (
            <div
              key={pillar.id}
              className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200 hover:border-sky-300 transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono-code font-extrabold px-2 py-0.5 rounded bg-sky-700 text-white">
                    CWN {pillar.number}
                  </span>
                  <Activity className="w-4 h-4 text-sky-600" />
                </div>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                  {pillar.title}
                </h4>
                <p className="text-xs font-semibold text-sky-800 leading-snug">
                  {pillar.subtitle}
                </p>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {pillar.description}
                </p>
                <ul className="space-y-1 pt-1">
                  {pillar.concreteOutputs.map((out, idx) => (
                    <li key={idx} className="text-xs text-slate-700 flex items-start gap-1.5 leading-snug">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{out}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="pt-2.5 border-t border-slate-200 text-[11px] font-mono-code text-slate-600 font-semibold">
                {pillar.partners}
              </div>
            </div>
          ))}
        </div>

        {/* Schakelorganisaties (Linking Pins) */}
        <div className="pt-2 space-y-3.5">
          <div>
            <h4 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-600" />
              <span>Schakelorganisaties (&ldquo;Linking Pins&rdquo;) binnen het CWN</span>
            </h4>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Het NCSC werkt samen met drie typen schakelorganisaties zodat waarschuwingen en kennis tot diep in sectoren, toeleveringsketens en het mkb doordringen:
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {CWN_LINKING_PINS.map((pin) => (
              <div
                key={pin.id}
                className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-2.5">
                  <span className="inline-block text-[11px] font-mono-code font-bold px-2.5 py-0.5 rounded-md bg-white text-emerald-800 border border-emerald-200">
                    {pin.badge}
                  </span>
                  <h5 className="text-base font-extrabold text-slate-900 leading-snug">
                    {pin.title}
                  </h5>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {pin.roleInCwn}
                  </p>
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                    <span className="text-[11px] font-mono-code font-bold text-slate-500 uppercase block">
                      Voorbeelden in Nederland
                    </span>
                    {pin.examples.map((ex, idx) => (
                      <div key={idx} className="text-xs font-semibold text-slate-800 flex items-start gap-1.5">
                        <span className="text-emerald-600">•</span>
                        <span>{ex}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 leading-snug">{pin.benefit}</span>
                  <a
                    href={pin.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-sky-50 text-sky-900 border border-sky-200 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <span>{pin.officialLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. UITGEBREIDE MAATREGELEN TEGEN CYBERDREIGINGEN (5 BASISPRINCIPES + 10 CBW ZORGPLICHTMAATREGELEN) */}
      <section className="bg-white border border-emerald-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Concrete NCSC-Maatregelen tegen Cyberdreigingen (5 Basisprincipes + 10 Cbw/NIS2 Zorgplicht)
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Combineert de 5 NCSC Basisprincipes voor elke organisatie met alle 10 wettelijke zorgplichtmaatregelen uit Artikel 21 van de Cyberbeveiligingswet (van kracht sinds 15 augustus 2026). Vink maatregelen af om uw voortgang bij te houden:
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            {[
              { id: 'ALL', label: `Alle Maatregelen (${NCSC_MEASURES.length})` },
              { id: 'BASISPRINCIPES', label: '🛡️ 5 NCSC Basisprincipes' },
              { id: 'CBW_ZORGPLICHT', label: '⚖️ 10 Cbw / NIS2 Zorgplicht' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMeasureFilter(tab.id as any)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  measureFilter === tab.id
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredMeasures.map((measure) => {
            const isChecked = checkedIds.includes(measure.id);
            return (
              <div
                key={measure.id}
                className={`p-4 sm:p-5 rounded-2xl border transition-all flex flex-col justify-between gap-3.5 shadow-2xs ${
                  isChecked
                    ? 'bg-emerald-50/60 border-emerald-400'
                    : 'bg-white border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={`text-xs font-mono-code font-bold px-2.5 py-0.5 rounded-md border ${
                        measure.group === 'BASISPRINCIPES'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          : 'bg-sky-50 text-sky-900 border-sky-200'
                      }`}
                    >
                      {measure.code}
                    </span>
                    <span className="text-[11px] font-mono-code text-slate-600 font-semibold">
                      {measure.legalRef}
                    </span>
                  </div>

                  <div
                    onClick={() => toggleChecked(measure.id)}
                    className="flex items-start gap-2.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}}
                      className="mt-1 w-5 h-5 accent-emerald-600 rounded cursor-pointer shrink-0"
                    />
                    <h4 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                      {measure.title}
                    </h4>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {measure.whyItMatters}
                  </p>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <span className="text-[11px] font-mono-code font-bold uppercase text-emerald-800 block">
                      Concrete Actiepunten:
                    </span>
                    <ul className="space-y-1.5">
                      {measure.concreteSteps.map((step, idx) => (
                        <li key={idx} className="text-xs text-slate-800 flex items-start gap-1.5 leading-relaxed">
                          <span className="text-emerald-700 font-mono-code font-bold shrink-0">
                            {idx + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {measure.counteredThreats.map((threatTag) => (
                      <span
                        key={threatTag}
                        className="text-[11px] font-mono-code bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded"
                      >
                        Weert: {threatTag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleChecked(measure.id)}
                    className={`text-xs font-mono-code font-bold cursor-pointer ${
                      isChecked ? 'text-emerald-700' : 'text-sky-700 hover:underline'
                    }`}
                  >
                    {isChecked ? '✓ Ingericht' : '+ Markeer als ingericht'}
                  </button>

                  <a
                    href={measure.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-sky-800 hover:text-sky-950 hover:underline"
                  >
                    <span>{measure.officialLabel}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. DREIGING -> TEGENMAATREGEL MATRIX (GEKOPPELD AAN ACTUELE AANVALLEN) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                <ShieldAlert className="w-5 h-5" />
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Dreiging → Tegenmaatregel Matrix: Welke maatregel stopt welke aanval?
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Directe koppeling tussen actuele Nederlandse/Europese incidenten uit deze monitor en de vereiste NCSC/CWN-verdedigingsmaatregelen:
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'ALL', label: 'Alle Dreigingen' },
              { id: 'RANSOMWARE', label: 'Ransomware' },
              { id: 'EDGE_ZERO_DAYS', label: 'Zero-Days / Edge' },
              { id: 'PHISHING_SESSIES', label: 'Phishing / Sessies' },
              { id: 'SUPPLY_CHAIN', label: 'Keten / DevOps' },
              { id: 'OT_ICS', label: 'OT / Koeling / Camera' },
              { id: 'SPIONAGE_QUANTUM', label: 'Spionage / Quantum' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setMatrixCategory(cat.id as any)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  matrixCategory === cat.id
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredMatrix.map((row) => (
            <div
              key={row.id}
              className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 border border-slate-200 flex flex-col justify-between gap-3.5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-mono-code font-bold px-2.5 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200">
                    {row.categoryLabel}
                  </span>
                  <span className="text-xs font-mono-code font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                    {row.recommendedControl}
                  </span>
                </div>

                <div>
                  <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Actuele voorbeelden: {row.threatExample}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    <strong className="text-slate-800">Aanvalsmethode:</strong> {row.attackPattern}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-2">
                  <span className="text-xs font-mono-code font-bold text-emerald-800 uppercase flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Effectieve NCSC-Tegenmaatregelen</span>
                  </span>
                  <ul className="space-y-1.5">
                    {row.ncscMeasures.map((m, i) => (
                      <li key={i} className="text-xs sm:text-sm text-slate-800 flex items-start gap-2 leading-relaxed">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between gap-2 text-xs font-mono-code text-sky-900 font-semibold flex-wrap">
                <span>CWN Schakel / Bron: {row.cwnChannel}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Snelkoppelingen naar aansluitende tabs */}
        {(onOpenResilienceHub || onOpenVitalInfra) && (
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs sm:text-sm text-slate-700">
              Bekijk ook de regionale kenniscentra (HSD, Brabant House of Cyber, CVD Apeldoorn, DIVD) en de 12 Nederlandse NIS2 vitale sectoren.
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {onOpenResilienceHub && (
                <button
                  type="button"
                  onClick={onOpenResilienceHub}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Weerbaarheid &amp; Kenniscentra</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              )}
              {onOpenVitalInfra && (
                <button
                  type="button"
                  onClick={onOpenVitalInfra}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Building2 className="w-4 h-4" />
                  <span>Vitale Infra (NIS2) &amp; NCSC Status</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
