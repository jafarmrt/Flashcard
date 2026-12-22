// The word podcast: pick how it is told, its length, its word source (smart
// SRS queue, a thematic bundle, a book, or a deck), inspect/swap/add the
// episode's exact words, and decide whether each word's Persian meaning
// follows it; then listen at the wheel (DrivePlayer) or anywhere else with the
// script and a time bar (ListenPlayer).

import { searchMatcher } from '../../services/persianText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Deck, Flashcard, Occurrence, PodcastEpisode, PracticeAnswer, Settings, Source } from '../../types';
import type { CardPlace } from '../../services/library';
import type { AiRequestOptions } from '../../services/geminiService';
import { aiGenerate } from '../../services/aiClient';
import { aiSpeechWithMeta, speechModel, speechProvider, speechVoice } from '../../services/aiSpeech';
import {
  cardsForPodcastSource,
  estimatedMinutes,
  generatePodcastEpisode,
  sameOfflineEpisode,
  guestVoice,
  nextPodcastReplacement,
  pickPodcastWords,
  PODCAST_SCENARIOS,
  podcastSteps,
  transcriptOf,
  wordsForMinutes,
  type PodcastMinutes,
  type PodcastScenario,
  type PodcastWordSource,
} from '../../services/podcast';
import { liveEpisodes } from '../../services/podcastStore';
import { describeError } from '../../services/errorText';
import { heardToday } from '../../services/heardToday';
import { deleteEpisodeAudio, hasEpisodeAudio, readEpisodeAudio, renderEpisodeAudio, saveEpisodeAudio } from '../../services/podcastAudio';
import type { ReadAloudVoice } from '../../services/readAloud';
import { themeSummaries } from '../../services/wordThemes';
import { withAiVoice } from '../driving/useDriveAudio';
import { DrivePlayer } from './DrivePlayer';
import { ListenPlayer, type EpisodeFile } from './ListenPlayer';
import { Transcript } from './Transcript';
import { fa, Icon } from '../common/ui';

