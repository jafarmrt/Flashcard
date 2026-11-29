// Listening to an episode anywhere but at the wheel: the script on screen
// with the line being heard marked, a bar to go to any moment, ten seconds
// back or forward, and the speed. With the episode's sound file
// (services/podcastAudio) every second can be reached and the file can be
// saved; without it (the device's voice, or no file made yet) the time is
// estimated and a jump starts the sentence it lands in.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Settings } from '../../types';
import {
  clockOf, estimatedDurations, stepAtTime, timelineOf, transcriptOf,
  type PodcastEpisode, type PodcastStep,
} from '../../services/podcast';
import type { ReadAloudVoice } from '../../services/readAloud';
import { useStepPlayer } from './useStepPlayer';
import { Transcript } from './Transcript';
import { useWakeLock } from '../driving/useDriveAudio';
import { fa, Icon } from '../common/ui';

export interface EpisodeFile { url: string; durations: number[]; bytes: number }

interface ListenProps {
  episode: PodcastEpisode;
  steps: PodcastStep[];
  initialStep: number;
  settings: Settings;
  voice: ReadAloudVoice;
  guestVoice?: string;
  file: EpisodeFile | null;
  onSavePosition: (step: number) => void;
  onFlagCard: (cardId: string) => void;
  onExit: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5];

interface LayoutProps {
  episode: PodcastEpisode;
  steps: PodcastStep[];
  ms: number;
  total: number;
  step: number;
  paused: boolean;
  exact: boolean;
  speed: number;
  file: EpisodeFile | null;
  onToggle: () => void;
  onSeek: (ms: number) => void;
  onJumpStep: (step: number) => void; // a transcript line: where it starts
  onSpeed: (speed: number) => void;
  onFlagCard: (cardId: string) => void;
  onExit: () => void;
}

