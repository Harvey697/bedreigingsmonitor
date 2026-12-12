import React, { useState } from 'react';
import {
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  Globe,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  KeyRound,
  Link2,
} from 'lucide-react';

interface HudsonRockUrlHit {
  occurrence: number;
  type: string;
  url: string;
}

interface HudsonRockScanResult {
  domain: string;
  total: number;
  employees: number;
  users: number;
  thirdParties: number;
  employeeUrls: HudsonRockUrlHit[];
  clientUrls: HudsonRockUrlHit[];
  checkedAt: string;
}

const NEMESIIS_NL_VICTIMS_12DEC = [
  'aalbertsinstallaties.nl',
  'alberstrading.nl',
  'mhmmontage.nl',
  'mrtbv.nl',
  'thesnederland.nl',
];

const QUICK_CHECK_DOMAINS = [
  { label: 'philips.com', note: '440 medewerkers' },
  { label: 'jumbo.com', note: '393 medewerkers' },
  { label: 'postnl.nl', note: '161 medewerkers' },
  { label: 'asml.com', note: '103 medewerkers' },
  { label: 'politie.nl', note: '16 medewerkers' },
  { label: 'schiphol.nl', note: '24 medewerkers' },
  { label: 'aalbertsinstallaties.nl', note: 'NemesIIS 12 dec' },
];

