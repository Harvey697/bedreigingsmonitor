import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  Loader2,
  Copy,
  Check,
  Download,
  Bot,
  RefreshCw,
} from 'lucide-react';
import { DarkwebChatterItem, ThreatItem } from '../types/threat';
import { buildCleanCtiAnalysis } from '../utils/threatReportBuilder';
import { StructuredMarkdownView } from './StructuredMarkdownView';

interface AiThreatAnalystModalProps {
  threat: ThreatItem | null;
  chatterItem?: DarkwebChatterItem | null;
  isOpen: boolean;
  onClose: () => void;
}

export const AiThreatAnalystModal: React.FC<AiThreatAnalystModalProps> = ({
  threat,
  chatterItem,
  isOpen,
  onClose,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [analysisText, setAnalysisText] = useState<string>('');
  const [userPrompt, setUserPrompt] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [sourceUsed, setSourceUsed] = useState<string>('');

  useEffect(() => {
    if (isOpen && (threat || chatterItem)) {
      generateAnalysis('');
    }
  }, [isOpen, threat, chatterItem]);

  if (!isOpen) return null;

  const currentThreatName = threat ? threat.title : chatterItem ? chatterItem.topicTitle : 'Onbekende Dreiging';
  const currentActor = threat ? threat.threatActor : chatterItem ? chatterItem.actorAffiliation : 'Onbekend';
  const currentOrigin = threat ? threat.originCountry : chatterItem ? chatterItem.originCountry : 'Onbekend';
  const currentSector = threat ? threat.targetSector : chatterItem ? chatterItem.targetedSectorOrRegion : 'Digitale Infrastructuur';
  const currentVictim = threat ? threat.targetVictim : chatterItem ? chatterItem.targetedSectorOrRegion : currentSector;
  const currentVector = threat ? threat.attackVector : chatterItem ? chatterItem.detectedTactic : 'Gerichte exploitatie';
  const currentMitre = threat?.mitreTechniques || [];
  const currentIocs = threat?.iocs;
  const currentVolume = threat ? threat.dataVolume : chatterItem ? chatterItem.priceListed : '';
  const currentRansom = threat ? threat.ransomDemanded : chatterItem ? chatterItem.priceListed : '';
  const currentDesc = threat ? threat.description : chatterItem ? chatterItem.excerpt : '';

  const CLOUD_BACKEND_ORIGIN = 'https://ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app';

  const getDynamicQuickQuestions = (): string[] => {
    const combined = `${currentThreatName} ${currentActor} ${currentVector} ${currentDesc}`.toLowerCase();
    if (
      combined.includes('aivd') ||
      combined.includes('laundry bear') ||
      combined.includes('void blizzard') ||
      combined.includes('simone smit') ||
      combined.includes('akerboom') ||
      combined.includes('quantum') ||
      combined.includes('edge device')
    ) {
      return [
        'Hoe brak Laundry Bear (Void Blizzard) in bij de Nederlandse Politie?',
        'Hoe zetten Chinese staatshackers AI in tegen edge devices en ASML?',
        'Wat houdt de AIVD-waarschuwing voor quantumcomputers in?',
      ];
    }
    if (combined.includes('kushner') || combined.includes('princes and thieves')) {
      return [
        'Hoe wist de MIVD (JSCU) de GRU iPhone X zero-day te reverse-engineeren?',
        'Wat is de reactie van Defensie en de rol van de Commissie-Stiekem?',
        'Hoe beschermen bestuurders zich tegen zero-day screen mirroring?',
      ];
    }
    if (combined.includes('mivd') || combined.includes('reesink') || combined.includes('camera') || combined.includes('coathanger') || combined.includes('signal')) {
      return [
        'Hoe beveiligen we IP-camera’s langs logistieke routes tegen AI-spionage?',
        'Hoe voorkom je overname van Signal of WhatsApp via QR-koppeling?',
        'Hoe controleer je FortiGate firewalls op de Chinese COATHANGER rootkit?',
      ];
    }
    if (combined.includes('php') || combined.includes('php2shell') || combined.includes('109618') || combined.includes('109619')) {
      return [
        'Waarom is het herstarten van PHP-FPM workers na de update verplicht?',
        'Hoe stelen aanvallers API-sleutels uit het RAM-geheugen (CVE-2026-109619)?',
        'Wat moeten beheerders met oudere PHP 5.4 t/m 8.1 servers nu doen?',
      ];
    }
    if (combined.includes('pepijn') || combined.includes('shinyhunters') || combined.includes('umbreon')) {
      return [
        'Wat onthulden de Signal-chats bij de arrestatie van Pepijn van der Stap?',
        'Hoe beschermen we Snowflake en Salesforce tegen ShinyHunters?',
        'Welke rol speelden onderhandelaars rond afpersingssite Shinywire?',
      ];
    }
    if (combined.includes('philips') || combined.includes('windchill') || combined.includes('cl0p')) {
      return [
        'Welke data zat er in de 13,5 GB Philips-dump en zijn ziekenhuizen veilig?',
        'Hoe patchen en isoleren we PTC Windchill tegen CVE-2026-12569?',
        'Welke phishing-risico’s ontstaan door gelekte IT-documentatie?',
      ];
    }
    return [
      `Welke concrete maatregelen stoppen ${currentVector.slice(0, 38)}?`,
      `Welke logs en IoC’s controleren we voor ${currentActor.slice(0, 26)}?`,
      `Wat zijn de gevolgen en meldplichten voor ${currentVictim.slice(0, 28)}?`,
    ];
  };

  const generateAnalysis = async (customQuestion?: string) => {
    const activeQuestion = (customQuestion !== undefined ? customQuestion : userPrompt).trim();
    setLoading(true);
    setAnalysisText('');

    const isLocalOrRunApp =
      typeof window !== 'undefined' &&
      (window.location.hostname.includes('run.app') ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1');

    const endpointUrl = isLocalOrRunApp
      ? '/api/gemini/analyze-threat'
      : `${CLOUD_BACKEND_ORIGIN}/api/gemini/analyze-threat`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const response = await fetch(endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threatName: currentThreatName,
          threatActor: currentActor,
          origin: currentOrigin,
          targetSector: currentSector,
          targetVictim: currentVictim,
          targetLocation: threat?.targetLocation || 'Nederland',
          timestamp: threat?.timestamp || chatterItem?.timestamp || 'Recent gemeld',
          attackVector: currentVector,
          mitreTechniques: currentMitre,
          iocs: currentIocs,
          dataVolume: currentVolume,
          ransomDemanded: currentRansom,
          description: currentDesc,
          userPrompt: activeQuestion,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = await response.json();
        if (data && data.analysis) {
          setAnalysisText(data.analysis);
          setSourceUsed(data.source || 'gemini-4-hydrogen');
          setLoading(false);
          return;
        }
      }
    } catch {
      // fallback to clean structured CTI analysis below
    }

    const cleanIntel = buildCleanCtiAnalysis({
      threat,
      threatName: currentThreatName,
      threatActor: currentActor,
      origin: currentOrigin,
      targetSector: String(currentSector),
      targetVictim: currentVictim,
      targetLocation: threat?.targetLocation || 'Nederland',
      timestamp: threat?.timestamp || chatterItem?.timestamp || 'Recent gemeld',
      attackVector: currentVector,
      mitreTechniques: currentMitre,
      iocs: currentIocs,
      dataVolume: currentVolume,
      ransomDemanded: currentRansom,
      description: currentDesc,
      userPrompt: activeQuestion,
    });
    setAnalysisText(cleanIntel);
    setSourceUsed('ncsc-cti-engine');
    setLoading(false);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(analysisText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([analysisText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `NCSC-Threat-Advisory-${currentActor.replace(/\s+/g, '-')}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (userPrompt.trim()) {
      const q = userPrompt.trim();
      setUserPrompt('');
      generateAnalysis(q);
    }
  };

  const engineLabel = sourceUsed.includes('ncsc')
    ? 'NCSC / MIVD Dossier Engine'
    : 'AI Threat Intelligence Engine';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl relative overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-600 mb-0.5">
                <span className="font-semibold text-emerald-700">{engineLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{currentActor}</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                NCSC / MIVD Cyber Threat Intelligence Analyst
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Beknopte kernanalyse zonder herhaling — oorzaak, impact en gerichte maatregelen
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Sluiten"
            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Target Profile Summary */}
        <div className="mt-3.5 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
          <div className="min-w-0 truncate">
            <span className="text-slate-500">Onderzoeksobject: </span>
            <strong className="text-slate-900">{currentThreatName}</strong>
          </div>
          <div className="font-mono-code tabular-nums text-xs font-semibold text-slate-700 shrink-0">
            {currentVictim} · {currentOrigin}
          </div>
        </div>

        {/* Structured Analysis Output Box */}
        <div className="mt-3.5 flex-1 overflow-y-auto bg-white border border-slate-200 rounded-xl p-4 sm:p-5 selection:bg-rose-600 selection:text-white relative min-h-[220px]">
          {loading ? (
            <div className="h-full min-h-[200px] flex flex-col items-center justify-center gap-3 text-slate-600">
              <Loader2 className="w-6 h-6 animate-spin text-rose-600" />
              <div className="text-xs sm:text-sm font-medium text-center">
                Heldere dossieranalyse &amp; concrete maatregelen opstellen...
              </div>
            </div>
          ) : analysisText ? (
            <StructuredMarkdownView content={analysisText} />
          ) : (
            <p className="text-sm text-slate-600">Geen analyse beschikbaar.</p>
          )}
        </div>

        {/* 1-Click Dynamic Follow-up Questions */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {getDynamicQuickQuestions().map((presetQ) => (
            <button
              key={presetQ}
              type="button"
              disabled={loading}
              onClick={() => generateAnalysis(presetQ)}
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 transition-colors cursor-pointer text-left min-h-[36px]"
            >
              {presetQ}
            </button>
          ))}
        </div>

        {/* Custom Analyst Query Bar */}
        <form onSubmit={handleCustomSubmit} className="mt-3 flex items-center gap-2">
          <input
            type="text"
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            placeholder="Stel gerichte vraag (bv: 'Wat moeten beheerders direct patchen?')"
            className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:bg-white focus:border-slate-900 transition-colors font-sans min-h-[42px]"
          />
          <button
            type="submit"
            disabled={loading || !userPrompt.trim()}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs sm:text-sm transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer min-h-[42px] whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Verstuur</span>
          </button>
        </form>

        {/* Footer actions */}
        <div className="mt-3.5 pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              onClick={() => generateAnalysis('')}
              disabled={loading}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Volledig dossier</span>
            </button>

            <button
              onClick={handleDownloadTxt}
              disabled={loading || !analysisText}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold border border-slate-300 transition-colors min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>

          <button
            onClick={handleCopy}
            disabled={loading || !analysisText}
            className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Gekopieerd!' : 'Kopieer Rapport'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
