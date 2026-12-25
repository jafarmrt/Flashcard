import React, { useEffect, useState, useMemo } from 'react';
import { Flashcard, Deck } from '../types';
import { fetchAudioData } from '../services/dictionaryService';
import { CardPlace, originText } from '../services/library';
import { meetingsOf } from '../services/meetings';
import { fa, Icon } from './common/ui';
import { isLeech, lacksExtras } from '../services/cardExtras';
import type { RefreshSource } from '../services/cardRefresh';
import { displayDeckName } from '../services/drivingMode';
import { cardHasTheme, normalizeThemes, themeSummaries } from '../services/wordThemes';
import { ImproveCardsPanel, type ImprovementPick } from './ImproveCardsPanel';
import { StandardizePanel } from './StandardizePanel';
import { standardPlan } from '../services/cardFields';
import { searchMatcher } from '../services/persianText';
import { STYLE_FIELDS, STYLE_LABEL } from '../services/cardStyle';
import type { PartOfSpeech } from '../types';
import { ConfirmDeleteCards } from './common/ConfirmDeleteCards';

interface FlashcardListProps {
  cards: Flashcard[];
  decks: Deck[];
  savedThemes?: string[];
  onEdit: (card: Flashcard) => void;
  onDelete: (ids: string[]) => Promise<void>; // called after the user confirmed
  onBackToDecks: () => void;
  onCompleteCard: (cardId: string) => Promise<void>;
  onAutoFixAll: () => void;
  onStopAutoFix: () => void;
  autoFixProgress: { current: number, total: number } | null;
  places?: Map<string, CardPlace[]>; // where each card was met while reading
  onFillExtras?: (cards: Flashcard[]) => void; // synonyms, word family… for the cards that lack them
  extrasProgress?: { current: number, total: number } | null;
  onStopFillExtras?: () => void;
  aiSources?: RefreshSource[]; // the AI services set up on this device, for improving cards
  onApplyImprovements?: (picks: ImprovementPick[]) => Promise<void>;
  onStandardize?: (picks: Map<string, PartOfSpeech>) => Promise<boolean>; // old cards' fields to their standard form
}

const EditIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>;
const DeleteIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>;
const CompleteIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 3 2.5 5L10 3l2.5 5L15 3l2.5 5L20 3"/><path d="M10 13a2.5 2.5 0 0 0-2.5 2.5V21h5v-5.5A2.5 2.5 0 0 0 10 13Z"/><path d="M5 21h14"/></svg>;
const LoadingIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-spin" aria-hidden="true"><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line></svg>;
const SearchIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>;
const MagicWandIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m19 2 2 2-2 2-2-2 2-2Z"/><path d="m5 17 2 2-2 2-2-2 2-2Z"/><path d="m15 17 2 2-2 2-2-2 2-2Z"/><path d="M14.5 4 2.5 16 5.5 19 17.5 7 14.5 4Z"/><line x1="21.5" y1="11" x2="17.5" y2="7"/></svg>;
const StopIcon = () => <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>;

const missingSummaryText = (card: Flashcard): string | null => {
    const missing: string[] = [];
    if (!card.audioSrc) missing.push('صدا');
    if (!card.pronunciation) missing.push('تلفظ');
    if (!card.definition?.length) missing.push('تعریف');
    if (!card.exampleSentenceTarget?.length) missing.push('مثال');
    return missing.length > 0 ? `بدون ${missing.join('، ')}` : null;
};