export const HudsonRockDomainScanner: React.FC = () => {
  const [domainInput, setDomainInput] = useState<string>('philips.com');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<HudsonRockScanResult | null>(null);

  const normalizeDomain = (raw: string): string =>
    raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .split(':')[0];

  const runHudsonRockCheck = async (targetRaw?: string) => {
    const cleanDomain = normalizeDomain(targetRaw ?? domainInput);
    setDomainInput(cleanDomain);
    if (!cleanDomain || !/^[a-z0-9][a-z0-9.-]{1,120}\.[a-z]{2,12}$/.test(cleanDomain)) {
      setErrorMsg('Voer een geldig Nederlands of zakelijk domein in (bijv. bedrijf.nl of philips.com).');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const apiRes = await fetch(`/api/threats/hudsonrock?domain=${encodeURIComponent(cleanDomain)}`, {
        cache: 'no-store',
      });
      if (apiRes.ok) {
        const payload = await apiRes.json();
        if (payload?.success) {
          setResult({
            domain: payload.domain,
            total: Number(payload.total || 0),
            employees: Number(payload.employees || 0),
            users: Number(payload.users || 0),
            thirdParties: Number(payload.thirdParties || 0),
            employeeUrls: Array.isArray(payload.employeeUrls) ? payload.employeeUrls : [],
            clientUrls: Array.isArray(payload.clientUrls) ? payload.clientUrls : [],
            checkedAt: payload.checkedAt || new Date().toISOString(),
          });
          setIsLoading(false);
          return;
        }
      }

      // Direct browser fallback to Cavalier OSINT API if API proxy is unreachable
      const directRes = await fetch(
        `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=${encodeURIComponent(cleanDomain)}`,
        { cache: 'no-store' }
      );
      if (directRes.ok) {
        const directJson = await directRes.json();
        setResult({
          domain: cleanDomain,
          total: Number(directJson?.total || 0),
          employees: Number(directJson?.employees || 0),
          users: Number(directJson?.users || 0),
          thirdParties: Number(directJson?.third_parties || 0),
          employeeUrls: Array.isArray(directJson?.data?.employees_urls)
            ? directJson.data.employees_urls.slice(0, 8)
            : [],
          clientUrls: Array.isArray(directJson?.data?.clients_urls)
            ? directJson.data.clients_urls.slice(0, 6)
            : [],
          checkedAt: new Date().toISOString(),
        });
        setIsLoading(false);
        return;
      }

      setErrorMsg(`Hudson Rock gaf tijdelijk geen resultaat terug voor ${cleanDomain}. Probeer het over enkele seconden opnieuw.`);
    } catch {
      setErrorMsg('Kon de Hudson Rock Cavalier OSINT API momenteel niet bereiken.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
              <KeyRound className="w-4 h-4" />
            </span>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
              Hudson Rock Cavalier — Live Infostealer Domeincheck (NL Bedrijven)
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-slate-600">
            Controleer live via Hudson Rock (<code className="font-mono-code text-rose-700">cavalier.hudsonrock.com</code>) hoeveel medewerkers, klantaccounts en VPN/OWA-portalen van een domein in infostealer-logs voorkomen.
          </p>
        </div>
        <a
          href="https://www.infostealers.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900 underline shrink-0"
        >
          <span>Hudson Rock / InfoStealers.com</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Actueel 12 dec 2026 NemesIIS NL Alert */}
      <div className="p-3.5 rounded-xl bg-rose-50/90 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-800 uppercase tracking-wide">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Hudson Rock NemesIIS Rapport (12 december 2026) · 5 NL-bedrijven getroffen</span>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            In het onderzoek naar 527 gecompromitteerde IIS-hosts (273 organisaties) staan 5 Nederlandse domeinen als getroffen vermeld:{' '}
            <span className="font-mono-code font-semibold text-rose-900">
              {NEMESIIS_NL_VICTIMS_12DEC.join(', ')}
            </span>
          </p>
        </div>
        <a
          href="https://www.infostealers.com/article/inside-a-second-nemesiis-attack-operation-527-compromised-hosts-across-273-organizations/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-rose-100 border border-rose-300 text-rose-800 text-xs font-bold transition-colors shrink-0"
        >
          <span>Bekijk rapport</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Live Domeinzoeker */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runHudsonRockCheck();
        }}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="Voer domein in (bijv. bedrijf.nl, philips.com, postnl.nl)..."
            aria-label="Domeinnaam voor Hudson Rock scan"
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 text-sm focus:outline-none focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
        <button
          type="submit"
          disabled={isLoading}
          className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{isLoading ? 'Scannen...' : 'Check Domein (Live)'}</span>
        </button>
      </form>

      {/* Snelle NL-bedrijven selectie */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-mono-code text-slate-500 mr-1">Sneltest NL:</span>
        {QUICK_CHECK_DOMAINS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => runHudsonRockCheck(item.label)}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-mono-code transition-colors cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Live Scan Resultaat */}
      {result && (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {result.employees > 0 || result.total > 0 ? (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              )}
              <h4 className="text-sm sm:text-base font-extrabold text-slate-900 font-mono-code">
                {result.domain}
              </h4>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                  result.employees > 0
                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                    : result.total > 0
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}
              >
                {result.employees > 0
                  ? 'MEDEWERKER-LOGS GEVONDEN'
                  : result.total > 0
                  ? 'GEBRUIKERS-LOGS GEVONDEN'
                  : 'GEEN INFECTIES BEKEND'}
              </span>
            </div>
            <span className="text-[11px] font-mono-code text-slate-500">
              Live geraadpleegd: {new Date(result.checkedAt).toLocaleTimeString('nl-NL')} CET
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <div className="text-[11px] font-mono-code text-slate-500">Medewerkers (Intern)</div>
              <div className={`text-xl font-extrabold mt-0.5 ${result.employees > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {result.employees.toLocaleString('nl-NL')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <div className="text-[11px] font-mono-code text-slate-500">Gebruikers / Klanten</div>
              <div className="text-xl font-extrabold text-slate-900 mt-0.5">
                {result.users.toLocaleString('nl-NL')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <div className="text-[11px] font-mono-code text-slate-500">Third-Party Apps</div>
              <div className="text-xl font-extrabold text-amber-700 mt-0.5">
                {result.thirdParties.toLocaleString('nl-NL')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white border border-slate-200">
              <div className="text-[11px] font-mono-code text-slate-500">Totaal Blootgesteld</div>
              <div className="text-xl font-extrabold text-slate-900 mt-0.5">
                {result.total.toLocaleString('nl-NL')}
              </div>
            </div>
          </div>

          {(result.employeeUrls.length > 0 || result.clientUrls.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {result.employeeUrls.length > 0 && (
                <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Link2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Blootgestelde Medewerker- &amp; VPN-portalen</span>
                  </div>
                  <ul className="space-y-1.5">
                    {result.employeeUrls.map((hit, idx) => (
                      <li
                        key={`${hit.url}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs font-mono-code bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200"
                      >
                        <span className="truncate text-slate-700" title={hit.url}>
                          {hit.url}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold shrink-0">
                          {hit.occurrence}x
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.clientUrls.length > 0 && (
                <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Users className="w-3.5 h-3.5 text-sky-600" />
                    <span>Blootgestelde Klant- &amp; Portaal-URL&apos;s</span>
                  </div>
                  <ul className="space-y-1.5">
                    {result.clientUrls.map((hit, idx) => (
                      <li
                        key={`${hit.url}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs font-mono-code bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200"
                      >
                        <span className="truncate text-slate-700" title={hit.url}>
                          {hit.url}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold shrink-0">
                          {hit.occurrence}x
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {result.total === 0 && (
            <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium">
              <Globe className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Hudson Rock Cavalier meldt op dit moment geen gecompromitteerde werknemers- of klantlogins voor {result.domain}.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
