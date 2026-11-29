// Listening at the wheel: the screen dark and kept on, three big buttons
// (previous section, pause, next section) that the car's buttons work too,
// and «نشان» for the word being heard. No script to read.

import React, { useCallback, useEffect, useRef } from 'react';
import type { Settings } from '../../types';
import { sectionStart, type PodcastEpisode, type PodcastStep } from '../../services/podcast';
import type { ReadAloudVoice } from '../../services/readAloud';
import { useWakeLock } from '../driving/useDriveAudio';
import { useStepPlayer } from './useStepPlayer';
import { fa, Icon } from '../common/ui';

export const DrivePlayer: React.FC<{
  episode: PodcastEpisode;
  steps: PodcastStep[];
  initialStep: number;
  settings: Settings;
  voice: ReadAloudVoice;
  guestVoice?: string;
  onSavePosition: (step: number) => void;
  onFlagCard: (cardId: string) => void;
  onEnd: () => void;
  onExit: () => void;
}> = ({ episode, steps, initialStep, settings, voice, guestVoice, onSavePosition, onFlagCard, onEnd, onExit }) => {
  const player = useStepPlayer({ steps, initialIndex: initialStep, rate: settings.driveRate || 1, voice, settings, guestVoice, onEnd });
  const { index, paused } = player;
  useWakeLock(!paused);

  const step = steps[Math.min(index, steps.length - 1)];
  const section = step?.section ?? 0;
  const sections = episode.segments.filter(s => s.kind === 'section') as { kind: 'section'; title: string }[];
  const word = step?.cardId ? episode.words.find(w => w.cardId === step.cardId) : undefined;

  // Kept for every device at each new section and on pause (through a ref,
  // so a step of its own is not a save).
  const save = useRef(() => onSavePosition(index));
  save.current = () => onSavePosition(Math.min(index, steps.length - 1));
  useEffect(() => { save.current(); }, [section]);

  const togglePause = useCallback(() => {
    if (paused) player.play();
    else { player.pause(); save.current(); }
  }, [paused, player]);
  const jump = useCallback((direction: -1 | 1) => player.jumpTo(sectionStart(steps, index, direction)), [player, steps, index]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({ title: episode.title, artist: 'پادکست واژه‌ها · واژه‌خوان' });
      ms.playbackState = paused ? 'paused' : 'playing';
      ms.setActionHandler('play', () => { if (paused) togglePause(); });
      ms.setActionHandler('pause', () => { if (!paused) togglePause(); });
      ms.setActionHandler('previoustrack', () => jump(-1));
      ms.setActionHandler('nexttrack', () => jump(1));
    } catch { /* partly supported */ }
    return () => {
      try {
        for (const a of ['play', 'pause', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) ms.setActionHandler(a, null);
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch { /* partly supported */ }
    };
  }, [episode.title, paused, togglePause, jump]);

  const box = 'rounded-2xl border border-slate-800 bg-slate-900/70';
  return (
    <div dir="rtl" className="min-h-screen bg-[#0B110F] text-slate-100 font-fa p-4 sm:p-6 flex flex-col gap-5">
      <header className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => { player.haltAudio(); save.current(); onExit(); }} className="min-h-[48px] px-4 rounded-2xl bg-slate-800 font-bold inline-flex items-center gap-2"><Icon.Back size={18} />پایان</button>
        <div className="text-left min-w-0">
          <p dir="ltr" className="font-en font-bold truncate">{episode.title}</p>
          <p className="text-xs text-slate-400">
            {sections[section]?.title ? <bdi dir="ltr" className="font-en">{sections[section].title}</bdi> : null} · بخش {fa(section + 1)} از {fa(Math.max(1, sections.length))}
          </p>
        </div>
      </header>

      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div className="h-full bg-brand-500" style={{ width: `${Math.round((index / Math.max(1, steps.length)) * 100)}%` }} />
      </div>

      <section className={`${box} flex-1 min-h-[30vh] p-5 flex flex-col justify-center gap-3`}>
        {step?.kind === 'pause'
          ? <p className="text-center text-2xl text-slate-300">… در ذهنت جواب بده …</p>
          : <p dir={step?.lang === 'fa-IR' ? 'rtl' : 'ltr'} className={`${step?.lang === 'fa-IR' ? 'font-fa' : 'font-read'} text-2xl sm:text-3xl leading-relaxed ${step?.slow ? 'font-bold text-center text-4xl' : ''}`}>{step?.text}</p>}
        {step?.speaker === 'B' && <p className="text-xs text-slate-500 text-center">گوینده دوم</p>}
      </section>

      <div className="grid grid-cols-3 gap-3">
        <button type="button" onClick={() => jump(-1)} aria-label="بخش قبلی" className="min-h-[88px] rounded-2xl bg-slate-900 border border-slate-800 font-extrabold text-lg">قبلی</button>
        <button type="button" onClick={togglePause} aria-label={paused ? 'ادامه پخش' : 'مکث پخش'} className="min-h-[88px] rounded-2xl bg-brand-600 text-white font-extrabold text-xl inline-flex items-center justify-center gap-2">
          {paused ? <Icon.Speaker size={26} /> : <Icon.Pause size={26} />}{paused ? 'ادامه' : 'مکث'}
        </button>
        <button type="button" onClick={() => jump(1)} aria-label="بخش بعدی" className="min-h-[88px] rounded-2xl bg-slate-900 border border-slate-800 font-extrabold text-lg">بعدی</button>
      </div>
      <button type="button" disabled={!word} onClick={() => word && onFlagCard(word.cardId)}
        className="w-full min-h-[88px] rounded-3xl bg-amber-500 text-slate-950 font-extrabold text-xl inline-flex items-center justify-center gap-3 disabled:opacity-30">
        <Icon.Bookmark size={24} />{word ? <>نشان «<bdi dir="ltr" className="font-en">{word.word}</bdi>» برای بعد از رانندگی</> : 'نشان واژه'}
      </button>
    </div>
  );
};
