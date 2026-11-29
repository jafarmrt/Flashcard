// The word podcast: pick how it is told, its length and whether each word's
// Persian meaning follows it; make an episode from the cards; listen with
// the screen dark and three big buttons, as in driving mode (whose audio
// engine and wake lock it shares). The script and steps are services/podcast.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Flashcard, PracticeAnswer, Settings } from '../../types';
import type { CardPlace } from '../../services/library';
import type { AiRequestOptions } from '../../services/geminiService';
import { aiGenerate } from '../../services/aiClient';
import { speechProvider, speechVoice, aiSpeechWithMeta } from '../../services/aiSpeech';
import {
  estimatedMinutes, generatePodcastEpisode, guestVoice, pickPodcastWords, PODCAST_SCENARIOS, podcastSteps,
  sectionStart, type PodcastEpisode, type PodcastMinutes, type PodcastScenario,
} from '../../services/podcast';
import { deleteEpisode, listEpisodes, saveEpisode, savePosition } from '../../services/podcastStore';
import type { ReadAloudVoice } from '../../services/readAloud';
import { useDriveAudio, useWakeLock, withAiVoice } from '../driving/useDriveAudio';
import { fa, Icon } from '../common/ui';

interface PodcastViewProps {
  cards: Flashcard[];
  places: Map<string, CardPlace[]>;
  practice: PracticeAnswer[];
  settings: Settings;
  aiOptions?: AiRequestOptions;
  onUpdateSettings: (changes: Partial<Settings>) => void;
  onFlagCard: (cardId: string) => void; // «نشان»: to look at after driving (driving mode's tray)
  onExit: () => void;
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const box = 'rounded-2xl border border-slate-800 bg-slate-900/70';

export const PodcastView: React.FC<PodcastViewProps> = ({ cards, places, practice, settings, aiOptions, onUpdateSettings, onFlagCard, onExit }) => {
  const scenario: PodcastScenario = settings.podcastScenario || 'story';
  const minutes: PodcastMinutes = settings.podcastMinutes === 20 ? 20 : 15;
  const persian = !!settings.podcastPersian;
  const voice: ReadAloudVoice = settings.driveVoice || settings.readAloudVoice || 'device';
  const rate = settings.driveRate || 1;
  const liveCards = useMemo(() => cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim()), [cards]);

  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);
  const [making, setMaking] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState<PodcastEpisode | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [preparing, setPreparing] = useState<{ id: string; done: number; total: number } | null>(null);
  const prepareAbort = useRef<AbortController | null>(null);

  const refresh = useCallback(() => { listEpisodes().then(setEpisodes).catch(error => console.error('Reading the podcast episodes failed:', error)); }, []);
  useEffect(refresh, [refresh]);

  // Played with the current voice settings, read when each piece starts.
  const latest = useRef({ rate, voice, settings });
  latest.current = { rate, voice, settings };
  const getAudioConfig = useCallback(() => latest.current, []);
  const noCacheNote = useCallback(() => undefined, []);
  const { runIdRef, haltAudio, unlockAudio, playUtterance } = useDriveAudio(getAudioConfig, noCacheNote);
  useWakeLock(!!playing && !paused);

  const steps = useMemo(() => (playing ? podcastSteps(playing, { persian }) : []), [playing, persian]);
  const guest = guestVoice(speechVoice(settings));
  const twoVoices = voice === 'ai' && speechProvider(settings) === 'gemini';

  // --- Making an episode ---------------------------------------------------
  const make = async () => {
    const chosen = pickPodcastWords(liveCards, practice, minutes);
    if (chosen.length === 0) { setMessage('کارتی برای ساختن پادکست نیست.'); return; }
    setMessage('');
    setMaking({ done: 0, total: 3 });
    try {
      const episode = await generatePodcastEpisode({
        scenario, minutes, cards: chosen, places, level: settings.userLevel, id: crypto.randomUUID(),
        generate: async prompt => (await aiGenerate(aiOptions, { contents: prompt }, 'practice')).text,
        onPart: (done, total) => setMaking({ done, total }),
      });
      if (!episode) { setMessage('ساختن قسمت ممکن نشد.'); return; }
      await saveEpisode(episode);
      refresh();
      setMessage(episode.byAi
        ? `قسمت تازه آماده است: حدود ${fa(estimatedMinutes(podcastSteps(episode, { persian })))} دقیقه.`
        : 'هوش مصنوعی جواب نداد؛ یک قسمت کوتاه از خود کارت‌ها ساخته شد.');
    } catch (error) {
      console.error('Making a podcast episode failed:', error);
      setMessage('ساختن قسمت ناموفق بود؛ گزارشش در «وضعیت و عیب‌یابی» هست.');
    } finally {
      setMaking(null);
    }
  };

  // Every AI piece of an episode made and kept on the device at home, so in
  // the car it plays without the internet.
  const prepare = async (episode: PodcastEpisode) => {
    const pieces = podcastSteps(episode, { persian }).filter(s => s.kind === 'speak' && (s.lang === 'en-US' || speechProvider(settings) === 'gemini'));
    const controller = new AbortController();
    prepareAbort.current = controller;
    setPreparing({ id: episode.id, done: 0, total: pieces.length });
    let failed = 0;
    for (let i = 0; i < pieces.length && !controller.signal.aborted; i++) {
      const s = pieces[i];
      try {
        await aiSpeechWithMeta(s.text!, withAiVoice(settings, s.speaker === 'B' && twoVoices ? guest : undefined));
      } catch {
        failed++;
      }
      setPreparing({ id: episode.id, done: i + 1, total: pieces.length });
    }
    setPreparing(null);
    if (!controller.signal.aborted) setMessage(failed ? `${fa(failed)} تکه آماده نشد؛ در ماشین از اینترنت گرفته می‌شود.` : 'صدای این قسمت آماده است و بی‌اینترنت پخش می‌شود.');
  };

  // --- Playing ---------------------------------------------------------------
  const open = (episode: PodcastEpisode) => {
    unlockAudio(); // the tap that opens it lets later pieces play without one
    const all = podcastSteps(episode, { persian });
    setIndex(Math.min(episode.position || 0, Math.max(0, all.length - 1)));
    setPaused(false);
    setPlaying(episode);
  };

  const stop = useCallback(() => {
    haltAudio();
    if (playing) void savePosition(playing.id, index).then(refresh);
    setPlaying(null);
  }, [haltAudio, playing, index, refresh]);

  useEffect(() => {
    if (!playing || paused) return;
    if (index >= steps.length) {
      void savePosition(playing.id, 0).then(refresh);
      setPlaying(null);
      setMessage('این قسمت تمام شد.');
      return;
    }
    const run = ++runIdRef.current;
    const step = steps[index];
    const next = steps[index + 1];
    void (async () => {
      if (step.kind === 'pause') await sleep(step.ms || 0);
      else await playUtterance(step.text!, {
        lang: step.lang || 'en-US',
        slow: step.slow,
        aiVoice: step.speaker === 'B' && twoVoices ? guest : undefined,
        // Made while this piece plays, only when the next has the same voice.
        prefetchNext: next?.kind === 'speak' && next.lang === 'en-US' && next.speaker === step.speaker ? next.text : undefined,
      }, run);
      // Still this run (no pause, skip or stop meanwhile): on to the next.
      if (runIdRef.current === run) setIndex(i => i + 1);
    })();
  }, [playing, paused, index, steps, playUtterance, runIdRef, twoVoices, guest, refresh]);

  // Where listening stopped is kept at each new section and on pause.
  const section = steps[index]?.section ?? 0;
  useEffect(() => {
    if (playing) void savePosition(playing.id, index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the section changes
  }, [playing?.id, section]);

  const togglePause = useCallback(() => {
    if (paused) { unlockAudio(); setPaused(false); return; }
    haltAudio();
    setPaused(true);
    if (playing) void savePosition(playing.id, index);
  }, [paused, haltAudio, unlockAudio, playing, index]);

  const jump = useCallback((direction: -1 | 1) => {
    haltAudio();
    setIndex(i => sectionStart(steps, i, direction));
  }, [haltAudio, steps]);

  // The car's buttons and the lock screen.
  useEffect(() => {
    if (!playing || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({ title: playing.title, artist: 'پادکست واژه‌ها · واژه‌خوان' });
      ms.playbackState = paused ? 'paused' : 'playing';
      ms.setActionHandler('play', () => { if (paused) togglePause(); });
      ms.setActionHandler('pause', () => { if (!paused) togglePause(); });
      ms.setActionHandler('previoustrack', () => jump(-1));
      ms.setActionHandler('nexttrack', () => jump(1));
    } catch { /* partly supported */ }
    return () => {
      try {
        for (const action of ['play', 'pause', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) ms.setActionHandler(action, null);
        ms.metadata = null;
        ms.playbackState = 'none';
      } catch { /* partly supported */ }
    };
  }, [playing, paused, togglePause, jump]);

  useEffect(() => () => prepareAbort.current?.abort(), []);

  // --- Player screen -------------------------------------------------------
  if (playing) {
    const step = steps[Math.min(index, steps.length - 1)];
    const sections = playing.segments.filter(s => s.kind === 'section') as { kind: 'section'; title: string }[];
    const word = step?.cardId ? playing.words.find(w => w.cardId === step.cardId) : undefined;
    return (
      <div dir="rtl" className="min-h-screen bg-[#0B110F] text-slate-100 font-fa p-4 sm:p-6 flex flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <button type="button" onClick={stop} className="min-h-[48px] px-4 rounded-2xl bg-slate-800 font-bold inline-flex items-center gap-2"><Icon.Back size={18} />پایان</button>
          <div className="text-left min-w-0">
            <p dir="ltr" className="font-en font-bold truncate">{playing.title}</p>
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
  }

  // --- Setup and episodes ----------------------------------------------------
  const chip = (on: boolean) => `min-h-[44px] px-4 rounded-xl text-sm font-bold ${on ? 'bg-brand-600 text-white' : 'bg-slate-800 text-slate-200'}`;
  return (
    <div dir="rtl" className="min-h-screen bg-[#0B110F] text-slate-100 font-fa p-4 sm:p-6 lg:p-10">
      <div className="max-w-3xl mx-auto flex flex-col gap-5">
        <header className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <h1 className="text-xl sm:text-2xl font-extrabold inline-flex items-center gap-2"><Icon.Headphones size={24} className="text-brand-400" />پادکست واژه‌ها</h1>
          <button type="button" onClick={onExit} className="min-h-[44px] px-4 rounded-xl bg-slate-800 font-bold">برگشت</button>
        </header>
        <p className="text-sm text-slate-400 leading-relaxed">قسمتی ۱۵ یا ۲۰ دقیقه‌ای از واژه‌های خودت، تمام انگلیسی، برای گوش دادن در راه. واژه‌ها همان‌هایی‌اند که به فراموشی نزدیک‌ترند.</p>

        <section className={`${box} p-4 flex flex-col gap-3`}>
          <h2 className="font-bold">چطور گفته شود</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {PODCAST_SCENARIOS.map(s => (
              <button key={s.id} type="button" onClick={() => onUpdateSettings({ podcastScenario: s.id })} aria-pressed={scenario === s.id}
                className={`text-right rounded-xl p-3 border ${scenario === s.id ? 'border-brand-500 bg-brand-900/40' : 'border-slate-800 bg-slate-900'}`}>
                <span className="block font-bold">{s.titleFa}</span>
                <span className="block text-xs text-slate-400 mt-1 leading-relaxed">{s.hintFa}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400">طول:</span>
            {([15, 20] as PodcastMinutes[]).map(m => (
              <button key={m} type="button" onClick={() => onUpdateSettings({ podcastMinutes: m })} aria-pressed={minutes === m} className={chip(minutes === m)}>{fa(m)} دقیقه</button>
            ))}
          </div>
          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" checked={persian} onChange={e => onUpdateSettings({ podcastPersian: e.target.checked })} className="w-5 h-5 accent-brand-500" />
            <span className="text-sm">معنی فارسی بعد از هر واژه <span className="text-slate-400">(خاموش: تمام انگلیسی)</span></span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400">صدا:</span>
            <button type="button" onClick={() => onUpdateSettings({ driveVoice: 'device' })} aria-pressed={voice === 'device'} className={chip(voice === 'device')}>صدای دستگاه</button>
            <button type="button" onClick={() => onUpdateSettings({ driveVoice: 'ai' })} aria-pressed={voice === 'ai'} className={chip(voice === 'ai')}>هوش مصنوعی</button>
            {voice === 'ai' && scenario === 'dialogue' && !twoVoices && <span className="text-xs text-slate-400">دو صدای جدا فقط با Gemini</span>}
          </div>
          <button type="button" onClick={() => void make()} disabled={!!making || liveCards.length === 0}
            className="min-h-[56px] rounded-2xl bg-brand-600 text-white font-extrabold text-lg disabled:opacity-50">
            {making ? `در حال نوشتن بخش ${fa(Math.min(making.done + 1, making.total))} از ${fa(making.total)}…` : 'ساخت قسمت تازه'}
          </button>
          {message && <p role="status" className="text-sm text-slate-300">{message}</p>}
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">قسمت‌ها</h2>
          {episodes.length === 0 && <p className="text-sm text-slate-400">هنوز قسمتی نساخته‌ای.</p>}
          {episodes.map(e => {
            const s = podcastSteps(e, { persian });
            const started = (e.position || 0) > 0;
            return (
              <article key={e.id} className={`${box} p-4 flex flex-col gap-2`}>
                <p dir="ltr" className="font-en font-bold text-left">{e.title}</p>
                <p className="text-xs text-slate-400">
                  {PODCAST_SCENARIOS.find(x => x.id === e.scenario)?.titleFa} · {fa(e.words.length)} واژه · حدود {fa(estimatedMinutes(s))} دقیقه{!e.byAi ? ' · بی هوش مصنوعی' : ''}
                </p>
                <p dir="ltr" className="font-en text-xs text-slate-400 text-left">{e.words.map(w => w.word).join(' · ')}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => open(e)} className="min-h-[44px] px-5 rounded-xl bg-brand-600 text-white font-bold">{started ? 'ادامه' : 'پخش'}</button>
                  {voice === 'ai' && (
                    preparing?.id === e.id
                      ? <button type="button" onClick={() => prepareAbort.current?.abort()} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm">آماده‌سازی {fa(preparing.done)} از {fa(preparing.total)} · توقف</button>
                      : <button type="button" onClick={() => void prepare(e)} disabled={!!preparing} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm disabled:opacity-50">آماده‌سازی صدا برای بی‌اینترنت</button>
                  )}
                  <button type="button" onClick={() => { void deleteEpisode(e.id).then(refresh); }} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm">حذف</button>
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
};

export default PodcastView;
