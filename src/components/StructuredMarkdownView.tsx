import React from 'react';

interface StructuredMarkdownViewProps {
  content: string;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  // Split on inline code `...`, bold **...**, and italic *...*
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono-code text-[0.85em] bg-slate-100 text-slate-900 border border-slate-200 px-1.5 py-0.5 rounded tabular-nums"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-700">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const StructuredMarkdownView: React.FC<StructuredMarkdownViewProps> = ({ content }) => {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i].trim();

    if (!rawLine || rawLine === '---') {
      i += 1;
      continue;
    }

    // Main title heading (### )
    if (rawLine.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3-${i}`}
          className="text-sm sm:text-base font-bold text-slate-900 tracking-tight pb-2 border-b border-slate-200 first:mt-0 mt-2"
        >
          {renderInlineFormatting(rawLine.slice(4).trim())}
        </h3>
      );
      i += 1;
      continue;
    }

    // Section heading (#### )
    if (rawLine.startsWith('#### ')) {
      const headingText = rawLine.slice(5).trim();
      const isSolutionHeading =
        headingText.toLowerCase().includes('oplossing') ||
        headingText.toLowerCase().includes('maatregel') ||
        headingText.toLowerCase().includes('actie') ||
        headingText.toLowerCase().includes('vervolgstap') ||
        headingText.toLowerCase().includes('mitigatie');

      blocks.push(
        <h4
          key={`h4-${i}`}
          className={`text-xs sm:text-sm font-bold tracking-tight pt-2 ${
            isSolutionHeading ? 'text-emerald-800' : 'text-slate-900'
          }`}
        >
          {renderInlineFormatting(headingText)}
        </h4>
      );
      i += 1;
      continue;
    }

    // Bullet list (* , • , - )
    if (/^(\*|•|-)\s+/.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length && /^(\*|•|-)\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(\*|•|-)\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">{renderInlineFormatting(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered action list (1. , 2. , ...)
    if (/^\d+\.\s+/.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-2 text-xs sm:text-sm text-slate-800 leading-relaxed">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2.5 p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/80"
            >
              <span className="font-mono-code tabular-nums text-xs font-bold text-emerald-800 bg-white border border-emerald-200 rounded px-1.5 py-0.5 shrink-0">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span className="flex-1 min-w-0 text-emerald-950">{renderInlineFormatting(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-xs sm:text-sm text-slate-700 leading-relaxed">
        {renderInlineFormatting(rawLine)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-2.5 font-sans">{blocks}</div>;
};
