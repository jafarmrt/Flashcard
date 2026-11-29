// The word podcast: pick how it is told, its length and whether each word's
// Persian meaning follows it; make an episode from the cards; then listen
// at the wheel (DrivePlayer) or anywhere else with the script and a time bar
// (ListenPlayer). Episodes sync between devices (table `podcastEpisodes`);
// the sound, and the episode's sound file, are made on each device.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Flashcard, PodcastEpisode, PracticeAnswer, Settings } from '../../types';
import type { CardPlace } from '../../services/library';
import type { AiRequestOptions } from '../../services/geminiService';
import { aiGenerate } from '../../services/aiClient';
import { aiSpeechWithMeta, speechModel, speechProvider, speechVoice } from '../../services/aiSpeech';
import {
  estimatedMinutes, generatePodcastEpisode, guestVoice, pickPodcastWords, PODCAST_SCENARIOS, podcastSteps, transcriptOf,
  type PodcastMinutes, type PodcastScenario,
} from '../../services/podcast';
import { liveEpisodes } from '../../services/podcastStore';
import { heardToday } from '../../services/heardToday';
import { deleteEpisodeAudio, hasEpisodeAudio, readEpisodeAudio, renderEpisodeAudio, saveEpisodeAudio } from '../../services/podcastAudio';
import type { ReadAloudVoice } from '../../services/readAloud';
import { withAiVoice } from '../driving/useDriveAudio';
import { DrivePlayer } from './DrivePlayer';
import { ListenPlayer, type EpisodeFile } from './ListenPlayer';
import { Transcript } from './Transcript';
import { fa, Icon } from '../common/ui';

interface PodcastViewProps {
  cards: Flashcard[];
  places: Map<string, CardPlace[]>;
  practice: PracticeAnswer[];
  episodes: PodcastEpisode[];
  settings: Settings;
  aiOptions?: AiRequestOptions;
  onUpdateSettings: (changes: Partial<Settings>) => void;
  onSaveEpisode: (episode: PodcastEpisode) => Promise<void>;
  onDeleteEpisode: (id: string) => Promise<void>;
  onSavePosition: (id: string, step: number) => Promise<void>;
  onFlagCard: (cardId: string) => void; // «نشان»: to look at later (driving mode's tray)
  onHeardCards?: (cardIds: string[]) => void; // the words played so far, kept as "heard" (practice)
  onExit: () => void;
}

const box = 'rounded-2xl border border-slate-800 bg-slate-900/70';

