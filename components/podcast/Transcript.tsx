// The episode's script, section by section; the line being heard is marked
// and kept in view, and a tap on a line plays from there.

import React, { useEffect, useRef } from 'react';
import type { TranscriptSection } from '../../services/podcast';

export const Transcript: React.FC<{
  sections: TranscriptSection[];
  current: number; // the step playing
  onJump?: (step: number) => void;
  follow?: boolean; // keep the current line in view
}> = ({ sections, current, onJump, follow = true }) => {
  const lines = sections.flatMap(s => s.lines);
  // The line playing: the last one that starts at or before the current step.
  let active = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].step <= current) active = lines[i].step;
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (follow) activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active, follow]);

  return (
    <div className="flex flex-col gap-5">
      {sections.map((section, si) => (
        <section key={si} className="flex flex-col gap-1.5">
          {section.title && <h3 dir="ltr" className="font-en text-xs font-bold uppercase tracking-wide text-slate-400 text-left">{section.title}</h3>}
          {section.lines.map(line => {
            const isActive = line.step === active;
            return (
              <button key={line.step} type="button" ref={isActive ? activeRef : undefined} onClick={() => onJump?.(line.step)} disabled={!onJump}
                aria-current={isActive ? 'true' : undefined}
                className={`text-left rounded-xl px-3 py-2 transition-colors ${isActive ? 'bg-brand-900/60 ring-1 ring-brand-500' : 'hover:bg-slate-800/60'}`}>
                {line.kind === 'pause' ? (
                  <span className="block text-right text-sm text-slate-500">… مکث برای جواب در ذهن …</span>
                ) : line.kind === 'word' ? (
                  <span dir="ltr" className="flex flex-wrap items-baseline gap-x-3">
                    <span dir="ltr" className="font-read text-lg font-bold text-amber-300">{line.text}</span>
                    {line.meaningFa && <span dir="rtl" className="font-fa text-sm text-slate-300">{line.meaningFa}</span>}
                  </span>
                ) : (
                  <span dir="ltr" className="block font-read text-base leading-relaxed text-slate-100">
                    {line.speaker === 'B' && <span className="font-en text-xs font-bold text-sky-300 mr-2">B</span>}
                    {line.speaker === 'A' && sections.some(s => s.lines.some(l => l.speaker === 'B')) && <span className="font-en text-xs font-bold text-emerald-300 mr-2">A</span>}
                    {line.text}
                  </span>
                )}
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
};