const Layout: React.FC<LayoutProps> = ({ episode, steps, ms, total, step, paused, exact, speed, file, onToggle, onSeek, onJumpStep, onSpeed, onFlagCard, onExit }) => {
  const sections = useMemo(() => transcriptOf(episode, steps), [episode, steps]);
  const word = steps[step]?.cardId ? episode.words.find(w => w.cardId === steps[step].cardId) : undefined;
  const button = 'min-h-[52px] min-w-[52px] rounded-2xl bg-slate-800 hover:bg-slate-700 font-bold text-sm px-3';

  // The car's buttons or headphones: play, pause, ten seconds back or on.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const msn = navigator.mediaSession;
    try {
      msn.metadata = new MediaMetadata({ title: episode.title, artist: 'پادکست واژه‌ها · واژه‌خوان' });
      msn.playbackState = paused ? 'paused' : 'playing';
      msn.setActionHandler('play', () => { if (paused) onToggle(); });
      msn.setActionHandler('pause', () => { if (!paused) onToggle(); });
      msn.setActionHandler('seekbackward', () => onSeek(ms - 10_000));
      msn.setActionHandler('seekforward', () => onSeek(ms + 10_000));
    } catch { /* partly supported */ }
    return () => {
      try {
        for (const a of ['play', 'pause', 'seekbackward', 'seekforward'] as MediaSessionAction[]) msn.setActionHandler(a, null);
        msn.metadata = null;
        msn.playbackState = 'none';
      } catch { /* partly supported */ }
    };
  }, [episode.title, paused, ms, onToggle, onSeek]);

  return (
    <div dir="rtl" className="min-h-screen bg-[#0B110F] text-slate-100 font-fa flex flex-col">
      <header className="sticky top-0 z-10 bg-[#0B110F]/95 backdrop-blur border-b border-slate-800 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={onExit} className="min-h-[44px] px-4 rounded-xl bg-slate-800 font-bold inline-flex items-center gap-2"><Icon.Back size={18} />برگشت</button>
          <p dir="ltr" className="font-en font-bold truncate">{episode.title}</p>
        </div>

        <div className="flex flex-col gap-1">
          <input type="range" min={0} max={Math.max(1, total)} step={1000} value={Math.min(ms, total)} dir="ltr"
            onChange={e => onSeek(Number(e.target.value))} aria-label="جای پخش" className="w-full accent-brand-500" />
          <div dir="ltr" className="flex justify-between text-xs text-slate-400 tabular-nums font-en">
            <span>{clockOf(ms)}</span>
            <span>{exact ? '' : '≈ '}{clockOf(total)}</span>
          </div>
        </div>

        <div dir="ltr" className="flex items-center justify-center gap-2">
          <button type="button" onClick={() => onSeek(ms - 10_000)} aria-label="ده ثانیه عقب" className={button}>−۱۰</button>
          <button type="button" onClick={onToggle} aria-label={paused ? 'پخش' : 'مکث'} className="min-h-[60px] min-w-[96px] rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-extrabold inline-flex items-center justify-center gap-2">
            {paused ? <Icon.Speaker size={24} /> : <Icon.Pause size={24} />}
          </button>
          <button type="button" onClick={() => onSeek(ms + 10_000)} aria-label="ده ثانیه جلو" className={button}>+۱۰</button>
          <button type="button" onClick={() => onSeek(ms + 30_000)} aria-label="سی ثانیه جلو" className={button}>+۳۰</button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="سرعت">
            {SPEEDS.map(s => (
              <button key={s} type="button" onClick={() => onSpeed(s)} aria-pressed={speed === s}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold tabular-nums ${speed === s ? 'bg-brand-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{fa(s)}×</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {word && (
              <button type="button" onClick={() => onFlagCard(word.cardId)} className="min-h-[36px] px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1">
                <Icon.Bookmark size={14} />نشان <bdi dir="ltr" className="font-en">{word.word}</bdi>
              </button>
            )}
            {file && (
              <a href={file.url} download={`${episode.title.replace(/[^\w\- ]+/g, '').trim() || 'podcast'}.wav`}
                className="min-h-[36px] px-3 rounded-lg bg-slate-800 text-xs font-bold inline-flex items-center">
                ذخیرهٔ فایل ({fa(Math.round(file.bytes / 1_048_576))} مگابایت)
              </a>
            )}
          </div>
        </div>
        {!exact && <p className="text-xs text-slate-500">زمان‌ها تخمینی است و هر پرش از اول همان جمله پخش می‌شود. با «ساخت فایل صوتی» (صدای هوش مصنوعی) به هر ثانیه می‌شود رفت.</p>}
      </header>

      <main className="flex-1 p-4 max-w-3xl w-full mx-auto">
        <Transcript sections={sections} current={step} onJump={onJumpStep} />
      </main>
    </div>
  );
};

// With the episode's sound file: an <audio> element, every second reachable.
const FilePlayer: React.FC<ListenProps & { file: EpisodeFile }> = props => {
  const { file, steps, initialStep, onSavePosition } = props;
  const timeline = useMemo(() => timelineOf(file.durations), [file.durations]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [ms, setMs] = useState(timeline.starts[initialStep] ?? 0);
  const [paused, setPaused] = useState(true);
  const [speed, setSpeed] = useState(1);
  const step = stepAtTime(timeline, ms).step;

  useEffect(() => {
    const audio = new Audio(file.url);
    audioRef.current = audio;
    audio.currentTime = (timeline.starts[initialStep] ?? 0) / 1000;
    const onTime = () => setMs(audio.currentTime * 1000);
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.play().catch(() => setPaused(true)); // opened by a tap: allowed to start
    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one element per file
  }, [file.url]);

  // Kept for every device on pause and at each new section (the ref reads
  // the step at that moment without making every step a save).
  const section = steps[step]?.section;
  const save = useRef(() => onSavePosition(step));
  save.current = () => onSavePosition(step);
  useEffect(() => { save.current(); }, [section]);
  useEffect(() => { if (paused) save.current(); }, [paused]);

  const seek = (to: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(to, timeline.total)) / 1000;
    setMs(audio.currentTime * 1000);
  };

  return (
    <Layout {...props} ms={ms} total={timeline.total} step={step} paused={paused} exact speed={speed}
      onToggle={() => { const a = audioRef.current; if (!a) return; if (a.paused) void a.play(); else a.pause(); }}
      onSeek={seek}
      onJumpStep={s => seek(timeline.starts[s] ?? 0)}
      onSpeed={s => { setSpeed(s); if (audioRef.current) audioRef.current.playbackRate = s; }}
      onExit={() => { onSavePosition(step); props.onExit(); }}
    />
  );
};

// Without a file: the steps one by one, the time estimated.
const StepPlayer: React.FC<ListenProps> = props => {
  const { steps, initialStep, settings, voice, guestVoice, onSavePosition } = props;
  const [speed, setSpeed] = useState(settings.driveRate || 1);
  const durations = useMemo(() => estimatedDurations(steps, speed), [steps, speed]);
  const timeline = useMemo(() => timelineOf(durations), [durations]);
  const [ended, setEnded] = useState(false);
  const player = useStepPlayer({ steps, initialIndex: initialStep, rate: speed, voice, settings, guestVoice, onEnd: () => setEnded(true) });
  const { index, paused, stepStartedAt } = player;
  const [, tick] = useState(0);
  useWakeLock(!paused && !ended); // the device's voice stops when the screen locks
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => tick(t => t + 1), 250);
    return () => window.clearInterval(id);
  }, [paused]);

  const step = Math.min(index, steps.length - 1);
  const ms = ended ? timeline.total : (timeline.starts[step] ?? 0) + (paused ? 0 : Math.min(Date.now() - stepStartedAt.current, durations[step] ?? 0));

  const section = steps[step]?.section;
  const save = useRef(() => onSavePosition(step));
  save.current = () => onSavePosition(step);
  useEffect(() => { save.current(); }, [section]);

  return (
    <Layout {...props} ms={ms} total={timeline.total} step={step} paused={paused || ended} exact={false} speed={speed}
      onToggle={() => {
        if (ended) { setEnded(false); player.jumpTo(0); player.play(); return; }
        if (paused) player.play(); else { player.pause(); onSavePosition(step); }
      }}
      onSeek={to => { setEnded(false); player.jumpTo(stepAtTime(timeline, Math.max(0, to)).step); }}
      onJumpStep={s => { setEnded(false); player.jumpTo(s); }}
      onSpeed={setSpeed}
      onExit={() => { player.haltAudio(); onSavePosition(step); props.onExit(); }}
    />
  );
};

export const ListenPlayer: React.FC<ListenProps> = props =>
  props.file ? <FilePlayer {...props} file={props.file} /> : <StepPlayer {...props} />;
