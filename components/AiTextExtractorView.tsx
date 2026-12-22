import { posLabel } from '../services/cardFields';
import React, { useState, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import { extractKinds, KIND_LABEL } from '../services/cardKinds';
import type { Chapter, ChapterText, Deck, ExtractedWordCard, Settings, Source } from '../types';
import { aiRequestOptions } from '../services/aiSettings';
import {
  extractFromLongText,
  type ExtractionProgress,
  type ExtractionSectionInput,
  type ExtractionSource,
} from '../services/extractionPipeline';
import { chaptersOf, continuePoint } from '../services/library';
import { DEFAULT_CHUNK_WORDS, splitIntoChunks, wordCount as countWords } from '../services/textChunker';
import { speakText, stopSpeech, isSpeechSupported, getAvailableVoices } from '../services/ttsService';
import { readerSection } from '../services/readerText';
import { DEFAULT_SPEECH_VOICE, speechVoice } from '../services/aiSpeech';
import { sectionPiecesForVoice, type ReadAloudVoice } from '../services/readAloud';
import { normalizeTerm } from '../services/vocabMerge';
import { normalizeThemeName, normalizeThemes, sameTheme } from '../services/wordThemes';
import { useReadAloud } from '../hooks/useReadAloud';
import { fa, Icon } from './common/ui';

export interface AiTextExtractorViewProps {
  decks: Deck[];
  sources: Source[];
  chapters: Chapter[];
  loadText: (chapterId: string) => Promise<ChapterText>;
  initialSourceId?: string | null;
  initialChapterId?: string | null;
  settings: Settings;
  onUpdateSettings: (newSettings: Partial<Settings>) => void;
  onSaveExtractedCards: (cards: ExtractedWordCard[], deckName: string) => Promise<void>;
  onSaveChapterExtractedCards: (
    chapterId: string,
    picks: { item: ExtractedWordCard; chunk: number }[],
  ) => Promise<void>;
  existingFronts: string[];
  knownTerms?: string[];
  existingThemes?: string[];
  onMarkKnown?: (term: string) => Promise<void> | void;
  onUnmarkKnown?: (term: string) => Promise<void> | void;
  onOpenSettings?: () => void;
  onCancel: () => void;
  showToast: (msg: string) => void;
}

type InputMode = 'library' | 'custom';
type SectionScope = 'all' | 'unread' | 'range';

const CEFR_LEVELS = [
  { id: 'A1', label: 'مبتدی' },
  { id: 'A2', label: 'پایه' },
  { id: 'B1', label: 'متوسط' },
  { id: 'B2', label: 'بالاتر از متوسط' },
  { id: 'C1', label: 'پیشرفته' },
  { id: 'C2', label: 'تسلط' },
  { id: 'IELTS', label: 'آیلتس، واژه‌های دانشگاهی' },
  { id: 'TOEFL', label: 'واژه‌های تافل' },
];

const panel = 'bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-6 border border-stone-200/80 dark:border-slate-700';
const fieldLabel = 'block text-sm font-bold text-ink dark:text-slate-200 mb-1.5';
const smallLabel = 'text-xs font-bold text-ink-muted dark:text-slate-400';
const field = 'w-full min-h-[44px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-ink dark:text-white text-sm focus:border-brand-500 focus:outline-none';
const primaryButton = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
const secondaryButton = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-xl text-sm font-bold text-ink dark:text-slate-200 border border-stone-200 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap';
const smallButton = 'min-h-[40px] px-3.5 rounded-xl text-xs font-bold bg-stone-100 dark:bg-slate-700 text-ink dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-600 transition-colors whitespace-nowrap';
const segment = (active: boolean) =>
  `min-h-[40px] px-3.5 rounded-lg text-sm whitespace-nowrap transition-colors ${
    active
      ? 'bg-white dark:bg-slate-600 shadow-sm font-bold text-brand-700 dark:text-white'
      : 'text-ink-muted dark:text-slate-300 hover:text-ink dark:hover:text-white'
  }`;

const Spinner = () => (
  <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
  </svg>
);

export const AiTextExtractorView: React.FC<AiTextExtractorViewProps> = ({
  decks,
  sources,
  chapters,
  loadText,
  initialSourceId,
  initialChapterId,
  settings,
  onUpdateSettings,
  onSaveExtractedCards,
  onSaveChapterExtractedCards,
  existingFronts,
  knownTerms = [],
  existingThemes = [],
  onMarkKnown,
  onUnmarkKnown,
  onOpenSettings,
  onCancel,
  showToast,
}) => {
  const liveSources = useMemo(
    () => sources.filter(s => !s.isDeleted).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [sources],
  );

  const defaultSourceId = useMemo(() => {
    if (initialSourceId && liveSources.some(s => s.id === initialSourceId)) return initialSourceId;
    return liveSources[0]?.id || '';
  }, [initialSourceId, liveSources]);

  const [inputMode, setInputMode] = useState<InputMode>(() =>
    liveSources.length > 0 ? 'library' : 'custom',
  );
  const [selectedSourceId, setSelectedSourceId] = useState<string>(defaultSourceId);
  const selectedSource = useMemo(
    () => liveSources.find(s => s.id === selectedSourceId) || null,
    [liveSources, selectedSourceId],
  );
  const sourceChapters = useMemo(
    () => (selectedSource ? chaptersOf(selectedSource.id, chapters) : []),
    [selectedSource, chapters],
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => {
    if (initialChapterId && chapters.some(c => c.id === initialChapterId && !c.isDeleted)) {
      return initialChapterId;
    }
    if (selectedSource) {
      const list = chaptersOf(selectedSource.id, chapters);
      return continuePoint(selectedSource, list)?.chapter.id || list[0]?.id || '';
    }
    return '';
  });

  useEffect(() => {
    if (!selectedSource) return;
    if (sourceChapters.some(c => c.id === selectedChapterId)) return;
    const nextPoint = continuePoint(selectedSource, sourceChapters);
    setSelectedChapterId(nextPoint?.chapter.id || sourceChapters[0]?.id || '');
  }, [selectedSource, sourceChapters, selectedChapterId]);

  const selectedChapter = useMemo(
    () => sourceChapters.find(c => c.id === selectedChapterId) || null,
    [sourceChapters, selectedChapterId],
  );

  const [sectionScope, setSectionScope] = useState<SectionScope>('all');
  const [rangeStart, setRangeStart] = useState<number>(1);
  const [rangeEnd, setRangeEnd] = useState<number>(1);
  const [chapterChunks, setChapterChunks] = useState<string[]>([]);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [chapterLoadError, setChapterLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (inputMode !== 'library' || !selectedChapter) {
      setChapterChunks([]);
      setChapterLoadError(null);
      return;
    }
    let alive = true;
    setChapterLoading(true);
    setChapterLoadError(null);
    loadText(selectedChapter.id)
      .then(loaded => {
        if (!alive) return;
        const chunks = loaded.chunks || [];
        setChapterChunks(chunks);
        setRangeStart(1);
        setRangeEnd(Math.max(1, chunks.length));
        const hasUnread =
          selectedChapter.completed.length > 0 &&
          selectedChapter.completed.length < chunks.length;
        setSectionScope(hasUnread ? 'unread' : 'all');
      })
      .catch(err => {
        if (!alive) return;
        setChapterChunks([]);
        setChapterLoadError(
          err instanceof Error && err.message
            ? err.message
            : 'متن این فصل در این دستگاه پیدا نشد؛ اینترنت را وصل کن و دوباره بزن.',
        );
      })
      .finally(() => {
        if (alive) setChapterLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [inputMode, selectedChapter, loadText]);

  const libraryChunksToExtract = useMemo<ExtractionSectionInput[]>(() => {
    if (!selectedChapter || chapterChunks.length === 0) return [];
    const completedSet = new Set(selectedChapter.completed);
    const lo = Math.max(0, Math.min(rangeStart, rangeEnd) - 1);
    const hi = Math.min(chapterChunks.length - 1, Math.max(rangeStart, rangeEnd) - 1);
    const picked: ExtractionSectionInput[] = [];
    chapterChunks.forEach((raw, idx) => {
      if (!raw.trim()) return;
      if (sectionScope === 'unread' && completedSet.has(idx)) return;
      if (sectionScope === 'range' && (idx < lo || idx > hi)) return;
      picked.push({ index: idx, text: raw });
    });
    return picked;
  }, [selectedChapter, chapterChunks, sectionScope, rangeStart, rangeEnd]);

  const [inputText, setInputText] = useState('');
  const [targetLevel, setTargetLevel] = useState<string>(settings.userLevel || 'B2');
  const [wordCount, setWordCount] = useState<number>(6);
  const [selectedDeckName, setSelectedDeckName] = useState<string>(
    decks[0]?.name || 'کارت‌های دستی',
  );
  const [isCustomDeck, setIsCustomDeck] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [source, setSource] = useState<ExtractionSource>(settings.extractionSource || 'ai');
  const [includeGrammar, setIncludeGrammar] = useState(true);
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [extractedCards, setExtractedCards] = useState<ExtractedWordCard[]>([]);
  const [step, setStep] = useState<'input' | 'review'>('input');

  // Review step: "I know it" undoable set & thematic bundle controls
  const [markedKnown, setMarkedKnown] = useState<Set<string>>(() => new Set());
  const [localThemes, setLocalThemes] = useState<string[]>([]);
  const [batchTheme, setBatchTheme] = useState<string>('');
  const [newThemeInput, setNewThemeInput] = useState<string>('');
  const [addingTheme, setAddingTheme] = useState(false);

  const availableThemes = useMemo(
    () => normalizeThemes([...(settings.savedThemes || []), ...existingThemes, ...localThemes]),
    [settings.savedThemes, existingThemes, localThemes],
  );

  // TTS State
  const [readingSpeed, setReadingSpeed] = useState<number>(1.0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('');
  const [playingCardAudioId, setPlayingCardAudioId] = useState<string | null>(null);

  useEffect(() => {
    if (isSpeechSupported()) {
      const loadVoices = () => {
        const v = getAvailableVoices();
        setVoices(v);
        if (v.length > 0) {
          const defaultEn = v.find(voice => voice.lang === 'en-US') || v[0];
          setSelectedVoiceURI(current => current || defaultEn.voiceURI);
        }
      };
      loadVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
      }
    }
    return () => {
      stopSpeech();
    };
  }, []);

  const activeTextForSpeech = useMemo(() => {
    if (inputMode === 'library') {
      return libraryChunksToExtract.map(c => c.text).join('\n\n');
    }
    return inputText;
  }, [inputMode, libraryChunksToExtract, inputText]);

  const voice: ReadAloudVoice =
    settings.readAloudVoice === 'ai' || !isSpeechSupported() ? 'ai' : 'device';
  const spokenText = useDeferredValue(activeTextForSpeech);
  const activeAiVoice = speechVoice(settings) || DEFAULT_SPEECH_VOICE;
  const pieces = useMemo(() => {
    const section = readerSection(spokenText);
    const cut = sectionPiecesForVoice(section, voice, activeAiVoice);
    const whole = spokenText.replace(/\s+/g, ' ').trim().slice(0, 600);
    return cut.length || !whole ? cut : [{ text: whole, from: 0, to: 0, paragraph: 0 }];
  }, [spokenText, voice, activeAiVoice]);

  const readAloud = useReadAloud({
    pieces,
    textKey: spokenText,
    voice,
    settings,
    rate: readingSpeed,
    aiRate: readingSpeed,
    voiceURI: selectedVoiceURI,
    onAiFailed: error =>
      showToast(
        `صدای هوش مصنوعی جواب نداد؛ با صدای دستگاه ادامه می‌دهم.${
          error instanceof Error && error.message ? ` \u2068${error.message}\u2069` : ''
        }`,
      ),
  });
  const isReading = readAloud.status !== 'idle';
  const isPaused = readAloud.status === 'paused';

  const handleToggleReadAloud = () => {
    if (!activeTextForSpeech.trim()) {
      showToast(
        inputMode === 'library'
          ? 'بخشی برای بلندخوانی انتخاب نشده است.'
          : 'اول متنی بنویس یا بچسبان تا خوانده شود.',
      );
      return;
    }
    readAloud.toggle();
  };

  const handleStopReading = () => readAloud.stop();

  const handlePlayCardSnippet = (textToPlay: string, cardKey: string) => {
    readAloud.pause();
    stopSpeech();
    setPlayingCardAudioId(cardKey);
    speakText(textToPlay, {
      rate: 0.95,
      voiceURI: selectedVoiceURI,
      onEnd: () => setPlayingCardAudioId(null),
      onError: () => setPlayingCardAudioId(null),
    });
  };

  const customWordCount = useMemo(() => countWords(inputText), [inputText]);
  const customSectionCount = useMemo(
    () => (inputText.trim() ? splitIntoChunks(inputText, DEFAULT_CHUNK_WORDS).length : 0),
    [inputText],
  );
  const libraryWordCount = useMemo(
    () => libraryChunksToExtract.reduce((sum, c) => sum + countWords(c.text), 0),
    [libraryChunksToExtract],
  );

  const effectiveSectionCount =
    inputMode === 'library' ? libraryChunksToExtract.length : customSectionCount;
  const canExtract =
    inputMode === 'library'
      ? !chapterLoading && libraryChunksToExtract.length > 0 && !!selectedChapter
      : !!inputText.trim();

  const handleSelectSource = (next: ExtractionSource) => {
    setSource(next);
    onUpdateSettings({ extractionSource: next });
  };

  const handleExtract = async () => {
    if (!canExtract) {
      showToast(
        inputMode === 'library'
          ? 'فصل یا بخش خوانده‌نشده‌ای برای استخراج انتخاب نشده است.'
          : 'اول متن انگلیسی را بنویس یا بچسبان.',
      );
      return;
    }

    handleStopReading();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setProgress({ done: 0, total: Math.max(1, effectiveSectionCount), found: 0, fallbackSections: 0 });
    try {
      const result = await extractFromLongText({
        text: inputMode === 'library' ? activeTextForSpeech : inputText.trim(),
        ...(inputMode === 'library' ? { chunks: libraryChunksToExtract } : {}),
        level: targetLevel,
        perSection: wordCount,
        source,
        existingFronts,
        knownTerms,
        includeGrammar: source === 'ai' && includeGrammar,
        kinds: extractKinds(settings),
        aiOptions: aiRequestOptions(settings),
        signal: controller.signal,
        onProgress: setProgress,
      });

      if (result.cards.length === 0) {
        showToast(
          result.failedSections > 0
            ? `استخراج نشد. ${
                result.aiError
                  ? `خطای هوش مصنوعی: ${result.aiError}`
                  : 'تنظیمات هوش مصنوعی یا اتصال اینترنت را بررسی کن.'
              }`
            : 'واژهٔ تازه‌ای مناسب این سطح پیدا نشد؛ بازهٔ بخش‌ها یا سطح هدف را تغییر بده.',
        );
        return;
      }

      setMarkedKnown(new Set());
      setExtractedCards(result.cards);
      setStep('review');
      if (targetLevel !== settings.userLevel) {
        onUpdateSettings({ userLevel: targetLevel as Settings['userLevel'] });
      }
      const notes = [
        result.stopped ? 'زودتر متوقف شد' : '',
        result.fallbackSections
          ? `${fa(result.fallbackSections)} بخش با دیکشنری رایگان${
              result.aiError ? `، چون ${result.aiError}` : ''
            }`
          : '',
        result.failedSections ? `${fa(result.failedSections)} بخش ناموفق` : '',
      ]
        .filter(Boolean)
        .join('؛ ');
      showToast(
        `${fa(result.cards.length)} مورد در ${fa(result.sections)} بخش پیدا شد${
          notes ? ` (${notes})` : ''
        }.`,
      );
    } catch (error) {
      console.error('Extraction error:', error);
      showToast((error as Error).message || 'استخراج واژه‌ها نشد.');
    } finally {
      abortRef.current = null;
      setIsLoading(false);
      setProgress(null);
    }
  };

  const handleStopExtraction = () => {
    abortRef.current?.abort();
  };

  const toggleSelectCard = (index: number) => {
    setExtractedCards(prev =>
      prev.map((c, i) => (i === index ? { ...c, selected: !c.selected } : c)),
    );
  };

  const handleSelectMode = (mode: 'all' | 'none' | 'new') => {
    setExtractedCards(prev =>
      prev.map(c => {
        const isKnown = markedKnown.has(normalizeTerm(c.front));
        if (mode === 'none' || isKnown) return { ...c, selected: false };
        if (mode === 'new') return { ...c, selected: !c.alreadyInDeck };
        return { ...c, selected: true };
      }),
    );
  };

  const updateCardField = <K extends keyof ExtractedWordCard>(
    index: number,
    field: K,
    value: ExtractedWordCard[K],
  ) => {
    setExtractedCards(prev => prev.map((c, i) => (i === index ? { ...c, [field]: value } : c)));
  };

  const handleToggleCardKnown = async (index: number) => {
    const card = extractedCards[index];
    if (!card) return;
    const key = normalizeTerm(card.front);
    if (!key) return;
    if (markedKnown.has(key)) {
      await onUnmarkKnown?.(card.front);
      setMarkedKnown(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    } else {
      await onMarkKnown?.(card.front);
      setMarkedKnown(prev => new Set(prev).add(key));
      setExtractedCards(prev =>
        prev.map((c, i) => (i === index ? { ...c, selected: false } : c)),
      );
    }
  };

  const handleCreateInlineTheme = () => {
    const clean = normalizeThemeName(newThemeInput);
    if (!clean) return;
    setLocalThemes(prev => normalizeThemes([...prev, clean]));
    setBatchTheme(clean);
    setNewThemeInput('');
    setAddingTheme(false);
    // Apply immediately to selected cards so one step suffices.
    setExtractedCards(prev =>
      prev.map(c =>
        c.selected
          ? { ...c, themes: normalizeThemes([...(c.themes || []), clean]) }
          : c,
      ),
    );
    showToast(`بستهٔ «${clean}» به کارت‌های انتخاب‌شده افزوده شد.`);
  };

  const handleApplyThemeToSelected = (themeName: string) => {
    const clean = normalizeThemeName(themeName);
    setBatchTheme(clean);
    if (!clean) return;
    setExtractedCards(prev =>
      prev.map(c =>
        c.selected
          ? { ...c, themes: normalizeThemes([...(c.themes || []), clean]) }
          : c,
      ),
    );
    showToast(`بستهٔ «${clean}» روی کارت‌های انتخاب‌شده قرار گرفت.`);
  };

  const toggleCardTheme = (index: number, themeName: string) => {
    const clean = normalizeThemeName(themeName);
    if (!clean) return;
    setExtractedCards(prev =>
      prev.map((c, i) => {
        if (i !== index) return c;
        const current = c.themes || [];
        const has = current.some(t => sameTheme(t, clean));
        const next = has ? current.filter(t => !sameTheme(t, clean)) : normalizeThemes([...current, clean]);
        return { ...c, themes: next };
      }),
    );
  };

  const handleSave = async () => {
    const selectedCards = extractedCards.filter(c => c.selected);
    if (selectedCards.length === 0) {
      showToast('دست‌کم یک مورد را برای ذخیره انتخاب کن.');
      return;
    }

    setIsLoading(true);
    try {
      if (inputMode === 'library' && selectedChapter) {
        const fallbackChunk = libraryChunksToExtract[0]?.index ?? 0;
        await onSaveChapterExtractedCards(
          selectedChapter.id,
          selectedCards.map(item => ({
            item,
            chunk: item.chunkIndex ?? fallbackChunk,
          })),
        );
      } else {
        const deckName = selectedDeckName.trim();
        if (!deckName) {
          showToast('یک دسته انتخاب کن یا نام دستهٔ تازه را بنویس.');
          return;
        }
        await onSaveExtractedCards(selectedCards, deckName);
      }
    } catch {
      showToast('کارت‌ها ذخیره نشدند.');
    } finally {
      setIsLoading(false);
    }
  };

  const selectedCount = extractedCards.filter(c => c.selected).length;
  const activeAi = aiRequestOptions(settings);
  const levelInfo = CEFR_LEVELS.find(l => l.id === targetLevel);
  const unreadSectionCount = selectedChapter
    ? Math.max(0, chapterChunks.filter((c, i) => c.trim() && !selectedChapter.completed.includes(i)).length)
    : 0;

  return (
    <div dir="rtl" className="font-fa max-w-4xl mx-auto w-full flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={step === 'review' ? () => setStep('input') : onCancel}
              aria-label="بازگشت"
              className="min-h-[44px] min-w-[44px] -ms-2 rounded-xl flex items-center justify-center text-ink dark:text-white hover:bg-stone-200/60 dark:hover:bg-slate-800"
            >
              <Icon.Back size={20} />
            </button>
            <h1 className="text-2xl md:text-3xl font-extrabold text-ink dark:text-white">
              استخراج واژه از متن
            </h1>
          </div>
          <p className="text-sm text-ink-muted dark:text-slate-400 leading-relaxed max-w-2xl">
            از کتاب‌ها و فصل‌های کتابخانه‌ات (با ثبت جایگاه دقیق در کتاب) یا از هر متن دلخواه، واژه‌ها و عبارت‌های هم‌سطح خودت را یکجا بیرون بکش و بررسی کن.
          </p>
          <p className="text-xs text-ink-muted dark:text-slate-400 flex flex-wrap items-center gap-x-2">
            <span>مدل فعال: <bdi dir="ltr" className="font-en font-semibold text-ink dark:text-slate-200">{activeAi.model}</bdi></span>
            <span aria-hidden="true">·</span>
            <span>سطح <bdi dir="ltr" className="font-en font-semibold text-ink dark:text-slate-200">{targetLevel}</bdi></span>
          </p>
        </div>

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 text-sm font-bold text-ink dark:text-slate-200 hover:border-brand-400 transition-colors whitespace-nowrap"
          >
            <Icon.Gear size={18} />
            <span>تنظیمات هوش مصنوعی</span>
          </button>
        )}
      </header>

      {step === 'input' && (
        <section className={`${panel} flex flex-col gap-5`}>
          {/* Input Mode Switch: Library vs Custom Text */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="منبع متن" className="inline-flex p-1 rounded-xl bg-stone-100 dark:bg-slate-700/80">
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'library'}
                onClick={() => {
                  handleStopReading();
                  setInputMode('library');
                }}
                className={segment(inputMode === 'library')}
              >
                از کتابخانهٔ من
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'custom'}
                onClick={() => {
                  handleStopReading();
                  setInputMode('custom');
                }}
                className={segment(inputMode === 'custom')}
              >
                متن دلخواه
              </button>
            </div>

            {/* Read-aloud controls */}
            <div className="flex flex-wrap items-center gap-2">
              {isReading && (
                <span className="text-xs font-bold text-brand-700 dark:text-brand-200">
                  {isPaused ? 'مکث خواندن' : readAloud.status === 'loading' ? 'آماده‌سازی صدا…' : 'در حال خواندن…'}
                </span>
              )}
              <button
                type="button"
                onClick={handleToggleReadAloud}
                disabled={!activeTextForSpeech.trim()}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-white transition-colors disabled:opacity-40 whitespace-nowrap ${
                  isReading && !isPaused ? 'bg-amber-600 hover:bg-amber-700' : 'bg-brand-500 hover:bg-brand-600'
                }`}
              >
                {isReading && !isPaused ? <Icon.Pause size={15} /> : <Icon.Speaker size={15} />}
                <span>{isReading && !isPaused ? 'مکث' : isPaused ? 'ادامهٔ خواندن' : 'بلند بخوان'}</span>
              </button>
              {isReading && (
                <button
                  type="button"
                  onClick={handleStopReading}
                  aria-label="توقف خواندن"
                  className="min-h-[40px] px-3 rounded-xl bg-stone-100 dark:bg-slate-700 text-xs font-bold text-ink dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-700 whitespace-nowrap"
                >
                  توقف
                </button>
              )}
            </div>
          </div>

          {inputMode === 'library' ? (
            liveSources.length === 0 ? (
              <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/50 p-5 text-sm text-ink-muted dark:text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p>هنوز کتاب یا مقاله‌ای در کتابخانه‌ات نداری. می‌توانی متن دلخواه بچسبانی یا اول کتاب اضافه کنی.</p>
                <button
                  type="button"
                  onClick={() => setInputMode('custom')}
                  className={smallButton}
                >
                  رفتن به متن دلخواه
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-4 rounded-2xl bg-stone-50/80 dark:bg-slate-900/50 p-4 sm:p-5 border border-stone-200/70 dark:border-slate-700/70">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-bold text-ink dark:text-slate-200">کتاب یا مقاله</span>
                    <select
                      value={selectedSourceId}
                      onChange={e => setSelectedSourceId(e.target.value)}
                      className={field}
                    >
                      {liveSources.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-bold text-ink dark:text-slate-200">فصل</span>
                    <select
                      value={selectedChapterId}
                      onChange={e => setSelectedChapterId(e.target.value)}
                      disabled={sourceChapters.length <= 1}
                      className={`${field} disabled:opacity-70`}
                    >
                      {sourceChapters.map(ch => (
                        <option key={ch.id} value={ch.id}>
                          {sourceChapters.length > 1 ? `فصل ${fa(ch.order)}: ${ch.title}` : ch.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Section Scope Selector */}
                <div className="flex flex-col gap-2.5">
                  <span className="text-sm font-bold text-ink dark:text-slate-200">بخش‌های مورد بررسی</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="بازهٔ بخش‌ها" className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setSectionScope('all')}
                        aria-pressed={sectionScope === 'all'}
                        className={segment(sectionScope === 'all')}
                      >
                        همهٔ بخش‌های فصل ({fa(chapterChunks.length)})
                      </button>
                      <button
                        type="button"
                        disabled={unreadSectionCount === 0}
                        onClick={() => setSectionScope('unread')}
                        aria-pressed={sectionScope === 'unread'}
                        className={`${segment(sectionScope === 'unread')} disabled:opacity-40`}
                      >
                        خوانده‌نشده‌ها ({fa(unreadSectionCount)})
                      </button>
                      {chapterChunks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSectionScope('range')}
                          aria-pressed={sectionScope === 'range'}
                          className={segment(sectionScope === 'range')}
                        >
                          بازهٔ دلخواه
                        </button>
                      )}
                    </div>

                    {sectionScope === 'range' && chapterChunks.length > 1 && (
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-ink-muted dark:text-slate-400">از بخش</span>
                        <select
                          aria-label="شروع بازهٔ بخش"
                          value={rangeStart}
                          onChange={e => setRangeStart(Number(e.target.value))}
                          className="min-h-[40px] px-2.5 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-ink dark:text-white tabular-nums"
                        >
                          {chapterChunks.map((_, idx) => (
                            <option key={idx} value={idx + 1}>
                              {fa(idx + 1)}
                            </option>
                          ))}
                        </select>
                        <span className="text-ink-muted dark:text-slate-400">تا</span>
                        <select
                          aria-label="پایان بازهٔ بخش"
                          value={rangeEnd}
                          onChange={e => setRangeEnd(Number(e.target.value))}
                          className="min-h-[40px] px-2.5 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-ink dark:text-white tabular-nums"
                        >
                          {chapterChunks.map((_, idx) => (
                            <option key={idx} value={idx + 1}>
                              {fa(idx + 1)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {chapterLoading ? (
                    <p className="text-xs text-ink-muted dark:text-slate-400">در حال بارگذاری متن فصل…</p>
                  ) : chapterLoadError ? (
                    <p className="text-xs text-red-700 dark:text-red-300">{chapterLoadError}</p>
                  ) : (
                    <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed tabular-nums">
                      {fa(libraryChunksToExtract.length)} بخش ({fa(libraryWordCount)} واژه) آمادهٔ بررسی است · کارت‌های ذخیره‌شده به دستهٔ «{selectedSource?.title}» و همان بخشِ کتاب وصل می‌شوند.
                    </p>
                  )}

                  {!chapterLoading && libraryChunksToExtract.length > 0 && (
                    <p
                      dir="ltr"
                      className="font-read text-xs sm:text-sm text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900/80 rounded-xl p-3 line-clamp-3 leading-relaxed border border-stone-200/60 dark:border-slate-700/60"
                    >
                      {libraryChunksToExtract[0].text.slice(0, 320)}
                      {libraryChunksToExtract[0].text.length > 320 ? '…' : ''}
                    </p>
                  )}
                </div>
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3">
              <label htmlFor="ai-text-input" className="text-sm font-bold text-ink dark:text-white">
                متن انگلیسی دلخواه
              </label>
              <textarea
                id="ai-text-input"
                rows={9}
                dir={inputText ? 'ltr' : 'rtl'}
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                placeholder="مقاله، یادداشت، داستان یا متن سخنرانی را اینجا بچسبان…"
                className={`w-full p-4 rounded-2xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900/50 text-ink dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-brand-500 text-sm leading-relaxed ${
                  inputText ? 'font-read text-base' : ''
                }`}
              />
              {customWordCount > 0 && (
                <p className="text-xs text-ink-muted dark:text-slate-400 tabular-nums">
                  {fa(customWordCount)} واژه · در {fa(customSectionCount)} بخش {fa(DEFAULT_CHUNK_WORDS)} واژه‌ای بررسی می‌شود.
                </p>
              )}
            </div>
          )}

          {/* Audio Voice & Speed Subbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted dark:text-slate-400 bg-stone-50 dark:bg-slate-900/40 p-3 rounded-2xl">
            <div role="group" aria-label="صدای خواندن" className="flex p-0.5 rounded-lg bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
              {(['device', 'ai'] as ReadAloudVoice[]).map(v => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={voice === v}
                  onClick={() => onUpdateSettings({ readAloudVoice: v })}
                  disabled={v === 'device' && !isSpeechSupported()}
                  className={`min-h-[32px] px-2.5 rounded-md disabled:opacity-40 whitespace-nowrap ${
                    voice === v ? 'bg-brand-500 text-white font-bold' : 'text-ink dark:text-slate-300'
                  }`}
                >
                  {v === 'device' ? 'صدای دستگاه' : 'صدای هوش مصنوعی'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-ink dark:text-slate-300">سرعت</span>
              <div role="group" aria-label="سرعت صدا" className="flex items-center gap-1 tabular-nums">
                {[0.75, 1.0, 1.25, 1.5].map(rate => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setReadingSpeed(rate)}
                    aria-pressed={readingSpeed === rate}
                    className={`min-h-[32px] px-2 rounded-md transition-colors whitespace-nowrap ${
                      readingSpeed === rate
                        ? 'bg-brand-500 text-white font-bold'
                        : 'bg-white dark:bg-slate-800 text-ink dark:text-slate-300 hover:bg-stone-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {fa(rate)}×
                  </button>
                ))}
              </div>
            </div>

            {voices.length > 0 && voice === 'device' && (
              <label className="flex items-center gap-2 min-w-0 max-w-full">
                <span className="font-bold text-ink dark:text-slate-300 shrink-0">گوینده</span>
                <select
                  dir="ltr"
                  value={selectedVoiceURI}
                  onChange={e => setSelectedVoiceURI(e.target.value)}
                  className="font-en min-w-0 max-w-[190px] truncate min-h-[32px] px-2 text-[11px] rounded-lg border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-ink dark:text-slate-200"
                >
                  {voices.map(v => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Extraction Source (AI vs Free Dict) */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <span id="source-label" className="text-sm font-bold text-ink dark:text-slate-200">
                موتور استخراج
              </span>
              <div role="group" aria-labelledby="source-label" className="inline-flex gap-1 p-1 rounded-xl bg-stone-100 dark:bg-slate-700">
                <button
                  type="button"
                  onClick={() => handleSelectSource('ai')}
                  aria-pressed={source === 'ai'}
                  className={segment(source === 'ai')}
                >
                  هوش مصنوعی
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSource('free')}
                  aria-pressed={source === 'free'}
                  className={segment(source === 'free')}
                >
                  دیکشنری رایگان
                </button>
              </div>
              {source === 'ai' && (
                <label className="inline-flex items-center gap-2 text-sm text-ink dark:text-slate-300 cursor-pointer min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={includeGrammar}
                    onChange={e => setIncludeGrammar(e.target.checked)}
                    className="w-[18px] h-[18px] accent-brand-500"
                  />
                  <span>الگوهای دستوری هم استخراج شود</span>
                </label>
              )}
            </div>
            {source === 'free' && (
              <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                بدون هوش مصنوعی، واژه‌های کم‌بسامد از دیکشنری رایگان معنی می‌شوند؛ برای عبارت‌ها و نکته‌های دستوری، هوش مصنوعی دقیق‌تر است.
              </p>
            )}
          </div>

          {/* Level, Density & Destination */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <p id="level-label" className={fieldLabel}>سطح هدف</p>
              <div role="group" aria-labelledby="level-label" className="grid grid-cols-4 gap-1.5">
                {CEFR_LEVELS.map(lvl => (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setTargetLevel(lvl.id)}
                    aria-pressed={targetLevel === lvl.id}
                    title={lvl.label}
                    className={`font-en min-h-[42px] px-1 text-xs font-bold rounded-xl border transition-colors text-center whitespace-nowrap ${
                      targetLevel === lvl.id
                        ? 'bg-brand-500 text-white border-brand-500'
                        : 'bg-stone-50 dark:bg-slate-700 text-ink dark:text-slate-200 border-stone-200 dark:border-slate-600 hover:bg-stone-100 dark:hover:bg-slate-600'
                    }`}
                  >
                    {lvl.id}
                  </button>
                ))}
              </div>
              {levelInfo && (
                <p className="text-xs text-ink-muted dark:text-slate-400 mt-1.5">
                  <bdi dir="ltr" className="font-en font-semibold">{levelInfo.id}</bdi> · {levelInfo.label}؛ واژه‌های ساده‌تر از این سطح تیک نمی‌خورند.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-4">
              <div>
                <div className="flex flex-wrap justify-between items-baseline gap-x-3 gap-y-0.5 mb-1.5">
                  <label htmlFor="per-section" className="text-sm font-bold text-ink dark:text-slate-200">
                    تعداد واژه از هر بخش
                  </label>
                  <span className="text-xs font-bold text-brand-700 dark:text-brand-300 tabular-nums">
                    {fa(wordCount)} از هر بخش
                    {effectiveSectionCount > 1 ? ` · حداکثر ${fa(wordCount * effectiveSectionCount)}` : ''}
                  </span>
                </div>
                <input
                  id="per-section"
                  type="range"
                  min="2"
                  max="15"
                  step="1"
                  value={wordCount}
                  onChange={e => setWordCount(parseInt(e.target.value, 10))}
                  className="w-full h-2 rounded-lg cursor-pointer accent-brand-500"
                />
                <div className="flex justify-between text-[11px] text-ink-muted dark:text-slate-400 px-1 mt-1 tabular-nums">
                  <span>{fa(2)} (گزیده)</span>
                  <span>{fa(6)} (متعادل)</span>
                  <span>{fa(15)} (کامل)</span>
                </div>
              </div>

              {inputMode === 'custom' && (
                <div>
                  <label htmlFor="target-deck" className={fieldLabel}>دستهٔ مقصد</label>
                  {!isCustomDeck && decks.length > 0 ? (
                    <div className="flex gap-2">
                      <select
                        id="target-deck"
                        value={selectedDeckName}
                        onChange={e => setSelectedDeckName(e.target.value)}
                        className={`${field} flex-1 min-w-0`}
                      >
                        {decks.map(d => (
                          <option key={d.id} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomDeck(true);
                          setSelectedDeckName('');
                        }}
                        className="shrink-0 inline-flex items-center gap-1 min-h-[44px] px-3.5 rounded-xl text-xs font-bold text-brand-700 dark:text-brand-200 bg-brand-50 dark:bg-brand-900/40 hover:bg-brand-100 dark:hover:bg-brand-900/60 transition-colors whitespace-nowrap"
                      >
                        <Icon.Plus size={15} />
                        <span>دستهٔ تازه</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        id="target-deck"
                        type="text"
                        dir="auto"
                        placeholder="نام دستهٔ مقصد"
                        value={selectedDeckName}
                        onChange={e => setSelectedDeckName(e.target.value)}
                        className={`${field} flex-1 min-w-0 border-brand-500`}
                      />
                      {decks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomDeck(false);
                            setSelectedDeckName(decks[0]?.name || 'کارت‌های دستی');
                          }}
                          className="shrink-0 min-h-[44px] px-3 rounded-xl text-xs font-bold text-ink-muted dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-700 whitespace-nowrap"
                        >
                          لغو
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {progress && (
            <div role="status" className="flex flex-col gap-1.5">
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs text-ink-muted dark:text-slate-400 tabular-nums">
                <span>
                  بخش {fa(Math.min(progress.done + 1, progress.total))} از {fa(progress.total)} · {fa(progress.found)} مورد پیدا شد
                </span>
                {progress.fallbackSections > 0 && (
                  <span className="text-amber-700 dark:text-amber-300">
                    {fa(progress.fallbackSections)} بخش با دیکشنری رایگان
                  </span>
                )}
              </div>
              <div className="w-full h-2 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className="h-full bg-brand-500 rounded-full transition-opacity duration-200"
                  style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                />
              </div>
            </div>
          )}

          <div className="pt-4 flex flex-wrap items-center justify-end gap-3 border-t border-stone-100 dark:border-slate-700">
            {isLoading && (
              <button
                type="button"
                onClick={handleStopExtraction}
                className="min-h-[44px] px-4 rounded-xl text-sm font-bold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap"
              >
                توقف
              </button>
            )}
            <button type="button" onClick={onCancel} className={secondaryButton}>
              بازگشت
            </button>
            <button
              type="button"
              disabled={isLoading || !canExtract}
              onClick={() => void handleExtract()}
              className={`${primaryButton} w-full sm:w-auto`}
            >
              {isLoading ? (
                <>
                  <Spinner />
                  <span>در حال استخراج…</span>
                </>
              ) : (
                <>
                  <Icon.Bolt size={16} />
                  <span>
                    استخراج با {source === 'free' ? 'دیکشنری رایگان' : 'هوش مصنوعی'} (سطح <bdi dir="ltr" className="font-en">{targetLevel}</bdi>)
                  </span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {step === 'review' && (
        <>
          {/* Review Toolbar & Batch Theme Assignment */}
          <section className={`${panel} flex flex-col gap-4`}>
            <div className="flex flex-wrap justify-between items-start sm:items-center gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted dark:text-slate-400 mb-0.5 tabular-nums">
                  <span>{fa(extractedCards.length)} مورد پیدا شد</span>
                  <span aria-hidden="true">·</span>
                  <span>{fa(selectedCount)} انتخاب‌شده</span>
                  {inputMode === 'library' && selectedSource && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>مقصد: «{selectedSource.title}»</span>
                    </>
                  )}
                </p>
                <h2 className="text-lg font-extrabold text-ink dark:text-white">
                  بازبینی و انتخاب واژه‌ها پیش از ذخیره
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => handleSelectMode('new')} className={smallButton}>
                  فقط تازه‌ها
                </button>
                <button type="button" onClick={() => handleSelectMode('all')} className={smallButton}>
                  انتخاب همه
                </button>
                <button type="button" onClick={() => handleSelectMode('none')} className={smallButton}>
                  هیچ‌کدام
                </button>
              </div>
            </div>

            {/* Batch Theme Bar */}
            <div className="pt-3 border-t border-stone-100 dark:border-slate-700/70 flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-bold text-ink dark:text-slate-200">بستهٔ موضوعی برای انتخاب‌شده‌ها:</span>
              {availableThemes.length > 0 && !addingTheme && (
                <select
                  aria-label="بستهٔ موضوعی دسته‌جمعی"
                  value={batchTheme}
                  onChange={e => handleApplyThemeToSelected(e.target.value)}
                  className="min-h-[40px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 bg-stone-50 dark:bg-slate-900 text-ink dark:text-white font-bold"
                >
                  <option value="">انتخاب بستهٔ موجود…</option>
                  {availableThemes.map(t => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              )}
              {!addingTheme ? (
                <button
                  type="button"
                  onClick={() => setAddingTheme(true)}
                  className="min-h-[40px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 text-brand-700 dark:text-brand-300 font-bold hover:bg-brand-50 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  + بستهٔ موضوعی تازه
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newThemeInput}
                    onChange={e => setNewThemeInput(e.target.value)}
                    placeholder="نام بسته (مثلاً سفر، کار، پزشکی)"
                    className="min-h-[40px] px-3 rounded-xl border border-brand-400 bg-white dark:bg-slate-900 text-ink dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleCreateInlineTheme}
                    disabled={!newThemeInput.trim()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-brand-500 text-white font-bold disabled:opacity-40 whitespace-nowrap"
                  >
                    افزودن به انتخاب‌شده‌ها
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingTheme(false);
                      setNewThemeInput('');
                    }}
                    className="min-h-[40px] px-3 rounded-xl text-ink-muted dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    انصراف
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Extracted Items Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {extractedCards.map((card, idx) => {
              const normKey = normalizeTerm(card.front);
              const isMarkedKnown = markedKnown.has(normKey);
              const kindLabel = card.kind ? KIND_LABEL[card.kind] : undefined;
              const metaParts: string[] = [];
              if (kindLabel && card.kind !== 'word') metaParts.push(kindLabel);
              if (card.level) metaParts.push(card.level);
              if (inputMode === 'library' && typeof card.chunkIndex === 'number') {
                metaParts.push(`بخش ${fa(card.chunkIndex + 1)}`);
              }
              if (card.alreadyInDeck) metaParts.push('قبلاً کارت دارد');

              return (
                <article
                  key={`${card.front}-${idx}`}
                  className={`min-w-0 rounded-3xl p-5 border transition-opacity duration-200 flex flex-col gap-3 ${
                    isMarkedKnown
                      ? 'bg-stone-100/70 dark:bg-slate-900/40 border-stone-200/60 dark:border-slate-800 opacity-60'
                      : card.selected
                        ? 'bg-white dark:bg-slate-800 border-brand-400 dark:border-brand-600'
                        : 'bg-stone-50/80 dark:bg-slate-900/50 border-stone-200/80 dark:border-slate-700 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        id={`card-check-${idx}`}
                        checked={!!card.selected}
                        disabled={isMarkedKnown}
                        onChange={() => toggleSelectCard(idx)}
                        aria-label={`انتخاب ${card.front}`}
                        className="mt-1.5 w-5 h-5 shrink-0 cursor-pointer accent-brand-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3
                            dir="ltr"
                            className="font-read text-xl font-bold text-ink dark:text-white tracking-tight break-words min-w-0"
                          >
                            {card.front}
                          </h3>
                          <button
                            type="button"
                            onClick={() => handlePlayCardSnippet(card.front, `card-${idx}`)}
                            className="min-h-[36px] min-w-[36px] shrink-0 flex items-center justify-center rounded-full text-ink-muted dark:text-slate-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-slate-700 transition-colors"
                            title="شنیدن تلفظ"
                            aria-label={`شنیدن تلفظ ${card.front}`}
                          >
                            <Icon.Speaker
                              size={16}
                              className={playingCardAudioId === `card-${idx}` ? 'text-brand-600 dark:text-brand-300' : ''}
                            />
                          </button>
                        </div>

                        {/* Clean zero-pill typographic metadata */}
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted dark:text-slate-400 mt-0.5">
                          {posLabel(card.partOfSpeech) && (
                            <bdi dir="ltr" className="font-en">
                              {posLabel(card.partOfSpeech)}
                            </bdi>
                          )}
                          {card.pronunciation && (
                            <>
                              {card.partOfSpeech && <span aria-hidden="true">·</span>}
                              <bdi dir="ltr" className="font-en text-brand-700 dark:text-brand-300">
                                {card.pronunciation}
                              </bdi>
                            </>
                          )}
                          {metaParts.map((m, mIdx) => (
                            <React.Fragment key={mIdx}>
                              {(mIdx > 0 || card.partOfSpeech || card.pronunciation) && (
                                <span aria-hidden="true">·</span>
                              )}
                              <span>{m}</span>
                            </React.Fragment>
                          ))}
                        </p>
                      </div>
                    </div>

                    {onMarkKnown && (
                      <button
                        type="button"
                        onClick={() => void handleToggleCardKnown(idx)}
                        className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                          isMarkedKnown
                            ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200'
                            : 'bg-stone-100 hover:bg-emerald-50 text-ink-muted hover:text-emerald-800 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {isMarkedKnown ? 'بلدم · واگرد' : 'بلدم'}
                      </button>
                    )}
                  </div>

                  {card.alreadyInDeck && inputMode === 'library' && !isMarkedKnown && (
                    <p className="text-[11px] text-ink-muted dark:text-slate-400">
                      با تیک زدن، جملهٔ همین بخش به کارتِ موجودت اضافه می‌شود بدون آن‌که کارت تکراری ساخته شود.
                    </p>
                  )}

                  {!isMarkedKnown && (
                    <div className="flex flex-col gap-3 pt-2.5 border-t border-stone-100 dark:border-slate-700/60 text-sm">
                      <label className="flex flex-col gap-1">
                        <span className={smallLabel}>معنی فارسی</span>
                        <input
                          type="text"
                          dir="rtl"
                          value={card.back}
                          onChange={e => updateCardField(idx, 'back', e.target.value)}
                          className="w-full min-h-[42px] px-3 text-sm rounded-xl border border-stone-200 dark:border-slate-600 bg-stone-50 dark:bg-slate-700/70 text-ink dark:text-white font-medium focus:border-brand-500 focus:outline-none"
                        />
                      </label>

                      {card.sourceSentence && (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className={smallLabel}>جملهٔ متن</span>
                            <button
                              type="button"
                              onClick={() => handlePlayCardSnippet(card.sourceSentence!, `src-${idx}`)}
                              className="inline-flex items-center gap-1 min-h-[32px] text-xs text-brand-700 dark:text-brand-300 hover:underline whitespace-nowrap"
                            >
                              <Icon.Speaker size={13} />
                              <span>شنیدن</span>
                            </button>
                          </div>
                          <p
                            dir="ltr"
                            className="font-read text-sm text-slate-700 dark:text-slate-200 bg-stone-50 dark:bg-slate-900/50 p-3 rounded-xl leading-relaxed break-words"
                          >
                            {card.sourceSentence}
                          </p>
                        </div>
                      )}

                      {card.definition && card.definition.length > 0 && (
                        <div>
                          <p className={`${smallLabel} mb-0.5`}>تعریف</p>
                          <p dir="ltr" className="font-en text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                            {card.definition[0]}
                          </p>
                        </div>
                      )}

                      {card.kind === 'grammar' && (card.grammarPattern || card.practicePrompt) && (
                        <div className="flex flex-col gap-1">
                          {card.grammarPattern && (
                            <p dir="ltr" className="text-xs font-mono text-rose-700 dark:text-rose-300 break-words">
                              {card.grammarPattern}
                            </p>
                          )}
                          {card.practicePrompt && (
                            <p className="text-xs text-slate-700 dark:text-slate-300">{card.practicePrompt}</p>
                          )}
                        </div>
                      )}

                      {card.notes && (
                        <p className="text-xs text-ink-muted dark:text-slate-400 leading-relaxed">
                          نکته: {card.notes}
                        </p>
                      )}

                      {/* Per-card Thematic Bundles */}
                      {availableThemes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-ink-muted dark:text-slate-400">بسته:</span>
                          {availableThemes.map(t => {
                            const active = (card.themes || []).some(ct => sameTheme(ct, t));
                            return (
                              <button
                                key={t}
                                type="button"
                                onClick={() => toggleCardTheme(idx, t)}
                                aria-pressed={active}
                                className={`min-h-[30px] px-2.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                                  active
                                    ? 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200 font-bold'
                                    : 'bg-stone-100 text-ink-muted dark:bg-slate-700/70 dark:text-slate-300 hover:bg-stone-200'
                                }`}
                              >
                                {t}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Sticky Review Footer */}
          <div className="sticky bottom-20 md:bottom-4 z-10 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md rounded-2xl p-4 border border-stone-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <button
              type="button"
              onClick={() => setStep('input')}
              className={secondaryButton}
            >
              تغییر متن یا تنظیمات
            </button>
            <button
              type="button"
              disabled={isLoading || selectedCount === 0}
              onClick={() => void handleSave()}
              className={primaryButton}
            >
              {isLoading ? (
                <>
                  <Spinner />
                  <span>در حال ذخیره…</span>
                </>
              ) : inputMode === 'library' && selectedSource ? (
                <span>ثبت {fa(selectedCount)} مورد در «{selectedSource.title}»</span>
              ) : (
                <span>ذخیرهٔ {fa(selectedCount)} کارت در «{selectedDeckName || 'دسته'}»</span>
              )}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default AiTextExtractorView;