// "Source: Book title and 2 more · Gemini · gemini-2.5-flash"
const CardSource: React.FC<{ places?: CardPlace[]; origin: string | null }> = ({ places = [], origin }) => {
    const titles = Array.from(new Set(places.map(p => p.sourceTitle)));
    const met = meetingsOf(places).total;
    if (titles.length === 0 && !origin) return null;
    return (
        <p className="mt-1 flex items-center gap-1 min-w-0 text-xs text-ink-muted dark:text-slate-400">
            {titles.length > 0 && <>
                <span className="shrink-0">منبع:</span>
                <bdi dir="auto" className="font-read font-medium text-ink dark:text-slate-300 truncate min-w-0">{titles[0]}</bdi>
                {titles.length > 1 && <span className="shrink-0">و {fa(titles.length - 1)} منبع دیگر</span>}
                {met > 0 && <span className="shrink-0">({fa(met)} بخش)</span>}
            </>}
            {titles.length > 0 && origin && <span className="shrink-0" aria-hidden="true">·</span>}
            {origin && <>
                <span className="shrink-0">سازنده:</span>
                <bdi dir="auto" className="truncate min-w-0">{origin}</bdi>
            </>}
        </p>
    );
};

const control = 'block w-full min-h-[44px] rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm text-ink dark:text-white focus:border-brand-500 focus:outline-none';

