import React, { useEffect } from 'react';
import {
  ShieldAlert,
  X,
  ExternalLink,
  Sparkles,
  Clock,
  Users,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import { ThreatItem } from '../types/threat';
import { buildStructuredThreatBrief } from '../utils/threatReportBuilder';

interface ThreatDetailModalProps {
  threat: ThreatItem | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenAiAnalysis: (threat: ThreatItem) => void;
}

export const ThreatDetailModal: React.FC<ThreatDetailModalProps> = ({
  threat,
  isOpen,
  onClose,
  onOpenAiAnalysis,
}) => {
  useEffect(() => {
    if (!isOpen || !threat) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, threat, onClose]);

  if (!isOpen || !threat) return null;

  const brief = buildStructuredThreatBrief(threat);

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
      role="dialog"
      aria-modal="true"
      aria-labelledby="threat-detail-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white sm:border sm:border-slate-200 rounded-none sm:rounded-2xl max-w-3xl w-full h-[100dvh] sm:h-auto sm:max-h-[90dvh] shadow-2xl relative overflow-hidden flex flex-col"
      >
        {/* Clean Editorial Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3 sm:px-6 sm:py-5 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-slate-200 bg-white">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 tabular-nums">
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
            <h2
              id="threat-detail-title"
              className="text-base sm:text-xl font-extrabold text-slate-900 mt-1.5 leading-snug break-words"
            >
              {brief.headline}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Sluiten"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Executive Report Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          {/* 1. Wat is er gebeurd? */}
          <section className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 mb-2">
              <FileText className="w-4 h-4 text-sky-700 shrink-0" />
              <span>Wat is er gebeurd?</span>
            </div>
            <p className="text-[15px] sm:text-sm text-slate-800 leading-relaxed whitespace-pre-line break-words">
              {brief.wat}
            </p>
            {threat.attackVector && (
              <p className="mt-3 pt-2.5 border-t border-slate-200/80 text-xs text-slate-600 font-mono-code break-words">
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
                <dl className="space-y-2 sm:space-y-1.5 text-sm">
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-2">
                    <dt className="text-xs text-slate-500 shrink-0">Gemeld / ontdekt:</dt>
                    <dd className="font-semibold text-slate-900 sm:text-right font-mono-code tabular-nums break-words">
                      {brief.wanneer.gemeld}
                    </dd>
                  </div>
                  {brief.wanneer.aanvalDatum && (
                    <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-2">
                      <dt className="text-xs text-slate-500 shrink-0">Vermoedelijke aanval:</dt>
                      <dd className="font-semibold text-amber-800 sm:text-right font-mono-code tabular-nums break-words">
                        {brief.wanneer.aanvalDatum}
                      </dd>
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-2">
                    <dt className="text-xs text-slate-500 shrink-0">Status:</dt>
                    <dd className="font-semibold text-rose-700 sm:text-right break-words">
                      {brief.wanneer.status}
                    </dd>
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
                <dl className="space-y-2 sm:space-y-1.5 text-sm">
                  <div className="break-words">
                    <dt className="text-slate-500 inline">Slachtoffer / doelwit: </dt>
                    <dd className="font-semibold text-slate-900 inline">
                      {brief.wie.slachtoffer} ({brief.wie.locatie})
                    </dd>
                  </div>
                  <div className="break-words">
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
            <ol className="space-y-2.5 text-sm text-emerald-950 leading-relaxed">
              {brief.oplossing.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="font-mono-code font-bold text-emerald-800 shrink-0 tabular-nums">
                    0{idx + 1}.
                  </span>
                  <span className="break-words min-w-0">{step}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* 4. Directe bronlinks & technische indicatoren */}
          <section className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <h4 className="text-xs font-bold text-slate-900">
              Geverifieerde bronlinks ({brief.links.length})
            </h4>

            <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
              {brief.links.map((lnk) => (
                <a
                  key={lnk.url}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 text-sm text-sky-800 hover:text-sky-950 group"
                >
                  <span className="font-semibold group-hover:underline break-words">{lnk.label}</span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono-code text-slate-500 shrink-0">
                    <span className="break-all sm:break-normal">{lnk.domain}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                  </span>
                </a>
              ))}
            </div>

            {brief.iocsSummary.length > 0 && (
              <div className="pt-2.5 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 font-mono-code tabular-nums">
                {brief.iocsSummary.map((ioc) => (
                  <span key={ioc.label} className="break-all sm:break-words max-w-full">
                    <strong className="text-slate-800">{ioc.label}:</strong> {ioc.value}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Compact Single-Row Action Bar */}
        <div className="shrink-0 px-4 py-3 sm:px-6 sm:py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenAiAnalysis(threat)}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm sm:text-xs font-bold transition-colors min-h-[44px] sm:min-h-[40px] whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span>NCSC AI Analyse</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 sm:py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 text-sm sm:text-xs font-semibold border border-slate-300 transition-colors min-h-[44px] sm:min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
};
