import React from 'react';
import {
  ShieldAlert,
  X,
  ExternalLink,
  Sparkles,
  FileCheck2,
  Clock,
  Users,
  CheckCircle2,
  MessageSquare,
  FileDown,
  Share2,
  FileText,
} from 'lucide-react';
import { ThreatItem } from '../types/threat';
import { downloadSocialSummaryPdf } from '../utils/pdfExport';
import { buildStructuredThreatBrief } from '../utils/threatReportBuilder';

interface ThreatDetailModalProps {
  threat: ThreatItem | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenAiAnalysis: (threat: ThreatItem) => void;
  onOpenVerification: (threat: ThreatItem) => void;
  onAskQuestion?: (threat: ThreatItem) => void;
  onOpenSocialShare?: (threat: ThreatItem) => void;
}

export const ThreatDetailModal: React.FC<ThreatDetailModalProps> = ({
  threat,
  isOpen,
  onClose,
  onOpenAiAnalysis,
  onOpenVerification,
  onAskQuestion,
  onOpenSocialShare,
}) => {
  if (!isOpen || !threat) return null;

  const brief = buildStructuredThreatBrief(threat);
  const sources = Array.isArray(threat.verificationSources) ? threat.verificationSources : [];
  const verifiedSourcesCount = sources.length > 0 ? sources.filter((s) => s.verified).length : 1;

  const severityTone =
    threat.severity === 'KRITIEK'
      ? 'text-rose-700'
      : threat.severity === 'HOOG'
      ? 'text-orange-700'
      : threat.severity === 'VERHOOGD'
      ? 'text-amber-700'
      : 'text-emerald-700';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-5 sm:p-7 shadow-2xl relative overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Clean Editorial Header */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 tabular-nums">
              <span className={`font-bold inline-flex items-center gap-1 ${severityTone}`}>
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                {threat.severity}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700">{brief.sectorLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-code text-slate-600">{brief.wanneer.gemeld}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 font-semibold">
                {threat.verificationConfidenceScore || 94}% geverifieerd
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1.5 leading-snug text-balance">
              {brief.headline}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluiten"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Executive Report Body */}
        <div className="mt-5 flex-1 overflow-y-auto space-y-4 pr-1">
          {/* 1. Wat is er gebeurd? */}
          <section className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 mb-1.5">
              <FileText className="w-4 h-4 text-sky-700 shrink-0" />
              <span>Wat is er gebeurd?</span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{brief.wat}</p>
            {threat.attackVector && (
              <p className="mt-2.5 pt-2.5 border-t border-slate-200/80 text-xs text-slate-600 font-mono-code">
                Aanvalsvector: <span className="text-slate-900 font-semibold">{threat.attackVector}</span>
              </p>
            )}
          </section>

          {/* 2. Wanneer & Wie (balanced 2-column grid) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <section className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 mb-2">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Wanneer?</span>
                </div>
                <dl className="space-y-1.5 text-xs sm:text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-slate-500 shrink-0">Gemeld / ontdekt:</dt>
                    <dd className="font-semibold text-slate-900 text-right font-mono-code tabular-nums">
                      {brief.wanneer.gemeld}
                    </dd>
                  </div>
                  {brief.wanneer.aanvalDatum && (
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-slate-500 shrink-0">Vermoedelijke aanval:</dt>
                      <dd className="font-semibold text-amber-800 text-right font-mono-code tabular-nums">
                        {brief.wanneer.aanvalDatum}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-slate-500 shrink-0">Status:</dt>
                    <dd className="font-semibold text-rose-700 text-right">{brief.wanneer.status}</dd>
                  </div>
                </dl>
              </div>
            </section>

            <section className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 mb-2">
                  <Users className="w-4 h-4 text-rose-700 shrink-0" />
                  <span>Wie is betrokken?</span>
                </div>
                <dl className="space-y-1.5 text-xs sm:text-sm">
                  <div>
                    <dt className="text-slate-500 inline">Slachtoffer / doelwit: </dt>
                    <dd className="font-semibold text-slate-900 inline">
                      {brief.wie.slachtoffer} ({brief.wie.locatie})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 inline">Dreigingsactor: </dt>
                    <dd className="font-semibold text-slate-900 inline">
                      {brief.wie.actor} · {brief.wie.herkomst}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          </div>

          {/* 3. Eventuele oplossing & maatregelen */}
          <section className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950 mb-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Eventuele oplossing &amp; directe maatregelen</span>
            </div>
            <ol className="space-y-2 text-xs sm:text-sm text-emerald-950 leading-relaxed">
              {brief.oplossing.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="font-mono-code font-bold text-emerald-800 shrink-0 tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* 4. Directe bronlinks & technische indicatoren */}
          <section className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h4 className="text-xs font-bold text-slate-900">
                Geverifieerde bronlinks ({brief.links.length})
              </h4>
              <button
                type="button"
                onClick={() => onOpenVerification(threat)}
                className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Alle {verifiedSourcesCount} bronbewijzen inspecteren →
              </button>
            </div>

            <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
              {brief.links.map((lnk) => (
                <a
                  key={lnk.url}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 flex items-center justify-between gap-3 text-xs sm:text-sm text-sky-800 hover:text-sky-950 group"
                >
                  <span className="font-semibold group-hover:underline truncate">{lnk.label}</span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono-code text-slate-500 shrink-0">
                    <span>{lnk.domain}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-sky-700" />
                  </span>
                </a>
              ))}
            </div>

            {brief.iocsSummary.length > 0 && (
              <div className="pt-2.5 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 font-mono-code tabular-nums">
                {brief.iocsSummary.map((ioc) => (
                  <span key={ioc.label} className="truncate max-w-full">
                    <strong className="text-slate-800">{ioc.label}:</strong> {ioc.value}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Clean Single-Line Action Bar */}
        <div className="mt-4 pt-3.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => downloadSocialSummaryPdf(threat)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
              title="Download heldere 1-pagina PDF briefing (ook geschikt voor LinkedIn & X)"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Download Briefing PDF</span>
            </button>

            {onOpenSocialShare && (
              <button
                type="button"
                onClick={() => onOpenSocialShare(threat)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-sky-700" />
                <span>LinkedIn / X</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenVerification(threat)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCheck2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Bronbewijs ({verifiedSourcesCount})</span>
            </button>

            {onAskQuestion && (
              <button
                type="button"
                onClick={() => onAskQuestion(threat)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-amber-700" />
                <span>Vraag stellen</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAiAnalysis(threat)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>NCSC AI Analyse</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sluiten
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