const FlashcardList: React.FC<FlashcardListProps> = ({ cards, decks, savedThemes = [], onEdit, onDelete, onBackToDecks, onCompleteCard, onAutoFixAll, onStopAutoFix, autoFixProgress, places, onFillExtras, extrasProgress, onStopFillExtras, aiSources, onApplyImprovements, onStandardize }) => {
  const [improving, setImproving] = useState(false);
  const [standardizing, setStandardizing] = useState(false);
  const plan = useMemo(() => standardPlan(cards), [cards]);
  const [show, setShow] = useState<'all' | 'leech' | 'no-extras'>('all');
  const [sortKey, setSortKey] = useState<string>('front-asc');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
  const [selectedTheme, setSelectedTheme] = useState<string>('all');
  const [style, setStyle] = useState('all'); // "formality:formal"
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [completingCardId, setCompletingCardId] = useState<string | null>(null);
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  // Choosing cards to delete: off until «انتخاب» is pressed, so the list
  // stays as it was for everything else.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [toDelete, setToDelete] = useState<Flashcard[] | null>(null);
  const CARDS_PER_PAGE = 100;

  const decksById = useMemo(() => new Map(decks.map(deck => [deck.id, displayDeckName(deck.name)])), [decks]);
  const bundleOptions = useMemo(() => themeSummaries(cards, savedThemes), [cards, savedThemes]);

  const filteredCards = useMemo(() => {
    let result = cards;

    // 1. Deck Filter
    if (selectedDeckId !== 'all') {
        result = result.filter(card => card.deckId === selectedDeckId);
    }

    // 2. Thematic Bundle Filter
    if (selectedTheme !== 'all') {
        result = result.filter(card => cardHasTheme(card, selectedTheme));
    }

    if (show === 'leech') result = result.filter(isLeech);
    else if (show === 'no-extras') result = result.filter(lacksExtras);

    if (style !== 'all') result = result.filter(card => STYLE_FIELDS.some(f => `${f}:${card[f]}` === style));

    // 3. Search Filter
    if (searchQuery.trim()) {
        const matches = searchMatcher(searchQuery);
        result = result.filter(card => matches(card.front, card.back, ...(card.themes || [])));
    }

    return result;
  }, [cards, selectedDeckId, selectedTheme, searchQuery, show, style]);

  // Only the styles some card has.
  const styleOptions = useMemo(() => STYLE_FIELDS.flatMap(f => Object.entries(STYLE_LABEL[f])
    .filter(([value]) => value !== 'both')
    .map(([value, name]) => ({ id: `${f}:${value}`, name, count: cards.filter(c => c[f] === value).length }))
    .filter(o => o.count > 0)), [cards]);

  const leechCount = useMemo(() => cards.filter(isLeech).length, [cards]);
  const missingExtras = useMemo(() => cards.filter(lacksExtras), [cards]);

  const sortedCards = useMemo(() => {
    let sortableCards = [...filteredCards];
    sortableCards.sort((a, b) => {
        switch (sortKey) {
            case 'front-asc':
                return a.front.localeCompare(b.front);
            case 'front-desc':
                return b.front.localeCompare(a.front);
            case 'back-asc':
                return a.back.localeCompare(b.back);
            case 'back-desc':
                return b.back.localeCompare(a.back);
            case 'latest':
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            case 'needs-audio':
                if (!a.audioSrc && b.audioSrc) return -1;
                if (a.audioSrc && !b.audioSrc) return 1;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); // secondary sort
            default:
                return 0;
        }
    });
    return sortableCards;
  }, [filteredCards, sortKey]);

  const paginatedCards = useMemo(() => {
    const startIndex = (currentPage - 1) * CARDS_PER_PAGE;
    return sortedCards.slice(startIndex, startIndex + CARDS_PER_PAGE);
  }, [sortedCards, currentPage]);

  const totalPages = Math.ceil(sortedCards.length / CARDS_PER_PAGE);

  // Deleting the whole last page leaves no page to show: step back.
  useEffect(() => {
      if (currentPage > Math.max(1, totalPages)) setCurrentPage(Math.max(1, totalPages));
  }, [currentPage, totalPages]);

  // Only cards in the list as it is filtered now count as chosen, so a
  // card hidden by a later search is never deleted unseen.
  const chosen: Flashcard[] = useMemo(() => sortedCards.filter(c => selected.has(c.id)), [sortedCards, selected]);
  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allPageChosen = paginatedCards.length > 0 && paginatedCards.every(c => selected.has(c.id));
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  const confirmDelete = async () => {
    if (!toDelete) return;
    const ids = toDelete.map(c => c.id);
    await onDelete(ids);
    setToDelete(null);
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => next.delete(id));
      return next;
    });
  };

  // Back to the first page when the filters change. (It used to set state
  // inside useMemo, that is during a render, which React does not allow.)
  useEffect(() => {
      setCurrentPage(1);
  }, [selectedDeckId, selectedTheme, searchQuery, sortKey, show, style]);


  const playAudio = async (audioUrl: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (playingAudioUrl) return;
    setPlayingAudioUrl(audioUrl);
    try {
      const dataUrl = await fetchAudioData(audioUrl);
      const audio = new Audio(dataUrl);
      audio.play();
      audio.addEventListener('ended', () => setPlayingAudioUrl(null));
      audio.addEventListener('error', () => setPlayingAudioUrl(null));
    } catch (error) {
      console.error("Failed to play audio:", error);
      setPlayingAudioUrl(null);
    }
  };

  const handleComplete = async (cardId: string) => {
    setCompletingCardId(cardId);
    await onCompleteCard(cardId);
    setCompletingCardId(null);
  };

  if (cards.length === 0) {
    return (
      <div dir="rtl" className="font-fa max-w-5xl mx-auto w-full text-center py-16 px-5 bg-white dark:bg-slate-800 rounded-3xl">
        <span className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-brand-100 text-brand-500 dark:bg-brand-900/60 dark:text-brand-200 flex items-center justify-center"><Icon.Cards size={28} /></span>
        <h1 className="text-2xl font-extrabold text-ink dark:text-white">هنوز کارتی نداری</h1>
        <p className="mt-2 text-ink-muted dark:text-slate-400">با دکمهٔ «+» اولین کارت را بساز، یا از تنظیمات کارت‌ها را از فایل CSV وارد کن.</p>
      </div>
    );
  }

  const actionButtonClasses = "w-9 h-9 flex items-center justify-center rounded-full transition-colors hover:bg-slate-100 dark:hover:bg-slate-700";


  return (
    <div dir="rtl" className="font-fa max-w-5xl mx-auto w-full flex flex-col gap-4">
        <header className="flex flex-wrap items-center gap-3">
            <button onClick={onBackToDecks} aria-label="بازگشت به دسته‌ها" title="بازگشت به دسته‌ها"
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-ink dark:text-white hover:bg-slate-200 dark:hover:bg-slate-800">
                <Icon.Back size={20} />
            </button>
            <div className="flex-1 min-w-0">
                <h1 className="text-2xl font-extrabold text-ink dark:text-white">کارت‌ها</h1>
                <p className="text-sm text-ink-muted dark:text-slate-400">
                    {sortedCards.length === cards.length ? `${fa(cards.length)} کارت` : `${fa(sortedCards.length)} از ${fa(cards.length)} کارت`}
                </p>
            </div>
            <div className="flex gap-2 w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
                <button type="button" onClick={() => selecting ? stopSelecting() : setSelecting(true)} aria-pressed={selecting}
                    title="چند کارت را انتخاب کن تا با هم حذف شوند"
                    className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold border transition-colors shrink-0 ${selecting ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900' : 'text-ink dark:text-slate-200 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'}`}>
                    {selecting ? 'پایان انتخاب' : 'انتخاب'}
                </button>
                {onApplyImprovements && aiSources && aiSources.length > 0 && (
                    <button onClick={() => setImproving(true)} disabled={!!autoFixProgress || !!extrasProgress} title="بخش‌هایی را که انتخاب می‌کنی، برای کارت‌های همین فهرست با هوش مصنوعی بهبود بده"
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold text-brand-700 dark:text-brand-200 bg-white dark:bg-slate-800 border border-brand-200 dark:border-brand-700 hover:bg-brand-50 dark:hover:bg-slate-700 transition-colors shrink-0 disabled:opacity-50 whitespace-nowrap">
                        <MagicWandIcon />
                        <span>بهبود<span className="hidden sm:inline"> با هوش مصنوعی</span></span>
                    </button>
                )}
                {autoFixProgress ? (
                     <button onClick={onStopAutoFix} className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700 transition-colors shrink-0">
                        <StopIcon /> توقف ({fa(autoFixProgress.current)} از {fa(autoFixProgress.total)})
                     </button>
                ) : (
                    <button onClick={onAutoFixAll} disabled={!!extrasProgress} title="فقط جاهای خالی کارت‌ها پر می‌شود"
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold text-white bg-brand-500 hover:bg-brand-600 transition-colors shrink-0">
                        <MagicWandIcon /> تکمیل خودکار همه
                    </button>
                )}
            </div>
        </header>

        {improving && onApplyImprovements && aiSources && (
            <ImproveCardsPanel cards={sortedCards} sources={aiSources} onApply={onApplyImprovements} onClose={() => setImproving(false)} />
        )}

        {onStandardize && (plan.cards > 0 || plan.unclear.length > 0) && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white dark:bg-slate-800 p-4">
                <p className="flex-1 min-w-[12rem] text-sm text-ink dark:text-slate-200">
                    نقش دستوری، نوع یا شکل نوشتن بعضی از کارت‌های قدیمی یکدست نیست.
                </p>
                <button type="button" onClick={() => setStandardizing(true)}
                    className="min-h-[44px] px-4 rounded-xl text-sm font-bold text-brand-700 dark:text-brand-200 bg-brand-50 dark:bg-brand-900/40 hover:bg-brand-100">
                    دیدن گزارش
                </button>
            </div>
        )}
        {standardizing && onStandardize && (
            <StandardizePanel plan={plan} onApply={onStandardize} onClose={() => setStandardizing(false)} />
        )}

        <details className="rounded-2xl bg-white dark:bg-slate-800 px-4 py-3 text-sm text-ink dark:text-slate-200">
            <summary className="cursor-pointer font-bold min-h-[28px]">دکمه‌های تکمیل چه می‌کنند؟</summary>
            <ul className="mt-2 flex flex-col gap-1.5 leading-7 list-disc pr-5">
                <li><span className="font-bold">فقط جاهای خالی پر می‌شوند.</span> هر چه کارت دارد، حتی چیزی که دستی نوشته‌ای، عوض نمی‌شود. برای عوض کردن یک بخش پر، کارت را ویرایش کن و «پرکردن دوباره از منبع دیگر» را بزن.</li>
                <li><span className="font-bold">«تکمیل خودکار همه» و دکمهٔ تکمیل هر کارت:</span> تلفظ، نقش دستوری، تعریف، مثال، صدا و ترکیب‌ها از دیکشنری‌های رایگان، به ترتیبی که در تنظیمات چیده‌ای. معنی فارسی و یادداشت از هوش مصنوعی با کلیدهای خودت، و اگر هوش مصنوعی جواب ندهد، معنی از ترجمهٔ رایگان.</li>
                <li><span className="font-bold">«بهبود با هوش مصنوعی»:</span> خودت انتخاب می‌کنی کدام بخش‌ها، فقط جاهای خالی یا بخش‌های پر هم، با کدام سرویس و برای چند کارت از همین فهرست. هیچ تغییری بی‌تیک تو ذخیره نمی‌شود.</li>
                <li><span className="font-bold">«افزودن با هوش مصنوعی»:</span> هم‌معنی‌ها، اشتباه رایج، سبک و خانوادهٔ واژه را فقط با هوش مصنوعی می‌سازد، برای کارت‌هایی که هیچ‌کدام را ندارند.</li>
            </ul>
        </details>

        {onFillExtras && (extrasProgress || missingExtras.length > 0) && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white dark:bg-slate-800 p-4">
                <p className="flex-1 min-w-[12rem] text-sm text-ink dark:text-slate-200">
                    {extrasProgress
                        ? <>در حال افزودن هم‌معنی‌ها، اشتباه رایج، سبک و خانوادهٔ واژه: {fa(extrasProgress.current)} از {fa(extrasProgress.total)}</>
                        : <>{fa(missingExtras.length)} کارت هنوز هم‌معنی، اشتباه رایج، سبک و خانوادهٔ واژه ندارد.</>}
                </p>
                {extrasProgress ? (
                    <button type="button" onClick={onStopFillExtras} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700"><StopIcon /> توقف</button>
                ) : (
                    <button type="button" onClick={() => onFillExtras(missingExtras)} disabled={!!autoFixProgress}
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-bold text-brand-700 dark:text-brand-200 bg-brand-50 dark:bg-brand-900/40 hover:bg-brand-100 disabled:opacity-50">
                        <MagicWandIcon /> افزودن با هوش مصنوعی
                    </button>
                )}
            </div>
        )}

        <div className="flex flex-wrap gap-2">
            <div className="relative flex-[1_1_100%] sm:flex-[999_1_14rem]">
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <SearchIcon />
                </div>
                <input
                    type="search"
                    dir="auto"
                    placeholder="جست‌وجوی واژه، معنی یا بسته"
                    aria-label="جست‌وجوی کارت‌ها"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className={`${control} pr-10 pl-3 text-right`}
                />
            </div>

            <select id="show-filter" aria-label="نمایش" value={show} onChange={e => setShow(e.target.value as typeof show)} className={`${control} px-3 min-w-0 flex-[1_1_40%] sm:flex-none sm:w-auto`}>
                <option value="all">همهٔ کارت‌ها</option>
                <option value="leech">واژه‌های دیرگیر ({fa(leechCount)})</option>
                <option value="no-extras">بدون هم‌معنی و خانواده ({fa(missingExtras.length)})</option>
            </select>
            <select id="deck-filter" aria-label="دسته" value={selectedDeckId} onChange={e => setSelectedDeckId(e.target.value)} className={`${control} px-3 min-w-0 flex-[1_1_40%] sm:flex-none sm:w-auto`}>
                <option value="all">همهٔ دسته‌ها</option>
                {decks.map(deck => <option key={deck.id} value={deck.id}>{displayDeckName(deck.name)}</option>)}
            </select>
            {bundleOptions.length > 0 && (
                <select id="theme-filter" aria-label="بستهٔ موضوعی" value={selectedTheme} onChange={e => setSelectedTheme(e.target.value)} className={`${control} px-3 min-w-0 flex-[1_1_40%] sm:flex-none sm:w-auto`}>
                    <option value="all">همهٔ بسته‌های موضوعی</option>
                    {bundleOptions.map(b => <option key={b.name} value={b.name}>{b.name} ({fa(b.cardCount)})</option>)}
                </select>
            )}
            {(styleOptions.length > 0 || style !== 'all') && (
                <select id="style-filter" aria-label="سبک" value={style} onChange={e => setStyle(e.target.value)} className={`${control} px-3 min-w-0 flex-[1_1_40%] sm:flex-none sm:w-auto`}>
                    <option value="all">همهٔ سبک‌ها</option>
                    {styleOptions.map(o => <option key={o.id} value={o.id}>{o.name} ({fa(o.count)})</option>)}
                    {style !== 'all' && !styleOptions.some(o => o.id === style) && <option value={style}>{STYLE_LABEL[style.split(':')[0] as (typeof STYLE_FIELDS)[number]][style.split(':')[1]]} ({fa(0)})</option>}
                </select>
            )}
            <select id="sort-order" aria-label="ترتیب" value={sortKey} onChange={e => setSortKey(e.target.value)} className={`${control} px-3 min-w-0 flex-[1_1_40%] sm:flex-none sm:w-auto`}>
                <option value="front-asc">انگلیسی (A تا Z)</option>
                <option value="front-desc">انگلیسی (Z تا A)</option>
                <option value="back-asc">فارسی (الف تا ی)</option>
                <option value="back-desc">فارسی (ی تا الف)</option>
                <option value="latest">تازه‌ترین</option>
                <option value="needs-audio">اول کارت‌های بی‌صدا</option>
            </select>
        </div>

        {selecting && (
            <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl bg-white dark:bg-slate-800 p-3 shadow-md border border-slate-200 dark:border-slate-700">
                <p className="flex-1 min-w-[8rem] text-sm font-bold text-ink dark:text-slate-100" aria-live="polite">
                    {chosen.length ? `${fa(chosen.length)} کارت انتخاب شده` : 'کارت‌هایی را که می‌خواهی حذف کنی انتخاب کن'}
                </p>
                <button type="button" onClick={() => setSelected(prev => {
                        const next = new Set(prev);
                        paginatedCards.forEach(c => allPageChosen ? next.delete(c.id) : next.add(c.id));
                        return next;
                    })} disabled={paginatedCards.length === 0}
                    className="min-h-[40px] px-3 rounded-xl text-sm font-bold text-brand-700 dark:text-brand-200 hover:bg-brand-50 dark:hover:bg-slate-700 disabled:opacity-50">
                    {allPageChosen ? 'برداشتن انتخاب این صفحه' : `انتخاب همهٔ این صفحه (${fa(paginatedCards.length)})`}
                </button>
                <button type="button" onClick={() => setToDelete(chosen)} disabled={chosen.length === 0}
                    className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40">
                    <DeleteIcon /> حذف{chosen.length ? ` ${fa(chosen.length)} کارت` : ''}
                </button>
            </div>
        )}

        {paginatedCards.length === 0 ? (
            <div className="text-center py-10 bg-white dark:bg-slate-800 rounded-3xl">
                <p className="text-ink-muted dark:text-slate-400">کارتی با این جست‌وجو پیدا نشد.</p>
            </div>
        ) : (
            <div className="flex flex-col gap-2.5">
                {paginatedCards.map((card) => {
                    const deckName = decksById.get(card.deckId);
                    const missingText = missingSummaryText(card);
                    const cardThemes = normalizeThemes(card.themes);
                    return (
                    <div key={card.id} className={`bg-white dark:bg-slate-800 rounded-2xl p-4 flex justify-between items-center gap-2 transition-colors hover:bg-stone-50/70 dark:hover:bg-slate-800/80 ${selecting && selected.has(card.id) ? 'ring-2 ring-red-400 dark:ring-red-500' : ''}`}>
                        {selecting && (
                            <label className="shrink-0 w-9 h-9 flex items-center justify-center cursor-pointer">
                                <input type="checkbox" checked={selected.has(card.id)} onChange={() => toggle(card.id)}
                                    aria-label={`انتخاب ${card.front}`} className="w-5 h-5 accent-red-600 cursor-pointer" />
                            </label>
                        )}
                        <div className="flex-1 overflow-hidden min-w-0">
                            <p dir="ltr" className="font-read text-lg font-bold text-ink dark:text-white truncate text-right">{card.front}</p>
                            <p dir="auto" className="text-ink-muted dark:text-slate-300 truncate text-right">{card.back}</p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted dark:text-slate-400 mt-1.5 min-w-0">
                                <span dir="auto" title={deckName || 'دستهٔ نامعلوم'} className="font-medium text-ink dark:text-slate-300 truncate max-w-[10rem]">
                                    {deckName || 'دستهٔ نامعلوم'}
                                </span>
                                {cardThemes.length > 0 && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-brand-700 dark:text-brand-300 truncate max-w-[12rem]">
                                            {cardThemes.join('، ')}
                                        </span>
                                    </>
                                )}
                                {isLeech(card) && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span title={`${fa(card.lapses || 0)} بار فراموش شده`} className="font-semibold text-rose-700 dark:text-rose-300">
                                            دیرگیر
                                        </span>
                                    </>
                                )}
                                {missingText && (
                                    <>
                                        <span aria-hidden="true">·</span>
                                        <span className="truncate">{missingText}</span>
                                    </>
                                )}
                            </div>
                            <CardSource places={places?.get(card.id)} origin={originText(card.origin)} />
                        </div>
                        <div className="flex flex-shrink-0 gap-0.5 sm:gap-1 ps-1 items-center">
                            {card.audioSrc && (
                                <button
                                    onClick={(e) => playAudio(card.audioSrc!, e)}
                                    disabled={!!playingAudioUrl}
                                    aria-label={`پخش تلفظ ${card.front}`}
                                    title="پخش تلفظ"
                                    className={`${actionButtonClasses} text-ink-muted hover:text-brand-600 dark:text-slate-400 dark:hover:text-brand-300 disabled:opacity-50`}
                                >
                                    {playingAudioUrl === card.audioSrc ? <LoadingIcon /> : <Icon.Speaker size={16} />}
                                </button>
                            )}
                            <button onClick={() => handleComplete(card.id)} disabled={completingCardId === card.id || !!autoFixProgress} aria-label={`تکمیل جاهای خالی ${card.front}`} title="تکمیل جاهای خالی (از دیکشنری‌ها و هوش مصنوعی)" className={`${actionButtonClasses} text-brand-600 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200 disabled:opacity-50 disabled:cursor-wait`}>
                                {completingCardId === card.id ? <LoadingIcon /> : <CompleteIcon />}
                            </button>
                            <button onClick={() => onEdit(card)} aria-label={`ویرایش ${card.front}`} title="ویرایش" className={`${actionButtonClasses} text-brand-600 hover:text-brand-800 dark:text-brand-300 dark:hover:text-brand-200`}><EditIcon /></button>
                            <button onClick={() => setToDelete([card])} aria-label={`حذف ${card.front}`} title="حذف" className={`${actionButtonClasses} text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300`}><DeleteIcon /></button>
                        </div>
                    </div>
                    );
                })}
            </div>
        )}

        {toDelete && toDelete.length > 0 && (
            <ConfirmDeleteCards cards={toDelete} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
        )}

        {totalPages > 1 && (
            <div className="flex justify-center items-center gap-3 mt-2">
                <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="min-h-[44px] px-4 rounded-xl text-sm font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50">قبلی</button>
                <span className="text-sm text-ink-muted dark:text-slate-300">صفحهٔ {fa(currentPage)} از {fa(totalPages)}</span>
                <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="min-h-[44px] px-4 rounded-xl text-sm font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50">بعدی</button>
            </div>
        )}
    </div>
  );
};

export default FlashcardList;