export const PodcastView: React.FC<PodcastViewProps> = ({
  cards, places, practice, episodes, settings, aiOptions, onUpdateSettings, onSaveEpisode, onDeleteEpisode, onSavePosition, onFlagCard, onHeardCards, onExit,
}) => {
  const scenario: PodcastScenario = settings.podcastScenario || 'story';
  const minutes: PodcastMinutes = settings.podcastMinutes === 20 ? 20 : 15;
  const persian = !!settings.podcastPersian;
  const voice: ReadAloudVoice = settings.driveVoice || settings.readAloudVoice || 'device';
  const liveCards = useMemo(() => cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim()), [cards]);
  const list = useMemo(() => liveEpisodes(episodes), [episodes]);

  const twoVoices = voice === 'ai' && speechProvider(settings) === 'gemini';
  const guest = twoVoices ? guestVoice(speechVoice(settings)) : undefined;
  // The sound file belongs to the episode, the Persian switch and the voices.
  const fileKey = useCallback((e: PodcastEpisode) =>
    [e.id, e.createdAt, persian ? 'fa' : 'en', speechProvider(settings), speechModel(settings), speechVoice(settings), guest || ''].join('|'),
  [persian, settings, guest]);

  const [making, setMaking] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  // The episode playing, how, its sound file, and the step it started at
  // (where it was left, on any device).
  const [open, setOpen] = useState<{ id: string; mode: 'listen' | 'drive'; file: EpisodeFile | null; start: number } | null>(null);
  const [reading, setReading] = useState<string | null>(null); // the episode whose script is shown
  const [files, setFiles] = useState<Record<string, boolean>>({});
  const [rendering, setRendering] = useState<{ id: string; done: number; total: number } | null>(null);
  const renderAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    if (voice !== 'ai') return;
    Promise.all(list.map(async e => [e.id, await hasEpisodeAudio(fileKey(e))] as const))
      .then(pairs => alive && setFiles(Object.fromEntries(pairs)));
    return () => { alive = false; };
  }, [list, voice, fileKey]);
  useEffect(() => () => renderAbort.current?.abort(), []);

  // --- Making an episode ---------------------------------------------------
  const make = async () => {
    const chosen = pickPodcastWords(liveCards, practice, minutes, new Date(), heardToday());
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
      await onSaveEpisode(episode);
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

  // The episode's sound as one file (AI voice only): every second reachable,
  // playable without the internet, and savable.
  const makeFile = async (episode: PodcastEpisode) => {
    const steps = podcastSteps(episode, { persian });
    const controller = new AbortController();
    renderAbort.current = controller;
    setRendering({ id: episode.id, done: 0, total: steps.length });
    try {
      const { wav, durations } = await renderEpisodeAudio(steps, async step => {
        // Persian has an AI voice only with Gemini; OpenRouter's is left out of the file.
        if (step.lang === 'fa-IR' && speechProvider(settings) !== 'gemini') return null;
        return (await aiSpeechWithMeta(step.text!, withAiVoice(settings, step.speaker === 'B' ? guest : undefined))).blob;
      }, (done, total) => setRendering({ id: episode.id, done, total }), controller.signal);
      await saveEpisodeAudio({ key: fileKey(episode), episodeId: episode.id, bytes: wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer, durations });
      setFiles(f => ({ ...f, [episode.id]: true }));
      setMessage(`فایل صوتی آماده است (${fa(Math.round(wav.byteLength / 1_048_576))} مگابایت): بی‌اینترنت پخش می‌شود و به هر ثانیه می‌شود رفت.`);
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        console.error('Making the podcast file failed:', error);
        setMessage('ساختن فایل صوتی ناموفق بود؛ گزارشش در «وضعیت و عیب‌یابی» هست.');
      }
    } finally {
      setRendering(null);
    }
  };

  // --- Playing ---------------------------------------------------------------
  const play = async (episode: PodcastEpisode, mode: 'listen' | 'drive') => {
    let file: EpisodeFile | null = null;
    if (mode === 'listen' && voice === 'ai') {
      const kept = await readEpisodeAudio(fileKey(episode));
      if (kept) file = { url: URL.createObjectURL(new Blob([kept.bytes], { type: 'audio/wav' })), durations: kept.durations, bytes: kept.bytes.byteLength };
    }
    setOpen({ id: episode.id, mode, file, start: episode.position || 0 });
  };
  const close = () => {
    if (open?.file) URL.revokeObjectURL(open.file.url);
    setOpen(null);
  };

  const playing = open ? list.find(e => e.id === open.id) : undefined;
  // The steps of the episode being played stay as they were when it opened:
  // a sync hands back a new copy (its position saved), not a new script.
  const steps = useMemo(() => (playing ? podcastSteps(playing, { persian }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the script, not the row's position
    [playing?.id, playing?.createdAt, persian]);
  if (playing && open) {
    const start = Math.min(open.start, Math.max(0, steps.length - 1));
    // The words played up to `upTo` count as heard (saved with the position:
    // on pause, stop and each new section).
    const heardUpTo = (upTo: number) => {
      const ids = steps.slice(0, upTo).filter(s => s.slow && s.cardId).map(s => s.cardId!);
      if (ids.length) onHeardCards?.(ids);
    };
    const savePosition = (step: number) => { heardUpTo(step); void onSavePosition(playing.id, step); };
    const finished = () => { heardUpTo(steps.length); void onSavePosition(playing.id, 0); close(); setMessage('این قسمت تمام شد.'); };
    return open.mode === 'drive'
      ? <DrivePlayer episode={playing} steps={steps} initialStep={start} settings={settings} voice={voice} guestVoice={guest}
          onSavePosition={savePosition} onFlagCard={onFlagCard} onEnd={finished} onExit={close} />
      : <ListenPlayer episode={playing} steps={steps} initialStep={start} settings={settings} voice={voice} guestVoice={guest}
          file={open.file} onSavePosition={savePosition} onFlagCard={onFlagCard} onExit={close} />;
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
        <p className="text-sm text-slate-400 leading-relaxed">قسمتی ۱۵ یا ۲۰ دقیقه‌ای از واژه‌های خودت، تمام انگلیسی. واژه‌ها همان‌هایی‌اند که به فراموشی نزدیک‌ترند. قسمت‌ها روی همهٔ دستگاه‌هایت هستند.</p>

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
          {list.length === 0 && <p className="text-sm text-slate-400">هنوز قسمتی نساخته‌ای.</p>}
          {list.map(e => {
            const s = podcastSteps(e, { persian });
            const started = (e.position || 0) > 0;
            return (
              <article key={e.id} className={`${box} p-4 flex flex-col gap-2`}>
                <p dir="ltr" className="font-en font-bold text-left">{e.title}</p>
                <p className="text-xs text-slate-400">
                  {PODCAST_SCENARIOS.find(x => x.id === e.scenario)?.titleFa} · {fa(e.words.length)} واژه · حدود {fa(estimatedMinutes(s))} دقیقه{!e.byAi ? ' · بی هوش مصنوعی' : ''}{files[e.id] ? ' · فایل صوتی آماده' : ''}
                </p>
                <p dir="ltr" className="font-en text-xs text-slate-400 text-left">{e.words.map(w => w.word).join(' · ')}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void play(e, 'listen')} className="min-h-[44px] px-5 rounded-xl bg-brand-600 text-white font-bold">{started ? 'ادامهٔ گوش دادن' : 'گوش دادن'}</button>
                  <button type="button" onClick={() => void play(e, 'drive')} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm font-bold inline-flex items-center gap-1.5"><Icon.Headphones size={16} />رانندگی</button>
                  <button type="button" onClick={() => setReading(r => (r === e.id ? null : e.id))} aria-expanded={reading === e.id} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm">{reading === e.id ? 'بستن متن' : 'متن'}</button>
                  {voice === 'ai' && !files[e.id] && (
                    rendering?.id === e.id
                      ? <button type="button" onClick={() => renderAbort.current?.abort()} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm">ساخت فایل {fa(rendering.done)} از {fa(rendering.total)} · توقف</button>
                      : <button type="button" onClick={() => void makeFile(e)} disabled={!!rendering} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm disabled:opacity-50">ساخت فایل صوتی</button>
                  )}
                  <button type="button" onClick={() => { void deleteEpisodeAudio(e.id); void onDeleteEpisode(e.id); }} className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm">حذف</button>
                </div>
                {reading === e.id && (
                  <div className="mt-2 border-t border-slate-800 pt-3">
                    <Transcript sections={transcriptOf(e, s)} current={-1} follow={false} />
                  </div>
                )}
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
};

export default PodcastView;