interface PodcastViewProps {
  cards: Flashcard[];
  decks: Deck[];
  sources: Source[];
  occurrences: Occurrence[];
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
  cards,
  decks,
  sources,
  occurrences,
  places,
  practice,
  episodes,
  settings,
  aiOptions,
  onUpdateSettings,
  onSaveEpisode,
  onDeleteEpisode,
  onSavePosition,
  onFlagCard,
  onHeardCards,
  onExit,
}) => {
  const scenario: PodcastScenario = settings.podcastScenario || 'story';
  const minutes: PodcastMinutes = settings.podcastMinutes === 20 ? 20 : 15;
  const persian = !!settings.podcastPersian;
  const voice: ReadAloudVoice = settings.driveVoice || settings.readAloudVoice || 'device';
  const liveCards = useMemo(
    () => cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim()),
    [cards],
  );
  const list = useMemo(() => liveEpisodes(episodes), [episodes]);

  // Available word sources for the episode planner
  const themes = useMemo(
    () => themeSummaries(liveCards, settings.savedThemes || []).filter(t => t.cardCount > 0),
    [liveCards, settings.savedThemes],
  );
  const sourcesWithCards = useMemo(() => {
    const liveIds = new Set(liveCards.map(c => c.id));
    const counts = new Map<string, Set<string>>();
    for (const o of occurrences) {
      if (o.isDeleted || !liveIds.has(o.cardId)) continue;
      let set = counts.get(o.sourceId);
      if (!set) counts.set(o.sourceId, (set = new Set()));
      set.add(o.cardId);
    }
    return sources
      .filter(s => !s.isDeleted && (counts.get(s.id)?.size || 0) > 0)
      .map(s => ({ source: s, count: counts.get(s.id)!.size }));
  }, [sources, occurrences, liveCards]);

  const decksWithCards = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of liveCards) counts.set(c.deckId, (counts.get(c.deckId) || 0) + 1);
    return decks
      .filter(d => !d.isDeleted && (counts.get(d.id) || 0) > 0)
      .map(d => ({ deck: d, count: counts.get(d.id)! }));
  }, [decks, liveCards]);

  const [sourceKind, setSourceKind] = useState<'smart' | 'theme' | 'source' | 'deck'>('smart');
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('');
  const [showWordsPanel, setShowWordsPanel] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const effectiveWordSource = useMemo<PodcastWordSource>(() => {
    if (sourceKind === 'theme') {
      return { kind: 'theme', themeName: selectedTheme || themes[0]?.name || '' };
    }
    if (sourceKind === 'source') {
      return { kind: 'source', sourceId: selectedSourceId || sourcesWithCards[0]?.source.id || '' };
    }
    if (sourceKind === 'deck') {
      return { kind: 'deck', deckId: selectedDeckId || decksWithCards[0]?.deck.id || '' };
    }
    return { kind: 'smart' };
  }, [sourceKind, selectedTheme, themes, selectedSourceId, sourcesWithCards, selectedDeckId, decksWithCards]);

  const sourcePool = useMemo(
    () => cardsForPodcastSource(liveCards, effectiveWordSource, occurrences),
    [liveCards, effectiveWordSource, occurrences],
  );

  const [selectedWordIds, setSelectedWordIds] = useState<string[]>(() =>
    pickPodcastWords(liveCards, practice, minutes, new Date(), heardToday()).map(c => c.id),
  );
  const [skippedIds, setSkippedIds] = useState<Set<string>>(() => new Set());
  const [userCustomized, setUserCustomized] = useState<boolean>(false);

  const recomputeDefaultWords = useCallback(
    (pool: Flashcard[], mins: PodcastMinutes) => {
      const picked = pickPodcastWords(pool, practice, mins, new Date(), heardToday());
      setSelectedWordIds(picked.map(c => c.id));
      setSkippedIds(new Set());
      setUserCustomized(false);
    },
    [practice],
  );

  // Keep the preview queue synced when source, duration, or underlying cards change
  // unless the learner manually curated the list for the current source/duration.
  const sourceKey = `${effectiveWordSource.kind}:${
    effectiveWordSource.kind === 'theme'
      ? effectiveWordSource.themeName
      : effectiveWordSource.kind === 'source'
        ? effectiveWordSource.sourceId
        : effectiveWordSource.kind === 'deck'
          ? effectiveWordSource.deckId
          : 'all'
  }:${minutes}`;
  const prevSourceKeyRef = useRef(sourceKey);
  useEffect(() => {
    if (prevSourceKeyRef.current !== sourceKey) {
      prevSourceKeyRef.current = sourceKey;
      recomputeDefaultWords(sourcePool, minutes);
      return;
    }
    if (!userCustomized) {
      const liveById = new Set(sourcePool.map(c => c.id));
      const valid = selectedWordIds.filter(id => liveById.has(id));
      if (valid.length === 0 && sourcePool.length > 0) {
        recomputeDefaultWords(sourcePool, minutes);
      } else if (valid.length !== selectedWordIds.length) {
        setSelectedWordIds(valid);
      }
    }
  }, [sourceKey, sourcePool, minutes, userCustomized, selectedWordIds, recomputeDefaultWords]);

  const liveById = useMemo(() => new Map(liveCards.map(c => [c.id, c])), [liveCards]);
  const selectedCards = useMemo(
    () => selectedWordIds.map(id => liveById.get(id)).filter((c): c is Flashcard => !!c),
    [selectedWordIds, liveById],
  );

  const handleSwapWord = (cardId: string) => {
    const currentSet = new Set<string>(selectedWordIds);
    const nextSkip = new Set<string>(skippedIds);
    nextSkip.add(cardId);
    const replacement = nextPodcastReplacement(
      sourcePool,
      practice,
      currentSet,
      nextSkip,
      new Date(),
      heardToday(),
    );
    if (!replacement) {
      setMessage('واژهٔ دیگری در این منبع برای جایگزینی نمانده است.');
      return;
    }
    setSkippedIds(nextSkip);
    setUserCustomized(true);
    setSelectedWordIds(prev => prev.map(id => (id === cardId ? replacement.id : id)));
  };

  const handleRemoveWord = (cardId: string) => {
    setUserCustomized(true);
    setSelectedWordIds(prev => prev.filter(id => id !== cardId));
  };

  const handleAddWord = (card: Flashcard) => {
    if (selectedWordIds.includes(card.id)) return;
    setUserCustomized(true);
    setSelectedWordIds(prev => [...prev, card.id]);
    setSearchQuery('');
  };

  const searchMatches = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const matches = searchMatcher(searchQuery);
    const currentSet = new Set(selectedWordIds);
    return liveCards
      .filter(
        c =>
          !currentSet.has(c.id) &&
          matches(c.front, c.back),
      )
      .slice(0, 6);
  }, [searchQuery, liveCards, selectedWordIds]);

  const twoVoices = voice === 'ai' && speechProvider(settings) === 'gemini';
  const guest = twoVoices ? guestVoice(speechVoice(settings)) : undefined;
  // The sound file belongs to the episode, the Persian switch and the voices.
  const fileKey = useCallback(
    (e: PodcastEpisode) =>
      [
        e.id,
        e.createdAt,
        persian ? 'fa' : 'en',
        speechProvider(settings),
        speechModel(settings),
        speechVoice(settings),
        guest || '',
      ].join('|'),
    [persian, settings, guest],
  );

  const [making, setMaking] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<{
    id: string;
    mode: 'listen' | 'drive';
    file: EpisodeFile | null;
    start: number;
  } | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, boolean>>({});
  const [rendering, setRendering] = useState<{ id: string; done: number; total: number } | null>(null);
  const renderAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    if (voice !== 'ai') return;
    Promise.all(list.map(async e => [e.id, await hasEpisodeAudio(fileKey(e))] as const)).then(
      pairs => alive && setFiles(Object.fromEntries(pairs)),
    );
    return () => {
      alive = false;
    };
  }, [list, voice, fileKey]);
  useEffect(() => () => renderAbort.current?.abort(), []);

  // --- Making an episode ---------------------------------------------------
  const make = async () => {
    const chosen =
      selectedCards.length > 0
        ? selectedCards
        : pickPodcastWords(sourcePool, practice, minutes, new Date(), heardToday());
    if (chosen.length === 0) {
      setMessage('کارتی برای ساختن پادکست در این منبع نیست.');
      return;
    }
    setMessage('');
    setMaking({ done: 0, total: 3 });
    let failure: unknown = null;
    try {
      const episode = await generatePodcastEpisode({
        scenario,
        minutes,
        cards: chosen,
        places,
        level: settings.userLevel,
        id: crypto.randomUUID(),
        generate: async prompt => (await aiGenerate(aiOptions, { contents: prompt }, 'practice')).text,
        onPart: (done, total) => setMaking({ done, total }),
        onFail: error => { failure = error; },
      });
      if (!episode) {
        setMessage('ساختن قسمت ممکن نشد.');
        return;
      }
      const before = sameOfflineEpisode(list, episode);
      if (!before) await onSaveEpisode(episode);
      setMessage(
        episode.byAi
          ? `قسمت تازه آماده است: حدود ${fa(estimatedMinutes(podcastSteps(episode, { persian })))} دقیقه.`
          : `هوش مصنوعی قسمت را ننوشت${failure ? ` (\u2068${describeError(failure)}\u2069)` : ''}؛ ${before ? 'قسمت کوتاهی که پیش‌تر از همین کارت‌ها ساخته شده در فهرست هست.' : 'یک قسمت کوتاه از خود کارت‌ها ساخته شد.'}`,
      );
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
      const { wav, durations } = await renderEpisodeAudio(
        steps,
        async step => {
          if (step.lang === 'fa-IR' && speechProvider(settings) !== 'gemini') return null;
          return (
            await aiSpeechWithMeta(
              step.text!,
              withAiVoice(settings, step.speaker === 'B' ? guest : undefined),
            )
          ).blob;
        },
        (done, total) => setRendering({ id: episode.id, done, total }),
        controller.signal,
      );
      await saveEpisodeAudio({
        key: fileKey(episode),
        episodeId: episode.id,
        bytes: wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer,
        durations,
      });
      setFiles(f => ({ ...f, [episode.id]: true }));
      setMessage(
        `فایل صوتی آماده است (${fa(Math.round(wav.byteLength / 1_048_576))} مگابایت): بی‌اینترنت پخش می‌شود و به هر ثانیه می‌شود رفت.`,
      );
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
      if (kept)
        file = {
          url: URL.createObjectURL(new Blob([kept.bytes], { type: 'audio/wav' })),
          durations: kept.durations,
          bytes: kept.bytes.byteLength,
        };
    }
    setOpen({ id: episode.id, mode, file, start: episode.position || 0 });
  };
  const close = () => {
    if (open?.file) URL.revokeObjectURL(open.file.url);
    setOpen(null);
  };

  const playing = open ? list.find(e => e.id === open.id) : undefined;
  const steps = useMemo(
    () => (playing ? podcastSteps(playing, { persian }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the script, not the row's position
    [playing?.id, playing?.createdAt, persian],
  );
  if (playing && open) {
    const start = Math.min(open.start, Math.max(0, steps.length - 1));
    const heardUpTo = (upTo: number) => {
      const ids = steps
        .slice(0, upTo)
        .filter(s => s.slow && s.cardId)
        .map(s => s.cardId!);
      if (ids.length) onHeardCards?.(ids);
    };
    const savePosition = (step: number) => {
      heardUpTo(step);
      void onSavePosition(playing.id, step);
    };
    const finished = () => {
      heardUpTo(steps.length);
      void onSavePosition(playing.id, 0);
      close();
      setMessage('این قسمت تمام شد.');
    };
    return open.mode === 'drive' ? (
      <DrivePlayer
        episode={playing}
        steps={steps}
        initialStep={start}
        settings={settings}
        voice={voice}
        guestVoice={guest}
        onSavePosition={savePosition}
        onFlagCard={onFlagCard}
        onEnd={finished}
        onExit={close}
      />
    ) : (
      <ListenPlayer
        episode={playing}
        steps={steps}
        initialStep={start}
        settings={settings}
        voice={voice}
        guestVoice={guest}
        file={open.file}
        onSavePosition={savePosition}
        onFlagCard={onFlagCard}
        onExit={close}
      />
    );
  }

  // --- Setup and episodes ----------------------------------------------------
  const chip = (on: boolean) =>
    `min-h-[44px] px-4 rounded-xl text-sm font-bold whitespace-nowrap transition-colors ${
      on ? 'bg-brand-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
    }`;

  return (
    <div dir="rtl" className="min-h-screen bg-[#0B110F] text-slate-100 font-fa p-4 sm:p-6 lg:p-10">
      <div className="max-w-3xl mx-auto flex flex-col gap-5">
        <header className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
          <h1 className="text-xl sm:text-2xl font-extrabold inline-flex items-center gap-2">
            <Icon.Headphones size={24} className="text-brand-400" />
            پادکست واژه‌ها
          </h1>
          <button type="button" onClick={onExit} className="min-h-[44px] px-4 rounded-xl bg-slate-800 font-bold">
            برگشت
          </button>
        </header>
        <p className="text-sm text-slate-400 leading-relaxed">
          قسمتی ۱۵ یا ۲۰ دقیقه‌ای از واژه‌های خودت، تمام انگلیسی. می‌توانی منبع واژه‌ها را انتخاب کنی و فهرست واژه‌ها را پیش از تولید ببینی یا ویرایش کنی.
        </p>

        <section className={`${box} p-4 sm:p-5 flex flex-col gap-4`}>
          <div>
            <h2 className="font-bold mb-2">چطور گفته شود</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {PODCAST_SCENARIOS.map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onUpdateSettings({ podcastScenario: s.id })}
                  aria-pressed={scenario === s.id}
                  className={`text-right rounded-xl p-3 border transition-colors ${
                    scenario === s.id ? 'border-brand-500 bg-brand-900/40' : 'border-slate-800 bg-slate-900'
                  }`}
                >
                  <span className="block font-bold">{s.titleFa}</span>
                  <span className="block text-xs text-slate-400 mt-1 leading-relaxed">{s.hintFa}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Word Source & Preview Control */}
          <div className="border-t border-slate-800/80 pt-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-200">منبع واژه‌های این قسمت</span>
              <span className="text-xs text-slate-400 tabular-nums">
                {fa(selectedCards.length)} واژه آماده (هدف: {fa(wordsForMinutes(minutes))})
              </span>
            </div>

            <div role="group" aria-label="منبع واژه‌های پادکست" className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSourceKind('smart')}
                aria-pressed={sourceKind === 'smart'}
                className={chip(sourceKind === 'smart')}
              >
                پیشنهاد هوشمند
              </button>
              {themes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('theme');
                    if (!selectedTheme && themes[0]) setSelectedTheme(themes[0].name);
                    setShowWordsPanel(true);
                  }}
                  aria-pressed={sourceKind === 'theme'}
                  className={chip(sourceKind === 'theme')}
                >
                  بستهٔ موضوعی
                </button>
              )}
              {sourcesWithCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('source');
                    if (!selectedSourceId && sourcesWithCards[0]) {
                      setSelectedSourceId(sourcesWithCards[0].source.id);
                    }
                    setShowWordsPanel(true);
                  }}
                  aria-pressed={sourceKind === 'source'}
                  className={chip(sourceKind === 'source')}
                >
                  کتاب
                </button>
              )}
              {decksWithCards.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('deck');
                    if (!selectedDeckId && decksWithCards[0]) {
                      setSelectedDeckId(decksWithCards[0].deck.id);
                    }
                    setShowWordsPanel(true);
                  }}
                  aria-pressed={sourceKind === 'deck'}
                  className={chip(sourceKind === 'deck')}
                >
                  دسته
                </button>
              )}
            </div>

            {sourceKind === 'theme' && themes.length > 0 && (
              <select
                aria-label="انتخاب بستهٔ موضوعی"
                value={effectiveWordSource.kind === 'theme' ? effectiveWordSource.themeName : ''}
                onChange={e => setSelectedTheme(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-slate-100 text-sm"
              >
                {themes.map(t => (
                  <option key={t.name} value={t.name}>
                    بستهٔ «{t.name}» ({fa(t.cardCount)} واژه)
                  </option>
                ))}
              </select>
            )}

            {sourceKind === 'source' && sourcesWithCards.length > 0 && (
              <select
                aria-label="انتخاب کتاب"
                value={effectiveWordSource.kind === 'source' ? effectiveWordSource.sourceId : ''}
                onChange={e => setSelectedSourceId(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-slate-100 text-sm"
              >
                {sourcesWithCards.map(({ source: s, count }) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({fa(count)} واژه)
                  </option>
                ))}
              </select>
            )}

            {sourceKind === 'deck' && decksWithCards.length > 0 && (
              <select
                aria-label="انتخاب دسته"
                value={effectiveWordSource.kind === 'deck' ? effectiveWordSource.deckId : ''}
                onChange={e => setSelectedDeckId(e.target.value)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-700 bg-slate-950 text-slate-100 text-sm"
              >
                {decksWithCards.map(({ deck: d, count }) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({fa(count)} واژه)
                  </option>
                ))}
              </select>
            )}

            {/* Compact preview summary + expand button */}
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p dir="ltr" className="font-en text-xs text-slate-300 truncate flex-1 min-w-[12rem] text-left">
                  {selectedCards.length > 0
                    ? selectedCards.map(c => c.front).join(' · ')
                    : 'واژه‌ای انتخاب نشده است'}
                </p>
                <div className="flex items-center gap-2">
                  {userCustomized && (
                    <button
                      type="button"
                      onClick={() => recomputeDefaultWords(sourcePool, minutes)}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap"
                    >
                      چیدمان خودکار
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowWordsPanel(v => !v)}
                    aria-expanded={showWordsPanel}
                    className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-brand-300 whitespace-nowrap"
                  >
                    {showWordsPanel ? 'بستن فهرست واژه‌ها' : 'بررسی و تغییر واژه‌ها'}
                  </button>
                </div>
              </div>

              {showWordsPanel && (
                <div className="pt-2.5 border-t border-slate-800/80 flex flex-col gap-3">
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedCards.map(card => (
                      <li
                        key={card.id}
                        className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p dir="ltr" className="font-read font-bold text-sm text-white truncate text-left">
                            {card.front}
                          </p>
                          <p className="text-xs text-slate-400 truncate">{card.back}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {sourcePool.length > selectedCards.length && (
                            <button
                              type="button"
                              onClick={() => handleSwapWord(card.id)}
                              aria-label={`تعویض ${card.front}`}
                              className="min-h-[38px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap"
                            >
                              تعویض
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveWord(card.id)}
                            aria-label={`بیرون بردن ${card.front} از این قسمت`}
                            title="حذف از این قسمت"
                            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-red-950/60 text-slate-300 hover:text-red-300 flex items-center justify-center"
                          >
                            <Icon.Close size={15} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Manual Search & Add */}
                  <div className="flex flex-col gap-2">
                    <input
                      type="search"
                      dir="auto"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="افزودن واژهٔ دلخواه از کارت‌هایت (انگلیسی یا فارسی)…"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 placeholder-slate-500 text-sm focus:border-brand-500 focus:outline-none"
                    />
                    {searchMatches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {searchMatches.map(match => (
                          <button
                            key={match.id}
                            type="button"
                            onClick={() => handleAddWord(match)}
                            className="min-h-[38px] px-3 rounded-xl bg-slate-800 hover:bg-brand-900/50 border border-slate-700 text-xs text-slate-100 inline-flex items-center gap-1.5"
                          >
                            <Icon.Plus size={14} className="text-brand-400" />
                            <bdi dir="ltr" className="font-en font-bold">
                              {match.front}
                            </bdi>
                            <span className="text-slate-400">({match.back})</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-sm text-slate-400">طول:</span>
            {([15, 20] as PodcastMinutes[]).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => onUpdateSettings({ podcastMinutes: m })}
                aria-pressed={minutes === m}
                className={chip(minutes === m)}
              >
                {fa(m)} دقیقه
              </button>
            ))}
          </div>
          <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
            <input
              type="checkbox"
              checked={persian}
              onChange={e => onUpdateSettings({ podcastPersian: e.target.checked })}
              className="w-5 h-5 accent-brand-500"
            />
            <span className="text-sm">
              معنی فارسی بعد از هر واژه <span className="text-slate-400">(خاموش: تمام انگلیسی)</span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-400">صدا:</span>
            <button
              type="button"
              onClick={() => onUpdateSettings({ driveVoice: 'device' })}
              aria-pressed={voice === 'device'}
              className={chip(voice === 'device')}
            >
              صدای دستگاه
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ driveVoice: 'ai' })}
              aria-pressed={voice === 'ai'}
              className={chip(voice === 'ai')}
            >
              هوش مصنوعی
            </button>
            {voice === 'ai' && scenario === 'dialogue' && !twoVoices && (
              <span className="text-xs text-slate-400">دو صدای جدا فقط با Gemini</span>
            )}
          </div>
          {/* In reach from the top of the screen, with what came of it: said
              under the button, a failure was off the screen. */}
          <div className="sticky z-10 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-col gap-2">
            {message && (
              <p role="status" className="rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-slate-200">
                {message}
              </p>
            )}
            <button
              type="button"
              onClick={() => void make()}
              disabled={!!making || selectedCards.length === 0}
              className="shadow-lg min-h-[56px] rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-extrabold text-lg disabled:bg-slate-700 disabled:text-slate-400 transition-colors"
            >
              {making
                ? `در حال نوشتن بخش ${fa(Math.min(making.done + 1, making.total))} از ${fa(making.total)}…`
                : 'ساخت قسمت تازه'}
            </button>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-bold">قسمت‌ها</h2>
          {list.length === 0 && <p className="text-sm text-slate-400">هنوز قسمتی نساخته‌ای.</p>}
          {list.map(e => {
            const s = podcastSteps(e, { persian });
            const started = (e.position || 0) > 0;
            return (
              <article key={e.id} className={`${box} p-4 flex flex-col gap-2`}>
                <p dir="ltr" className="font-en font-bold text-left">
                  {e.title}
                </p>
                <p className="text-xs text-slate-400">
                  {PODCAST_SCENARIOS.find(x => x.id === e.scenario)?.titleFa} · {fa(e.words.length)} واژه · حدود{' '}
                  {fa(estimatedMinutes(s))} دقیقه{!e.byAi ? ' · بی هوش مصنوعی' : ''}
                  {files[e.id] ? ' · فایل صوتی آماده' : ''}
                </p>
                <p dir="ltr" className="font-en text-xs text-slate-400 text-left">
                  {e.words.map(w => w.word).join(' · ')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void play(e, 'listen')}
                    className="min-h-[44px] px-5 rounded-xl bg-brand-600 text-white font-bold"
                  >
                    {started ? 'ادامهٔ گوش دادن' : 'گوش دادن'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void play(e, 'drive')}
                    className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm font-bold inline-flex items-center gap-1.5"
                  >
                    <Icon.Headphones size={16} />
                    رانندگی
                  </button>
                  <button
                    type="button"
                    onClick={() => setReading(r => (r === e.id ? null : e.id))}
                    aria-expanded={reading === e.id}
                    className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm"
                  >
                    {reading === e.id ? 'بستن متن' : 'متن'}
                  </button>
                  {voice === 'ai' && !files[e.id] &&
                    (rendering?.id === e.id ? (
                      <button
                        type="button"
                        onClick={() => renderAbort.current?.abort()}
                        className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm"
                      >
                        ساخت فایل {fa(rendering.done)} از {fa(rendering.total)} · توقف
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void makeFile(e)}
                        disabled={!!rendering}
                        className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm disabled:opacity-50"
                      >
                        ساخت فایل صوتی
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => {
                      void deleteEpisodeAudio(e.id);
                      void onDeleteEpisode(e.id);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-slate-800 text-sm"
                  >
                    حذف
                  </button>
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
