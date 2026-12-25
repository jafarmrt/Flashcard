import React, { useState, useEffect, useRef } from 'react';
import { Flashcard, Deck, Settings, StudySessionOptions, UserProfile, UserAchievement, ExtractedWordCard, StudyLog, Source, Chapter, ChapterText, Occurrence, KnownWord, PracticeAnswer, SavedThemeExercise, SavedStudyLesson, PodcastEpisode, LessonDuration, PerformanceRating, SpeechAttempt, TextNote } from '../types';
import { clearAccountData, db } from '../services/localDBService';
import { clearAccountCaches } from '../services/accountCaches';
import { belongsToAnother, localOwner, OWNER_KEY } from '../services/localOwner';
import { APP_VERSION, RELEASES } from '../services/appVersion';
import { unseenReleases } from '../services/changelog';
import { dayString } from '../services/calendar';
import { capStudyBatch, clampReviewBatch, dailyQueue, DEFAULT_NEW_PER_DAY } from '../services/dailyQueue';
import { BackupData, BackupError, chapterNeedsRemoteText, makeBackup, markBackupMade, planRestore, readBackup, RestorePlan } from '../services/backup';
import { addReading } from '../services/readingTime';
import { tokensOf } from '../services/lemma';
import { buildSource, cardIndex, cardsInText, chaptersOf, cleanEditedText, findCard, markChunkDone, migrateTexts, newOccurrence, sectionEnds, SourceInput } from '../services/library';
import { cardsOfSource, pickBookReview } from '../services/readingStats';
import { normalizeTerm } from '../services/vocabMerge';
import { parseStyle } from '../services/cardStyle';
import { standardPronunciation } from '../services/ipa';
import { tidyMeaning } from '../services/persianText';
import { inferKind, parsePartOfSpeech, standardPartOfSpeech, parseCountability, standardCard } from '../services/cardFields';
import { examplesOf } from '../services/examples';
import type { PartOfSpeech } from '../types';
import { forgetRows, newKnownWord } from '../services/knownWords';
import { compactAttempts } from '../services/speechPractice';
import { aiRequestOptions } from '../services/aiSettings';
import { AUTH_REQUIRED_EVENT, callProxy, ProxyError } from '../services/apiService';
import { syncFingerprint } from '../services/syncState';
import { describeError } from '../services/errorText';
import { autoSyncWait, isSitting } from '../services/syncPace';
import { hasUnsentChanges, LocalData, SyncState, SYNC_TABLES } from '../services/syncClient';
import {
  isNetworkError, pendingChapterTexts, prefetchChapterTexts as runPrefetchChapters, runAccountSync,
} from '../services/syncRunner';
import { deviceSyncDeps, readLocalRows, SYNC_DB_TABLES } from '../services/localSync';
import { MAX_EPISODES, olderThanKept, removedEpisode } from '../services/podcastStore';
import { noteHeard } from '../services/heardToday';
import { removedLesson, removedNote, removedThemeExercise } from '../services/removedRows';
import { reschedule } from '../services/cardSchedule';
import { AIDED, HEARD, meetingKey, noteMeetings, UNAIDED } from '../services/meetings';
import { answerCard, bringBack, isDue, isNewCard } from '../services/srsService';
import { applyIncomingSettings, stampChanges, toSyncedSettings } from '../services/settingsSync';
import { applyServerKeys, localKeyEntries, markKeyChanges, withoutKeys } from '../services/keySync';
import { convertToCSV, downloadCSV, parseCollocations, parseCSV, parseExampleMeanings, parseKind, splitList } from '../services/csvService';
import { freeEnrich, FreeEnrichment } from '../services/freeExtractionService';
import { 
  generatePersianDetails, parseLevel,
} from '../services/geminiService';
import { applyDictionarySettings } from '../services/dictSettings';
import { DictionaryResult, lookupDictionary } from '../services/dictionaryService';
import { AutoFixStats } from '../components/AutoFixReportModal';
import { fa } from '../components/common/ui';
import { cardsToDelete, markDeleted } from '../services/cardDelete';
import { EXTRA_FIELDS, EXTRAS_BATCH, extrasForCards, hasExtras, lacksExtras, parseSynonymsText, parseFamilyText, withExtras } from '../services/cardExtras';
import { isPermanentAiError } from '../services/aiClient';
import { applyProposal, fillEmptyFields, withEditedContent } from '../services/cardRefresh';
import type { ImprovementPick } from '../components/ImproveCardsPanel';
import { withSavedAudioPosition } from '../services/drivingMode';
import {
  normalizeThemeName,
  normalizeThemes,
  removeThemeFromCards,
  renameThemeInCards,
  renameThemeInExercises,
  sameTheme,
  setThemeMembership,
  withCardThemes,
} from '../services/wordThemes';

// Types used within the hook and exported for the App component
export type View = 'TODAY' | 'ME' | 'LESSON' | 'TEXTS' | 'READER' | 'DRIVING' | 'PODCAST' | 'LIST' | 'FORM' | 'STUDY' | 'STATS' | 'PRACTICE' | 'SETTINGS' | 'DECKS' | 'CHANGELOG' | 'BULK_ADD' | 'PROFILE' | 'AI_EXTRACT' | 'USAGE' | 'DIAGNOSTICS';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
export type HealthStatus = 'ok' | 'error' | 'checking';
type FlashcardFormData = Omit<Flashcard, 'id' | 'repetition' | 'easinessFactor' | 'interval' | 'dueDate' | 'deckId' | 'isDeleted' | 'createdAt' | 'updatedAt'>;
type User = { username: string };

// cloze: the word left out of the book's sentence; reverse: the Persian
// meaning shown, the English word recalled; auto: each card by its stage
// (flip while new, then cloze or reverse).
export type StudyMode = 'auto' | 'flip' | 'type' | 'cloze' | 'reverse';
export interface SessionSummary { reviews: number }

// The account last signed in on this browser, so the app opens offline.
const LAST_USER_KEY = 'lc_last_user';

const readSavedSettings = (): Partial<Settings> => {
  try {
    return JSON.parse(localStorage.getItem('appSettings') || '{}');
  } catch {
    return {};
  }
};

const defaultSettings: Settings = {
    theme: 'system',
    bulkAddConcurrency: 3,
    bulkAddAiTimeout: 15,
    bulkAddDictTimeout: 5,
};

// A new card from an extracted or looked-up term.
const cardFromExtracted = (cardData: ExtractedWordCard, deckId: string, now: Date): Flashcard => {
  const at = now.toISOString();
  return standardCard<Flashcard>({
    id: crypto.randomUUID(),
    deckId,
    front: cardData.front,
    back: cardData.back,
    pronunciation: cardData.pronunciation || '',
    partOfSpeech: cardData.partOfSpeech || '',
    definition: cardData.definition || [],
    exampleSentenceTarget: cardData.exampleSentenceTarget || [],
    ...(cardData.exampleMeanings?.some(Boolean) ? { exampleMeanings: cardData.exampleMeanings } : {}),
    notes: cardData.notes || '',
    ...(cardData.themes?.length ? { themes: normalizeThemes(cardData.themes) } : {}),
    kind: cardData.kind || inferKind(cardData.front, cardData.partOfSpeech),
    sourceSentence: cardData.sourceSentence,
    collocations: cardData.collocations || [],
    grammarPattern: cardData.grammarPattern,
    practicePrompt: cardData.practicePrompt,
    audioSrc: cardData.audioSrc,
    ...(cardData.grammarId ? { grammarId: cardData.grammarId } : {}),
    ...(cardData.level ? { level: cardData.level } : {}),
    ...(cardData.notInDictionary ? { notInDictionary: true } : {}),
    ...(cardData.origin ? { origin: cardData.origin } : {}),
    ...(cardData.usage?.length ? { usage: cardData.usage } : {}),
    ...(cardData.countability ? { countability: cardData.countability } : {}),
    ...(cardData.synonyms?.length ? { synonyms: cardData.synonyms } : {}),
    ...(cardData.wordFamily?.length ? { wordFamily: cardData.wordFamily } : {}),
    ...(cardData.commonMistake ? { commonMistake: cardData.commonMistake } : {}),
    ...(cardData.formality ? { formality: cardData.formality } : {}),
    ...(cardData.variety ? { variety: cardData.variety } : {}),
    ...(cardData.frequency ? { frequency: cardData.frequency } : {}),
    ...(cardData.register ? { register: cardData.register } : {}),
    ...(cardData.wordRoot ? { wordRoot: cardData.wordRoot } : {}),
    ...(cardData.reference ? { reference: cardData.reference } : {}),
    ...(cardData.extrasAt ? { extrasAt: cardData.extrasAt } : {}),
    repetition: 0,
    easinessFactor: 2.5,
    interval: 0,
    createdAt: at,
    updatedAt: at,
    dueDate: at,
  });
};

// Cards "complete all" tried on this device, with when: not tried again for
// a month, so a card the dictionaries cannot fill costs nothing each run.
const AUTO_FIX_KEY = 'lc_autofix_tried';
const AUTO_FIX_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;
const readAutoFixTried = (): Map<string, number> => {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTO_FIX_KEY) || '{}') as Record<string, number>;
    return new Map(Object.entries(saved).filter(([, at]) => Date.now() - at < AUTO_FIX_AGAIN_MS));
  } catch {
    return new Map();
  }
};
const writeAutoFixTried = (tried: Map<string, number>) => {
  try { localStorage.setItem(AUTO_FIX_KEY, JSON.stringify(Object.fromEntries(tried))); } catch { /* private mode */ }
};

export const useAppLogic = () => {
  // App State
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [view, setView] = useState<View>('TODAY');
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  // A card edited on top of the current screen (see openCardEditor)
  const [overlayEdit, setOverlayEdit] = useState<{ card: Flashcard; onDone?: (saved: Flashcard | null) => void } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  // Where each screen was opened from, for its back button. One shared
  // "previous screen" was overwritten when screens nested (driving, then a
  // card's form, then back: leaving driving went to Today).
  const cameFrom = useRef<Partial<Record<View, View>>>({});
  const openFrom = (target: View, from: View = view) => { if (from !== target) cameFrom.current[target] = from; };
  const backTo = (from: View, fallback: View): View => {
    const to = cameFrom.current[from];
    return to && to !== from ? to : fallback;
  };
  
  // Auth State
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [appLoading, setAppLoading] = useState(true);

  // Sync State
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<number | null>(null);
  const [lastSyncErrorText, setLastSyncErrorText] = useState<string>('');
  const [pendingQuizCardIds, setPendingQuizCardIds] = useState<string[] | null>(null);

  // Study State
  const [studyDeckId, setStudyDeckId] = useState<string | null>(null);
  const [studyCards, setStudyCards] = useState<Flashcard[]>([]);
  const [isStudySetupModalOpen, setIsStudySetupModalOpen] = useState(false);
  const [studyMode, setStudyMode] = useState<StudyMode>('auto');
  // The book a review was started from: its sentences come first in gaps.
  const [studySourceId, setStudySourceId] = useState<string | null>(null);
  const [studyLogs, setStudyLogs] = useState<StudyLog[]>([]);

  // Library State
  const [sources, setSources] = useState<Source[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [knownWords, setKnownWords] = useState<KnownWord[]>([]);
  const [speechAttempts, setSpeechAttempts] = useState<SpeechAttempt[]>([]);
  const [practice, setPractice] = useState<PracticeAnswer[]>([]);
  const [themeExercises, setThemeExercises] = useState<SavedThemeExercise[]>([]);
  const [studyLessons, setStudyLessons] = useState<SavedStudyLesson[]>([]);
  const [podcastEpisodes, setPodcastEpisodes] = useState<PodcastEpisode[]>([]);
  const [pendingLessonDuration, setPendingLessonDuration] = useState<LessonDuration | null>(null);
  const [notes, setNotes] = useState<TextNote[]>([]);
  // A section just finished: its cards, offered for a short review.
  const [sectionReview, setSectionReview] = useState<{ sourceId: string; chapterId: string; chunk: number; cardIds: string[] } | null>(null);
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [activeChunk, setActiveChunk] = useState(0);
  
  // Auto-Fix State
  const [autoFixProgress, setAutoFixProgress] = useState<{ current: number, total: number } | null>(null);
  const [autoFixReport, setAutoFixReport] = useState<AutoFixStats | null>(null);
  const cancelAutoFixRef = useRef(false);
  const cancelExtrasRef = useRef(false);
  const [extrasProgress, setExtrasProgress] = useState<{ current: number, total: number } | null>(null);

  // Health & Settings
  const [dbStatus, setDbStatus] = useState<HealthStatus>('checking');
  const [apiStatus, setApiStatus] = useState<HealthStatus>('checking');
  const [freeDictApiStatus, setFreeDictApiStatus] = useState<HealthStatus>('checking');
  const [mwDictApiStatus, setMwDictApiStatus] = useState<HealthStatus>('checking');
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  // Every dictionary lookup, wherever it starts, uses the current choice.
  // Set during render (cheap, and in place before any effect or tap uses it).
  applyDictionarySettings(settings);
  
  // Gamification State
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [earnedAchievements, setEarnedAchievements] = useState<UserAchievement[]>([]);
  
  const isInitialMount = useRef(true);
  // Fingerprint of the data as of the last finished sync: the automatic sync
  // runs only when the data differs from it (reloading the merged data used to
  // start a new sync every 2 seconds, forever).
  const lastSyncedFingerprint = useRef<string | null>(null);
  const syncInFlight = useRef(false);
  const syncAgain = useRef(false);
  const lastSyncAt = useRef(0);
  // When the last sync started, done or not: automatic syncs keep a gap
  // after it (services/syncPace).
  const lastSyncTry = useRef(0);
  const signedInUser = useRef<string | null>(null);
  // Bumped for every study session, so a new session starts with fresh counters.
  const [studySessionId, setStudySessionId] = useState(0);
  // Where a study session goes back to when it ends.
  const sessionReturn = useRef<View>('TODAY');

  const lastSyncError = useRef('');

  const signIn = (username: string) => {
    // Keys left here by another account (its session ran out) are not this one's.
    const lastUser = localStorage.getItem(LAST_USER_KEY);
    if (lastUser && lastUser.toLowerCase() !== username.toLowerCase()) {
        const cleared = withoutKeys(readSavedSettings());
        localStorage.setItem('appSettings', JSON.stringify(cleared));
        setSettings(prev => ({ ...withoutKeys(prev), ...cleared } as Settings));
    }
    signedInUser.current = username;
    setCurrentUser({ username });
    localStorage.setItem(LAST_USER_KEY, username);
  };

  // This browser's database holds one account's data. When another account
  // signs in, the previous one's data is cleared first (it is on the server
  // already); otherwise the first sync would upload it into this account.
  // Data made before any sign-in belongs to nobody and is kept.
  const claimLocalData = async (username: string) => {
    const owner = localOwner((await db.meta.get(OWNER_KEY))?.value, (await db.meta.get('sync'))?.value);
    if (belongsToAnother(owner, username)) {
      await clearAccountData();
      await clearAccountCaches();
      lastSyncedFingerprint.current = null;
    }
    await db.meta.put({ key: OWNER_KEY, value: username });
  };

  // Toasts take turns, so one never hides another (a level-up arrives with
  // "chapter finished", a finished goal right after). One that others are
  // waiting for stays only long enough to be read, so an answer to a tap is
  // not held back.
  const TOAST_MS = 3000;
  const TOAST_MIN_MS = 1500;
  const toastQueue = useRef<string[]>([]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastShownAt = useRef(0);
  const nextToast = () => {
    const message = toastQueue.current.shift();
    setToastMessage(message ?? null);
    toastShownAt.current = Date.now();
    toastTimer.current = message === undefined ? null : setTimeout(nextToast, toastQueue.current.length ? TOAST_MIN_MS : TOAST_MS);
  };
  const showToast = (message: string) => {
    const queue = toastQueue.current;
    if (queue[queue.length - 1] === message) return;
    if (queue.length >= 3) queue.shift();
    queue.push(message);
    if (!toastTimer.current) {
      nextToast();
      return;
    }
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(nextToast, Math.max(0, TOAST_MIN_MS - (Date.now() - toastShownAt.current)));
  };

  // Texts from before the library become one-chapter sources, once. Rows the
  // account already sent (the server moves the same texts the same way) are
  // left as they are; the old texts stay in their table as a backup.
  const migrateOldTexts = async () => {
    if (await db.meta.get('textsMigrated')) return;
    await (db as any).transaction('rw', [db.texts, db.decks, db.flashcards, db.sources, db.chapters, db.chapterTexts, db.occurrences, db.meta], async () => {
      if (await db.meta.get('textsMigrated')) return;
      const texts = await db.texts.toArray();
      if (texts.length > 0) {
        const moved = migrateTexts(texts, await db.decks.toArray(), await db.flashcards.toArray());
        const addMissing = async <T extends { id: string }>(table: any, rows: T[]) => {
          const have = new Set(((await table.bulkGet(rows.map(r => r.id))) as (T | undefined)[]).filter(Boolean).map(r => r!.id));
          const fresh = rows.filter(r => !have.has(r.id));
          if (fresh.length) await table.bulkPut(fresh);
        };
        await addMissing(db.sources, moved.sources);
        await addMissing(db.chapters, moved.chapters);
        await addMissing(db.chapterTexts, moved.chapterTexts.map(t => ({ ...t, uploaded: false })));
        await addMissing(db.occurrences, moved.occurrences);
      }
      await db.meta.put({ key: 'textsMigrated', value: new Date().toISOString() });
    });
  };

  const fetchData = async () => {
    try {
      await migrateOldTexts();
    } catch (error) {
      console.error('Moving old texts into the library failed:', error);
    }
    const allCards = await db.flashcards.toArray();
    const allDecks = await db.decks.toArray();
    const allAchievements = await db.userAchievements.toArray();
    const allSources = await db.sources.toArray();
    const allChapters = await db.chapters.toArray();
    const allOccurrences = await db.occurrences.toArray();
    const allKnown = await db.knownWords.toArray();
    const allSpeech = await db.speechAttempts.toArray();
    const allNotes = await db.notes.toArray();
    const allPractice = await db.practice.toArray();
    const allThemeExercises = await db.themeExercises.toArray();
    const allStudyLessons = await db.studyLessons.toArray();
    const allPodcastEpisodes = await db.podcastEpisodes.toArray();
    setSources(allSources);
    setChapters(allChapters);
    setOccurrences(allOccurrences);
    setKnownWords(allKnown);
    setSpeechAttempts(allSpeech);
    setNotes(allNotes);
    setPractice(allPractice);
    setThemeExercises(allThemeExercises);
    setStudyLessons(allStudyLessons);
    setPodcastEpisodes(allPodcastEpisodes);
    setFlashcards(allCards);
    setDecks(allDecks);
    setEarnedAchievements(allAchievements);

    let profile = await db.userProfile.get(1);
    if (!profile) {
      profile = { id: 1, firstName: '', lastName: '', bio: '', profileLastUpdated: new Date().toISOString() };
      await db.userProfile.add(profile);
    }
    
    const allLogs = await db.studyHistory.toArray();
    setStudyLogs(allLogs);

    setUserProfile(profile);
    
    return {
      cards: allCards, decks: allDecks, sources: allSources, chapters: allChapters, occurrences: allOccurrences,
      knownWords: allKnown, speechAttempts: allSpeech, notes: allNotes, practice: allPractice, themeExercises: allThemeExercises, studyLessons: allStudyLessons, podcastEpisodes: allPodcastEpisodes, logs: allLogs, profile, achievements: allAchievements,
    };
  };
  
  // Take settings changed on another device; the keys come apart (syncKeys).
  const adoptCloudSettings = (incoming?: Partial<Settings>) => {
    const merged = applyIncomingSettings(readSavedSettings(), incoming);
    if (!merged) return;
    localStorage.setItem('appSettings', JSON.stringify(merged));
    setSettings({ ...defaultSettings, ...merged } as Settings);
  };

  // Send this device's AI and dictionary keys and take the account's, so a
  // key typed on one device works on all of them.
  const syncKeys = async () => {
    const sent = localKeyEntries(readSavedSettings());
    const response = await callProxy('keys-sync', { keys: sent });
    const change = applyServerKeys(readSavedSettings(), sent, response?.keys);
    if (!change) return;
    const merged = { ...readSavedSettings(), ...change };
    localStorage.setItem('appSettings', JSON.stringify(merged));
    setSettings(prev => ({ ...prev, ...change }));
  };

  const handleSync = async () => {
    if (!signedInUser.current) return;
    await mergeWithCloud();
  };

  // Remember what the data looked like after a sync, so the automatic sync
  // knows nothing changed since.
  const rememberSynced = (fresh: Awaited<ReturnType<typeof fetchData>>) => {
    lastSyncedFingerprint.current = syncFingerprint({
      cards: fresh.cards, decks: fresh.decks, sources: fresh.sources, chapters: fresh.chapters, occurrences: fresh.occurrences,
      knownWords: fresh.knownWords, speechAttempts: fresh.speechAttempts, notes: fresh.notes, practice: fresh.practice, themeExercises: fresh.themeExercises, studyLessons: fresh.studyLessons, podcastEpisodes: fresh.podcastEpisodes, profile: fresh.profile, achievements: fresh.achievements, settingsUpdatedAt: readSavedSettings().updatedAt,
    });
  };

  // This device's synced rows, with the settings that sync (no keys).
  const readLocal = (): Promise<LocalData> => readLocalRows(toSyncedSettings(readSavedSettings()));


  // After a sync, missing or remotely-edited chapter texts are prefetched in
  // the background so books added or edited on another device open offline.
  const prefetching = useRef(false);
  const noTextOnServer = useRef(new Set<string>());
  const prefetchChapterTexts = async () => {
    if (prefetching.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    prefetching.current = true;
    try {
      await runPrefetchChapters({
        readChapters: () => db.chapters.toArray(),
        readChapterTexts: () => db.chapterTexts.toArray(),
        loadChapterText,
      }, noTextOnServer.current);
    } finally {
      prefetching.current = false;
    }
  };

  // Multi-round account sync (services/syncRunner.ts).
  const mergeWithCloud = async (options: { pullOnly?: boolean } = {}) => {
    const user = signedInUser.current;
    if (!user) return;
    if (syncInFlight.current) { syncAgain.current = true; return; }
    syncInFlight.current = true;
    lastSyncTry.current = Date.now();
    setSyncStatus('syncing');
    try {
      await runAccountSync(deviceSyncDeps({
        readSettings: () => toSyncedSettings(readSavedSettings()),
        loadChapterText,
        syncKeys,
        adoptSettings: incoming => {
          adoptCloudSettings(incoming);
          return readSavedSettings().updatedAt;
        },
      }), user, options);

      rememberSynced(await fetchData());
      const nowMs = Date.now();
      lastSyncAt.current = nowMs;
      setLastSyncTimestamp(nowMs);
      lastSyncError.current = '';
      setLastSyncErrorText('');
      setSyncStatus('synced');
      void prefetchChapterTexts();
    } catch (error) {
      console.error('Sync failed:', error);
      const offline = isNetworkError(error);
      setSyncStatus(offline ? 'offline' : 'error');
      // Say why, once per distinct reason, so a failure is never silent.
      const reason = describeError(error);
      setLastSyncErrorText(reason);
      if (!offline && reason !== lastSyncError.current) showToast(`همگام‌سازی ناموفق: ${reason}`);
      lastSyncError.current = offline ? '' : reason;
    } finally {
      syncInFlight.current = false;
      if (syncAgain.current) {
        syncAgain.current = false;
        setTimeout(() => handleSync(), 0);
      }
    }
  };

  const recheckHealth = async () => {
    setApiStatus('checking');
    setFreeDictApiStatus('checking');
    setMwDictApiStatus('checking');
    setDbStatus('checking');
    await Promise.all([
      callProxy('ping', {}).then(() => setApiStatus('ok')).catch(() => setApiStatus('error')),
      callProxy('ping-free-dict', {}).then(() => setFreeDictApiStatus('ok')).catch(() => setFreeDictApiStatus('error')),
      callProxy('ping-mw', {}).then(() => setMwDictApiStatus('ok')).catch(() => setMwDictApiStatus('error')),
      (db as any).open().then(() => setDbStatus('ok')).catch(() => setDbStatus('error')),
    ]);
  };

  // The newest versions of the functions the long-lived effects below call.
  const latest = useRef({ handleSync, fetchData, showToast });
  latest.current = { handleSync, fetchData, showToast };

  useEffect(() => {
    const fetchData = () => latest.current.fetchData();
    const showToast = (message: string) => latest.current.showToast(message);
    const handleSync = () => latest.current.handleSync();
    // The server knows who is signed in from its HttpOnly session cookie.
    const checkSession = async () => {
        const startSignedIn = async (username: string) => {
            signIn(username);
            await (db as any).open();
            await claimLocalData(username);
            setIsLoggedIn(true);
            await fetchData();
        };
        try {
            const { username } = await callProxy('auth-session', {});
            if (username) {
                await startSignedIn(username);
                // Pull what other devices changed at once: the automatic
                // sync waits two seconds after the data loads, and a review
                // started in those seconds asked cards from the old schedule.
                handleSync();
            } else localStorage.removeItem(LAST_USER_KEY);
        } catch (e) {
            console.error('Could not check the session:', e);
            // No connection (common on a filtered or cut network), or a server
            // that cannot answer (its storage suspended, a timeout): open this
            // browser's own cards; the next sync signs in or asks to. Only a
            // "sign in again" answer leaves the app signed out.
            const lastUser = localStorage.getItem(LAST_USER_KEY);
            const serverDown = e instanceof ProxyError && (e.status >= 500 || e.status === 408);
            if (lastUser && (e instanceof TypeError || serverDown)) {
                await startSignedIn(lastUser);
                setSyncStatus('offline');
                if (serverDown) showToast('سرور برنامه الان پاسخ نمی‌دهد؛ با داده‌های همین دستگاه کار می‌کنی و هر وقت برگشت، همگام می‌شود.');
            }
        }
        setAppLoading(false);
    };

    checkSession();

    // After an update, say once which version arrived; its changes are on the
    // changes page (Settings › نسخهٔ برنامه).
    try {
        const SEEN_VERSION_KEY = 'lc_seen_version';
        const fresh = unseenReleases(RELEASES, localStorage.getItem(SEEN_VERSION_KEY));
        if (fresh.length > 0) {
            setTimeout(() => showToast(`نسخهٔ ${APP_VERSION} نصب شد${fresh[0].title ? `: ${fresh[0].title}` : ''}. تغییرات در تنظیمات › نسخهٔ برنامه.`), 1500);
        }
        localStorage.setItem(SEEN_VERSION_KEY, APP_VERSION);
    } catch {
        // No storage (private mode): no notice.
    }

    const onAuthRequired = () => {
        signedInUser.current = null;
        setIsLoggedIn(false);
        setCurrentUser(null);
        showToast('نشست حسابت تمام شده؛ دوباره وارد شو.');
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);

    // Pick up changes made on another device when coming back to the app or
    // back online, at most once a minute.
    const syncWhenBack = () => {
        if (document.visibilityState !== 'visible' || !signedInUser.current) return;
        if (Date.now() - lastSyncAt.current < 60_000) return;
        handleSync();
    };
    document.addEventListener('visibilitychange', syncWhenBack);
    window.addEventListener('online', syncWhenBack);
    // And send what changed here when the app goes to the background. A
    // review writes its ratings to this device at once but the app's state,
    // which starts the automatic sync, only when the session ends: a phone
    // closed in the middle of a review kept them until it was opened again,
    // and another device meanwhile reviewed the same cards from the old
    // schedule. The sync reads the database, so it sends them.
    let lastLeave = 0;
    const syncWhenLeaving = () => {
        if (document.visibilityState !== 'hidden' || !signedInUser.current) return;
        if (Date.now() - lastLeave < 15_000) return;
        lastLeave = Date.now();
        handleSync();
    };
    document.addEventListener('visibilitychange', syncWhenLeaving);
    
    const savedSettings = localStorage.getItem('appSettings');
    if (savedSettings) {
        setSettings(prev => ({...prev, ...JSON.parse(savedSettings)}));
    }
    
    const checkApis = async () => {
        try { await callProxy('ping', {}); setApiStatus('ok'); } catch (e) { setApiStatus('error'); }
        try { await callProxy('ping-free-dict', {}); setFreeDictApiStatus('ok'); } catch (e) { setFreeDictApiStatus('error'); }
        try { await callProxy('ping-mw', {}); setMwDictApiStatus('ok'); } catch (e) { setMwDictApiStatus('error'); }
    }
    checkApis();
    (db as any).open().then(() => setDbStatus('ok')).catch((e: Error) => {
        console.error('Local database could not open:', e);
        setDbStatus('error');
        showToast(`پایگاه دادهٔ مرورگر باز نشد: ${describeError(e)}`);
    });
    return () => {
        window.removeEventListener(AUTH_REQUIRED_EVENT, onAuthRequired);
        document.removeEventListener('visibilitychange', syncWhenBack);
        document.removeEventListener('visibilitychange', syncWhenLeaving);
        window.removeEventListener('online', syncWhenBack);
    };
  }, []);

  useEffect(() => {
    const root = window.document.documentElement;
    const applyTheme = () => {
      const isDark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', isDark);
    };
    applyTheme();
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [settings.theme]);


  const sitting = isSitting(view);
  useEffect(() => {
    if (isInitialMount.current || !isLoggedIn) {
        setSyncStatus('idle');
        isInitialMount.current = false;
        return;
    };
    
    // Fix: Do NOT trigger auto-sync if Auto-Fix is currently running.
    // This prevents the sync logic from interfering with the rapid local DB updates.
    if (autoFixProgress) {
        return;
    }

    const fingerprint = syncFingerprint({
        cards: flashcards, decks, sources, chapters, occurrences, knownWords, speechAttempts, notes, practice, themeExercises, studyLessons, podcastEpisodes, profile: userProfile, achievements: earnedAchievements, settingsUpdatedAt: settings.updatedAt,
    });
    if (fingerprint === lastSyncedFingerprint.current) return;

    // Not after every change (services/syncPace): leaving a sitting runs this
    // again with the short gap, and leaving the app syncs at once.
    const handler = setTimeout(() => latest.current.handleSync(), autoSyncWait(Date.now(), lastSyncTry.current, sitting));
    return () => clearTimeout(handler);
  }, [flashcards, decks, userProfile, earnedAchievements, sources, chapters, occurrences, knownWords, speechAttempts, notes, practice, themeExercises, studyLessons, podcastEpisodes, isLoggedIn, autoFixProgress, settings.updatedAt, sitting]);


  const updateSettings = (changes: Partial<Settings>) => {
      const now = new Date().toISOString();
      setSettings(prev => {
          const updated: Settings = { ...prev, ...stampChanges(prev, changes, now) };
          // A key typed or removed here goes to the server, and from there
          // to the other devices, with the next sync.
          const keysChanged = markKeyChanges(prev, updated);
          if (keysChanged) updated.keysChanged = keysChanged;
          localStorage.setItem('appSettings', JSON.stringify(updated));
          return updated;
      })
  }

  const handleAddCard = () => {
    openFrom('FORM');
    setEditingCard(null);
    setView('FORM');
  };

  const handleEditCard = (card: Flashcard) => {
    openFrom('FORM');
    setEditingCard(card);
    setView('FORM');
  };

  // Called only after the user confirmed (components/common/ConfirmDeleteCards).
  // Rethrows a failure, so the form stays open and the selection is kept.
  const handleDeleteCards = async (ids: string[]) => {
    try {
      const doomed = cardsToDelete(await db.flashcards.bulkGet(ids).then(rows => rows.filter((c): c is Flashcard => !!c)), ids);
      if (doomed.length === 0) return;
      await db.flashcards.bulkPut(markDeleted(doomed, new Date().toISOString()));
      await fetchData();
      showToast(doomed.length === 1 ? 'کارت حذف شد.' : `${fa(doomed.length)} کارت حذف شد.`);
    } catch (error) {
      console.error('Failed to delete cards:', error);
      showToast('حذف کارت ناموفق بود.');
      throw error;
    }
  };
  const handleDeleteCard = (id: string) => handleDeleteCards([id]);

  // The deck named in the card form, made when it does not exist yet.
  const deckForName = async (deckName: string): Promise<Deck> => {
    const trimmedDeckName = deckName.trim();
    const allDecks = await db.decks.toArray();
    const found = allDecks.find(d => d.name.toLowerCase() === trimmedDeckName.toLowerCase() && !d.isDeleted);
    if (found) return found;
    const newDeck: Deck = { id: crypto.randomUUID(), name: trimmedDeckName, updatedAt: new Date().toISOString() };
    await db.decks.add(newDeck);
    return newDeck;
  };

  // A card's new content over what the database holds now, so a review
  // answered while the form was open keeps its schedule.
  const saveCardEdits = async (card: Flashcard, cardData: FlashcardFormData, deckName: string): Promise<Flashcard | null> => {
    if (!deckName.trim()) {
      showToast('نام دسته خالی است.');
      return null;
    }
    const deck = await deckForName(deckName);
    const stored = (await db.flashcards.get(card.id)) || card;
    const now = new Date().toISOString();
    const updatedCard: Flashcard = standardCard<Flashcard>({
      ...stored,
      ...cardData,
      deckId: deck.id,
      // A card the user corrected by hand is no longer flagged for review.
      ...((cardData.back || '').trim() ? { checkedAt: now } : {}),
      updatedAt: now,
    });
    await db.flashcards.put(updatedCard);
    showToast('کارت ذخیره شد.');
    return updatedCard;
  };

  const handleSaveCard = async (cardData: FlashcardFormData, deckName: string) => {
    if (!deckName.trim()) {
      showToast('نام دسته خالی است.');
      return;
    }
    if (editingCard) {
      if (!(await saveCardEdits(editingCard, cardData, deckName))) return;
    } else {
      const deck = await deckForName(deckName);
      const now = new Date().toISOString();
      const newCard: Flashcard = standardCard<Flashcard>({
        ...cardData,
        kind: cardData.kind || inferKind(cardData.front, cardData.partOfSpeech),
        origin: cardData.origin || { by: 'manual', at: now },
        id: crypto.randomUUID(),
        deckId: deck.id,
        repetition: 0,
        easinessFactor: 2.5,
        interval: 0,
        createdAt: now,
        updatedAt: now,
        dueDate: now,
      });
      await db.flashcards.add(newCard);
      showToast('کارت اضافه شد.');
    }
    await fetchData();
    setEditingCard(null);
    setView(backTo('FORM', 'LIST'));
  };

  // Editing a card on top of the current screen (a review, a book's check
  // list), so leaving the form returns to exactly where the user was.
  // The form shows what the database holds now (a session's copy may be
  // older than extras filled in the background), with the copy's schedule.
  const openCardEditor = async (card: Flashcard, onDone?: (saved: Flashcard | null) => void) => {
    const stored = await db.flashcards.get(card.id).catch(() => undefined);
    setOverlayEdit({ card: stored ? withEditedContent(card, stored) : card, onDone });
  };
  const closeCardEditor = () => {
    overlayEdit?.onDone?.(null);
    setOverlayEdit(null);
  };
  const saveOverlayEdit = async (cardData: FlashcardFormData, deckName: string) => {
    if (!overlayEdit) return;
    const saved = await saveCardEdits(overlayEdit.card, cardData, deckName);
    if (!saved) return;
    overlayEdit.onDone?.(saved);
    setOverlayEdit(null);
    await fetchData();
  };

  const handleSaveProfile = async (profileData: Partial<UserProfile>) => {
    if (!userProfile) return;
    const updatedProfile = { 
      ...userProfile, 
      ...profileData,
      profileLastUpdated: new Date().toISOString()
    };
    await db.userProfile.put(updatedProfile);
    setUserProfile(updatedProfile);
    showToast('نمایه ذخیره شد.');
  };
  
  const handleBulkSaveCards = async (cardsToSave: FlashcardFormData[], deckName: string) => {
    const trimmedDeckName = deckName.trim();
    if (!trimmedDeckName) {
        showToast('نام دسته خالی است.');
        return;
    }

    const allDecks = await db.decks.toArray();
    let deck = allDecks.find(d => d.name.toLowerCase() === trimmedDeckName.toLowerCase() && !d.isDeleted);

    if (!deck) {
        const newDeck: Deck = { id: crypto.randomUUID(), name: trimmedDeckName, updatedAt: new Date().toISOString() };
        await db.decks.add(newDeck);
        deck = newDeck;
    }

    const now = new Date().toISOString();
    const newCards: Flashcard[] = cardsToSave.map(cardData => standardCard<Flashcard>({
        ...cardData,
        kind: cardData.kind || inferKind(cardData.front, cardData.partOfSpeech),
        id: crypto.randomUUID(),
        deckId: deck!.id,
        repetition: 0,
        easinessFactor: 2.5,
        interval: 0,
        createdAt: now,
        updatedAt: now,
        dueDate: now,
    }));

    if (newCards.length > 0) {
        await db.flashcards.bulkAdd(newCards);
    }
    
    await fetchData();
    showToast(`${fa(newCards.length)} کارت به «${trimmedDeckName}» اضافه شد.`);
    setView('DECKS');
  };

  const handleSaveExtractedCards = async (cardsToSave: ExtractedWordCard[], deckName: string, options: { stay?: boolean } = {}) => {
    const trimmedDeckName = deckName.trim();
    if (!trimmedDeckName) {
      showToast('نام دسته خالی است.');
      return;
    }

    const allDecks = await db.decks.toArray();
    let deck = allDecks.find(d => d.name.toLowerCase() === trimmedDeckName.toLowerCase() && !d.isDeleted);

    if (!deck) {
      const newDeck: Deck = { id: crypto.randomUUID(), name: trimmedDeckName, updatedAt: new Date().toISOString() };
      await db.decks.add(newDeck);
      deck = newDeck;
    }

    const now = new Date();
    const newCards: Flashcard[] = cardsToSave.map(cardData => cardFromExtracted(cardData, deck!.id, now));
    const discoveredThemes = cardsToSave.flatMap(c => c.themes || []);
    if (discoveredThemes.length > 0) {
      updateSettings({ savedThemes: normalizeThemes([...(settings.savedThemes || []), ...discoveredThemes]) });
    }

    if (newCards.length > 0) {
      await db.flashcards.bulkAdd(newCards);
    }

    await fetchData();
    if (options.stay) {
      showToast(`${newCards.length} کارت به «${trimmedDeckName}» اضافه شد.`);
      return;
    }
    showToast(`${fa(newCards.length)} کارت به «${trimmedDeckName}» اضافه شد.`);
    setView('DECKS');
  };

  // Each answer and undo in StudyView already saves atomically to IndexedDB;
  // session exit simply refreshes React state without re-stamping updatedAt.
  const handleSessionEnd = async (_updatedCardsFromSession: Flashcard[], _summary: SessionSummary = { reviews: 0 }, next: 'home' | 'more' = 'home') => {
    const fresh = await fetchData();
    if (next === 'more') {
      startQuickReview(studyMode, 10, fresh.cards, fresh.logs, true);
      return;
    }
    setView(sessionReturn.current);
  };

  const handleStartHardQuiz = async (cardIds: string[]) => {
    if (cardIds.length === 0) return;
    await fetchData();
    setPendingQuizCardIds(cardIds);
    setView('PRACTICE');
  };

  const handleExportCSV = () => {
    try {
      const cardsToExport = flashcards.filter(c => !c.isDeleted);
      if (cardsToExport.length === 0) {
        showToast('کارتی برای خروجی نیست.');
        return;
      }
      const date = new Date().toISOString().split('T')[0];
      downloadCSV(`lingua-cards-export-${date}.csv`, convertToCSV(cardsToExport, decks));
      showToast('همهٔ کارت‌ها در فایل CSV ذخیره شد.');
    } catch (error) {
        console.error('Export failed:', error);
        showToast('ساختن فایل خروجی ناموفق بود.');
    }
  };

  // The whole account in one JSON file (services/backup), and back.
  const readBackupData = async (): Promise<BackupData> => {
    const local = await readLocal();
    return {
      decks: local.decks, cards: local.cards, sources: local.sources, chapters: local.chapters, occurrences: local.occurrences,
      knownWords: local.knownWords, speechAttempts: local.speechAttempts, notes: local.notes || [], practice: local.practice || [], themeExercises: local.themeExercises || [], studyLessons: local.studyLessons || [], podcastEpisodes: local.podcastEpisodes || [], studyHistory: local.logs,
      chapterTexts: await db.chapterTexts.toArray(),
      settings: local.settings as Partial<Settings> | undefined,
      profile: local.profile,
    };
  };

  const handleExportBackup = async (): Promise<boolean> => {
    try {
      // Chapters never opened here, or edited more recently on another device,
      // have their latest text fetched from the server before writing the file.
      const live = (await db.chapters.toArray()).filter(c => !c.isDeleted);
      const textById = new Map((await db.chapterTexts.toArray()).map(t => [t.id, t]));
      let missing = 0;
      for (const chapter of live.filter(c => chapterNeedsRemoteText(c, textById.get(c.id)))) {
        try {
          const loaded = await loadChapterText(chapter.id);
          if (chapter.textEditedAt && (loaded.editedAt || '') < chapter.textEditedAt) missing++;
        } catch {
          missing++;
        }
      }
      const backup = makeBackup(await readBackupData(), APP_VERSION);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `lingua-cards-backup-${dayString(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      markBackupMade();
      showToast(`پشتیبان کامل ذخیره شد: ${fa(backup.data.cards.length)} کارت، ${fa(backup.data.sources.length)} کتاب و متن.${missing ? ` متن ${fa(missing)} فصل از سرور نرسید یا نسخهٔ قدیمی‌اش ذخیره شد.` : ''}`);
      return true;
    } catch (error) {
      console.error('Backup failed:', error);
      showToast('ساختن فایل پشتیبان ناموفق بود.');
      return false;
    }
  };

  const handleRestoreBackup = async (text: string) => {
    let plan: RestorePlan;
    try {
      plan = planRestore(readBackup(text), await readBackupData(), () => crypto.randomUUID());
    } catch (error) {
      showToast(error instanceof BackupError ? error.message : 'خواندن فایل پشتیبان ناموفق بود.');
      return;
    }
    const c = plan.counts;
    const total = Object.values(c).reduce((a, b) => a + b, 0) + plan.chapterTexts.length;
    if (total === 0) { showToast('همهٔ چیزهای این پشتیبان همین حالا هم هست؛ چیزی اضافه نشد.'); return; }
    const parts = [
      c.cards && `${fa(c.cards)} کارت`, c.decks && `${fa(c.decks)} دسته`, c.sources && `${fa(c.sources)} کتاب و متن`,
      c.chapters && `${fa(c.chapters)} فصل`, c.notes && `${fa(c.notes)} یادداشت`, c.knownWords && `${fa(c.knownWords)} واژهٔ «بلدم»`,
      c.themeExercises && `${fa(c.themeExercises)} تمرین موضوعی`,
      c.studyLessons && `${fa(c.studyLessons)} جلسهٔ آموزشی`,
      c.podcastEpisodes && `${fa(c.podcastEpisodes)} قسمت پادکست`,
      c.studyHistory && `${fa(c.studyHistory)} مرور ثبت‌شده`,
      c.settings && 'تنظیمات و نمایه',
    ].filter(Boolean).join('، ');
    if (!window.confirm(`از این پشتیبان برمی‌گردد: ${parts || 'متن فصل‌ها'}.\nچیزی پاک یا جایگزین نمی‌شود. ادامه؟`)) return;
    try {
      await (db as any).transaction('rw', [...SYNC_TABLES.map(t => SYNC_DB_TABLES[t]), db.studyHistory, db.chapterTexts], async () => {
        for (const table of SYNC_TABLES) if (plan.rows[table].length) await SYNC_DB_TABLES[table].bulkPut(plan.rows[table]);
        if (plan.studyHistory.length) await db.studyHistory.bulkAdd(plan.studyHistory);
        if (plan.chapterTexts.length) await db.chapterTexts.bulkPut(plan.chapterTexts);
        if (plan.profile) {
          const here = await db.userProfile.get(1);
          await db.userProfile.put({ ...(here || { id: 1 }), ...plan.profile, id: 1, profileLastUpdated: new Date().toISOString() });
        }
      });
      if (plan.settings) updateSettings(plan.settings);
      await fetchData();
      showToast('پشتیبان برگردانده شد؛ با همگام‌سازی بعدی به دستگاه‌های دیگر هم می‌رسد.');
      mergeWithCloud().catch(error => console.warn('Sync after restore failed:', error));
    } catch (error) {
      console.error('Restore failed:', error);
      showToast('برگرداندن پشتیبان ناموفق بود؛ چیزی تغییر نکرد.');
    }
  };

  const handleImportCSV = async (csvText: string) => {
    if (!csvText) {
        showToast('فایل خالی است.');
        return;
    }
    try {
        const parsedData = parseCSV(csvText);
        if (parsedData.length === 0) {
            showToast('در فایل کارت درستی پیدا نشد.');
            return;
        }

        const allDecks = await db.decks.toArray();
        // Explicitly type the Map to ensure deck retrieval is strongly typed and avoid 'unknown' errors
        const deckNameMap = new Map<string, Deck>();
        allDecks.filter(d => !d.isDeleted).forEach(d => deckNameMap.set(d.name.toLowerCase(), d));
        
        const newDecks: Deck[] = [];
        const newCards: Flashcard[] = [];
        let rowCount = 0;

        for (const row of parsedData) {
            rowCount++;
            if (!row.front || !row.back) {
                console.warn(`Skipping row ${rowCount}: missing 'front' or 'back' value.`);
                continue;
            }

            const deckName = row.deckName?.trim() || 'Imported Deck';
            const lowerDeckName = deckName.toLowerCase();
            let deck = deckNameMap.get(lowerDeckName);

            if (!deck) {
                const newDeck: Deck = { id: crypto.randomUUID(), name: deckName, updatedAt: new Date().toISOString() };
                deckNameMap.set(lowerDeckName, newDeck);
                newDecks.push(newDeck);
                deck = newDeck;
            }

            const now = new Date().toISOString();
            const exampleMeanings = parseExampleMeanings(row.exampleMeanings);
            const newCard: Flashcard = standardCard<Flashcard>({
                id: crypto.randomUUID(),
                deckId: deck.id,
                front: row.front,
                back: row.back,
                pronunciation: row.pronunciation || '',
                partOfSpeech: row.partOfSpeech || '',
                definition: splitList(row.definition),
                exampleSentenceTarget: splitList(row.exampleSentenceTarget),
                ...(exampleMeanings.some(Boolean) ? { exampleMeanings } : {}),
                notes: row.notes || '',
                ...(row.themes?.trim() ? { themes: normalizeThemes(splitList(row.themes)) } : {}),
                kind: parseKind(row.kind) || inferKind(row.front, row.partOfSpeech),
                sourceSentence: row.sourceSentence || undefined,
                collocations: parseCollocations(row.collocations),
                grammarPattern: row.grammarPattern || undefined,
                practicePrompt: row.practicePrompt || undefined,
                ...(parseLevel(row.level) ? { level: parseLevel(row.level) } : {}),
                ...(row.grammarId?.trim() ? { grammarId: row.grammarId.trim() } : {}),
                ...(row.usage?.trim() ? { usage: splitList(row.usage) } : {}),
                ...(parseCountability(row.countability) ? { countability: parseCountability(row.countability) } : {}),
                ...(row.synonyms?.trim() ? { synonyms: parseSynonymsText(splitList(row.synonyms).join('\n')) } : {}),
                ...(row.wordFamily?.trim() ? { wordFamily: parseFamilyText(splitList(row.wordFamily).join('\n')) } : {}),
                ...(row.commonMistake?.trim() ? { commonMistake: row.commonMistake.trim() } : {}),
                ...(parseStyle('formality', row.formality) ? { formality: parseStyle('formality', row.formality) } : {}),
                ...(parseStyle('variety', row.variety) ? { variety: parseStyle('variety', row.variety) } : {}),
                ...(parseStyle('frequency', row.frequency) ? { frequency: parseStyle('frequency', row.frequency) } : {}),
                ...(row.register?.trim() ? { register: row.register.trim() } : {}),
                ...(row.wordRoot?.trim() ? { wordRoot: row.wordRoot.trim() } : {}),
                ...(row.reference?.trim() ? { reference: row.reference.trim() } : {}),
                origin: { by: 'import', at: now },
                repetition: 0,
                easinessFactor: 2.5,
                interval: 0,
                createdAt: now,
                updatedAt: now,
                dueDate: now,
            });
            newCards.push(newCard);
        }

        if (newDecks.length > 0) await db.decks.bulkAdd(newDecks);
        if (newCards.length > 0) await db.flashcards.bulkAdd(newCards);
        
        await fetchData();
        const skippedRows = parsedData.length - newCards.length;
        showToast(skippedRows > 0
            ? `${fa(newCards.length)} کارت وارد شد؛ ${fa(skippedRows)} سطر بی‌واژه یا بی‌معنی کنار گذاشته شد.`
            : `${fa(newCards.length)} کارت وارد شد.`);
        setView('DECKS');

    } catch (error) {
        console.error("CSV Import failed:", error);
        showToast('خواندن فایل CSV ناموفق بود؛ قالب فایل را بررسی کن.');
    }
  };
  
  // Removes every card and deck from the account: each is marked deleted, so
  // the next sync takes the deletion to the server and to every device.
  const handleDeleteAllCards = async () => {
    const cardCount = await db.flashcards.filter(c => !c.isDeleted).count();
    if (!confirm(`همهٔ ${cardCount.toLocaleString('fa-IR')} کارت و همهٔ دسته‌ها از این حساب، روی سرور و همهٔ دستگاه‌ها پاک می‌شوند و برنمی‌گردند. کتاب‌ها و پیشرفت می‌مانند. ادامه می‌دهید؟`)) return;
    try {
      const now = new Date().toISOString();
      await (db as any).transaction('rw', db.flashcards, db.decks, async () => {
        await db.flashcards.bulkPut(markDeleted(await db.flashcards.filter(c => !c.isDeleted).toArray(), now));
        await db.decks.filter(d => !d.isDeleted && d.id !== 'default').modify({ isDeleted: true, updatedAt: now });
      });
      await fetchData();
      showToast('همهٔ کارت‌ها پاک شد.');
      await handleSync();
    } catch (error) {
      console.error('Failed to delete all cards:', error);
      showToast(`پاک کردن کارت‌ها نشد: ${describeError(error)}`);
    }
  };

  const handleResetApp = async () => {
      if(confirm('همهٔ داده‌های همین مرورگر پاک می‌شود. آنچه روی سرور است در همگام‌سازی بعدی برمی‌گردد. ادامه می‌دهید؟')) {
          await (db as any).delete();
          localStorage.removeItem('appSettings');
          window.location.reload();
      }
  }

  const handleStudyDeck = (deckId: string) => {
    setStudyDeckId(deckId);
    setIsStudySetupModalOpen(true);
  };
  
  const handleStartStudySession = (options: StudySessionOptions, deckIdOverride?: string | null, sourceCards: Flashcard[] = flashcards, returnTo: View = 'TODAY') => {
    const deckId = deckIdOverride !== undefined ? deckIdOverride : studyDeckId;
    setStudySourceId(null);

    const visibleFlashcards = sourceCards.filter(c => !c.isDeleted);
    let cardsToStudy = deckId
      ? visibleFlashcards.filter(card => card.deckId === deckId)
      : visibleFlashcards;

    switch (options.filter) {
      case 'new': 
        cardsToStudy = cardsToStudy.filter(isNewCard);
        break;
      case 'review': 
        cardsToStudy = cardsToStudy.filter(c => !isNewCard(c) && isDue(c));
        break;
      case 'all-cards': 
        break;
      case 'all-due': 
      default: 
        cardsToStudy = cardsToStudy.filter(c => isDue(c));
        break;
    }

    // Every review obeys a concrete word-count rule (prioritizing due & fragile cards).
    const effectiveLimit = clampReviewBatch(
      options.limit > 0 && Number.isFinite(options.limit) ? options.limit : settings.reviewBatchSize,
    );
    cardsToStudy = capStudyBatch(cardsToStudy, effectiveLimit);
    
    if (cardsToStudy.length === 0) {
        showToast('کارتی با این انتخاب پیدا نشد.');
        return false;
    }

    setStudyCards(cardsToStudy);
    setStudySessionId(id => id + 1);
    setIsStudySetupModalOpen(false);
    sessionReturn.current = returnTo;
    setView('STUDY');
    return true;
  };

  // "Start review" on the Today screen: bounded by Settings.reviewBatchSize so
  // no review dumps an endless queue of words at once.
  const startQuickReview = (mode: StudyMode = 'auto', limit = 0, sourceCards: Flashcard[] = flashcards, logs: StudyLog[] = studyLogs, pastAllowance = false) => {
    setStudyMode(mode);
    const newPerDay = pastAllowance ? 0 : settings.newCardsPerDay ?? DEFAULT_NEW_PER_DAY;
    const batchLimit = limit > 0 ? clampReviewBatch(limit) : clampReviewBatch(settings.reviewBatchSize);
    const queue = dailyQueue(sourceCards, logs, dayString(new Date()), newPerDay, new Date(), Math.random, batchLimit).cards;
    if (queue.length === 0) {
      showToast('امروز کارت موعددار نداری. می‌توانی مرور آزاد را انتخاب کنی.');
      setStudyDeckId(null);
      setIsStudySetupModalOpen(true);
      setView('TODAY');
      return;
    }
    setStudyDeckId(null);
    setStudySourceId(null);
    setStudyCards(queue);
    setStudySessionId(id => id + 1);
    setIsStudySetupModalOpen(false);
    sessionReturn.current = 'TODAY';
    setView('STUDY');
  };

  const openStudySetup = (mode: StudyMode = 'auto') => {
    setStudyMode(mode);
    setStudyDeckId(null);
    setIsStudySetupModalOpen(true);
  };

  // --- Library ---

  // The deck named `name`, made when there is none.
  const deckNamed = async (name: string): Promise<Deck> => {
    const wanted = name.trim() || 'Reading';
    const found = (await db.decks.toArray()).find(d => !d.isDeleted && d.name.trim().toLowerCase() === wanted.toLowerCase());
    if (found) return found;
    const deck: Deck = { id: crypto.randomUUID(), name: wanted, updatedAt: new Date().toISOString() };
    await db.decks.add(deck);
    return deck;
  };

  // A book, article or text into the library; its words go to the deck of
  // its title.
  const handleAddSource = async (input: Omit<SourceInput, 'deckId'>): Promise<boolean> => {
    const built = buildSource({ ...input, deckId: '' });
    if (built.chapters.length === 0) {
      showToast('متن خالی است.');
      return false;
    }
    const deck = await deckNamed(built.source.title);
    const source = { ...built.source, deckId: deck.id };
    await (db as any).transaction('rw', [db.sources, db.chapters, db.chapterTexts], async () => {
      await db.sources.put(source);
      await db.chapters.bulkPut(built.chapters);
      await db.chapterTexts.bulkPut(built.texts.map(t => ({ ...t, uploaded: false })));
    });
    await fetchData();
    setActiveSourceId(source.id);
    setActiveChapterId(built.chapters.length === 1 ? built.chapters[0].id : null);
    setView('TEXTS');
    return true;
  };

  const handleOpenSource = (sourceId: string | null) => {
    setActiveSourceId(sourceId);
    const list = sourceId ? chaptersOf(sourceId, chapters) : [];
    setActiveChapterId(list.length === 1 ? list[0].id : null);
    setView('TEXTS');
  };

  const handleOpenChapter = (chapterId: string | null) => {
    setActiveChapterId(chapterId);
    setView('TEXTS');
  };

  // Opening a section remembers it as the place to continue from, on every device.
  const handleOpenChunk = async (chapter: Chapter, index: number) => {
    setSectionReview(null);
    setActiveSourceId(chapter.sourceId);
    setActiveChapterId(chapter.id);
    setActiveChunk(index);
    setView('READER');
    const source = await db.sources.get(chapter.sourceId);
    if (source && (source.position?.chapterId !== chapter.id || source.position?.chunk !== index)) {
      const now = new Date().toISOString();
      const updated: Source = { ...source, position: { chapterId: chapter.id, chunk: index, at: now }, updatedAt: now };
      await db.sources.put(updated);
      setSources(prev => prev.map(s => (s.id === updated.id ? updated : s)));
    }
  };

  // The source and its chapters leave the library; cards made from it stay.
  const handleDeleteSource = async (sourceId: string) => {
    const now = new Date().toISOString();
    await (db as any).transaction('rw', [db.sources, db.chapters, db.chapterTexts], async () => {
      await db.sources.update(sourceId, { isDeleted: true, updatedAt: now });
      const list = await db.chapters.where('sourceId').equals(sourceId).toArray();
      if (list.length) await db.chapters.bulkPut(list.map(c => ({ ...c, isDeleted: true, updatedAt: now })));
      await db.chapterTexts.where('sourceId').equals(sourceId).delete();
    });
    await fetchData();
    setActiveSourceId(null);
    setActiveChapterId(null);
  };

  // Finishing a section also notes the cards met in it again: a card with no
  // place in this book yet gets this sentence, so it shows in how many books
  // the word was seen.
  // `then`: back to the book (the default), straight on to the next section
  // (reading page after page in book mode), or stay (the chapter's end page).
  // Active reading time on the book's log (services/readingTime): with the
  // words of a section finished for the first time, or alone.
  const recordReading = async (sourceId: string, ms: number, words = 0, sections = 0) => {
    if (ms <= 0 && sections === 0) return;
    const updated = await db.transaction('rw', db.sources, async () => {
      const source = await db.sources.get(sourceId);
      if (!source || source.isDeleted) return null;
      const next = addReading(source, dayString(new Date()), ms, words, sections);
      await db.sources.put(next);
      return next;
    }).catch(e => { console.warn('Saving reading time failed:', e); return null; });
    if (updated) setSources(prev => prev.map(s => (s.id === updated.id ? updated : s)));
  };
  const handleReadingTime = (sourceId: string, ms: number) => { recordReading(sourceId, ms); };

  // The carded words of a section, noted as met there (services/meetings).
  // `aided`: the cards whose meaning the reader saw in it; `heard`: it was
  // listened to; `only`: just this card, looked up a moment ago. Returns the
  // cards found in the section.
  const recordMeetings = async (chapter: Chapter, index: number, { aided = [], heard = false, only }: { aided?: string[]; heard?: boolean; only?: string } = {}): Promise<string[]> => {
    const text = (await db.chapterTexts.get(chapter.id))?.chunks[index] || '';
    if (!text.trim()) return [];
    const cards = only ? [await db.flashcards.get(only)].filter((c): c is Flashcard => !!c) : await db.flashcards.toArray();
    const found = cardsInText(text, cards);
    if (found.length === 0) return [];
    const helped = new Set(aided);
    const now = new Date();
    const changed: Occurrence[] = await db.transaction('rw', db.occurrences, async () => {
      const rows = await db.occurrences.where('sourceId').equals(chapter.sourceId).toArray();
      const list = noteMeetings(
        rows, found, chapter, index,
        id => (heard ? HEARD : helped.has(id) ? AIDED : UNAIDED),
        ({ card, sentence }) => newOccurrence(card, chapter, index, sentence, now), now,
      );
      if (list.length) await db.occurrences.bulkPut(list);
      return list;
    });
    if (changed.length) {
      const ids = new Set(changed.map(o => o.id));
      setOccurrences(prev => [...prev.filter(o => !ids.has(o.id)), ...changed]);
    }
    return found.map(f => f.card.id);
  };

  // A section finished before and read again (or heard before, and read now).
  const handleReadAgain = async (chapterId: string, index: number, aided: string[]) => {
    try {
      const chapter = await db.chapters.get(chapterId);
      if (chapter) await recordMeetings(chapter, index, { aided });
    } catch (error) {
      console.warn('Noting the words of a section failed:', error);
    }
  };

  // A carded word looked up while reading: the card comes back tomorrow, and
  // the section counts as one where its meaning was needed. Noted at once,
  // so it holds when the section is finished on another day.
  const handleCardLookedUp = async (cardId: string, chapterId: string, index: number) => {
    await handleQuizMiss(cardId);
    try {
      const chapter = await db.chapters.get(chapterId);
      if (chapter) await recordMeetings(chapter, index, { aided: [cardId], only: cardId });
    } catch (error) {
      console.warn('Noting a looked-up word failed:', error);
    }
  };

  const handleCompleteChunk = async (
    chapterId: string, index: number, then: 'library' | 'next' | 'stay' = 'library', activeMs = 0,
    { aided = [], heard = false }: { aided?: string[]; heard?: boolean } = {},
  ) => {
    const chapter = await db.chapters.get(chapterId);
    if (!chapter) return;
    const goOn = (current: Chapter) => {
      if (then === 'stay') return;
      if (then === 'next' && index + 1 < current.chunkCount) { handleOpenChunk(current, index + 1); return; }
      setView('TEXTS');
    };
    if (!markChunkDone(chapter, index).firstTime) {
      await recordReading(chapter.sourceId, activeMs);
      goOn(chapter);
      return;
    }
    // The short review of the section's cards is offered in the library;
    // going on to the next section is not stopped for it (opening a section
    // cleared it at once anyway).
    const offerReview = (placed: Occurrence[]) => {
      if (then === 'next' && index + 1 < chapter.chunkCount) return;
      const live = new Set(placed.filter(o => !o.isDeleted && o.chapterId === chapterId && o.chunk === index).map(o => o.cardId));
      setSectionReview(live.size ? { sourceId: chapter.sourceId, chapterId, chunk: index, cardIds: Array.from(live) } : null);
    };
    const text = (await db.chapterTexts.get(chapterId))?.chunks[index] || '';
    // Marked done inside the write, from the stored chapter: a second tap on
    // "finish" while the first is saving must not award the section twice.
    const updated: Chapter | null = await db.transaction('rw', db.chapters, async () => {
      const current = await db.chapters.get(chapterId);
      if (!current) return null;
      const done = markChunkDone(current, index);
      if (!done.firstTime) return null;
      await db.chapters.put(done.chapter);
      return done.chapter;
    });
    if (!updated) {
      goOn(chapter);
      return;
    }
    setChapters(prev => prev.map(c => (c.id === updated.id ? updated : c)));
    await recordReading(chapter.sourceId, activeMs, tokensOf(text).length, text.trim() ? 1 : 0);
    // A section left with no text (cut out by the reader) is passed over
    // without a reward.
    if (!text.trim()) {
      goOn(updated);
      return;
    }
    // The section is finished already: failing to note its words must not
    // keep the reader on it.
    const metIds = await recordMeetings(updated, index, { aided, heard })
      .catch(e => { console.warn('Noting the words of a section failed:', e); return [] as string[]; });
    offerReview(await db.occurrences.where('chapterId').equals(chapterId).toArray());
    // What was read: the section, the chapter or the whole book.
    const { chapterDone, bookDone } = sectionEnds(updated, await db.sources.get(chapter.sourceId), await db.chapters.where('sourceId').equals(chapter.sourceId).toArray());
    const key = meetingKey(updated.order, index);
    const alone = new Set((await db.occurrences.where('sourceId').equals(chapter.sourceId).toArray())
      .filter(o => !o.isDeleted && o.met?.[key] === UNAIDED).map(o => o.cardId));
    const unaided = metIds.filter(id => alone.has(id)).length;
    const met = metIds.length === 0 ? ''
      : heard ? `؛ ${fa(metIds.length)} واژهٔ کارت‌دار شنیدی`
      : `؛ ${fa(metIds.length)} واژهٔ کارت‌دار دیدی${unaided ? `، ${fa(unaided)} تا بدون نگاه به معنی` : ''}`;
    showToast(bookDone ? 'کتاب را تمام کردی.' : chapterDone ? `فصل تمام شد${met}.` : `بخش ${fa(index + 1)} خوانده شد${met}.`);
    goOn(updated);
  };

  // A chapter's text: from this browser, or from the server the first time
  // the chapter is opened on this device.
  // A copy older than the chapter's last edit (made on another device) is
  // fetched again; offline, the old copy is read meanwhile.
  const loadChapterText = async (chapterId: string): Promise<ChapterText> => {
    const local = await db.chapterTexts.get(chapterId);
    const edited = (await db.chapters.get(chapterId))?.textEditedAt;
    if (local && (!edited || (local.editedAt || '') >= edited)) return local;
    try {
      const remote = await callProxy('chapter-get', { id: chapterId });
      if (local && (remote.editedAt || '') <= (local.editedAt || '')) return local;
      const text: ChapterText = { id: remote.id, sourceId: remote.sourceId, chunks: remote.chunks, uploaded: true, ...(remote.editedAt ? { editedAt: remote.editedAt } : {}) };
      await db.chapterTexts.put(text);
      return text;
    } catch (error) {
      if (local) return local;
      throw error;
    }
  };

  // The reader corrected or cut the text of a section. The new text goes to
  // the server with the next sync, and the chapter says so, so every device
  // takes it. Sections keep their numbers: an emptied one is passed over.
  const handleEditChunk = async (chapterId: string, index: number, edited: string): Promise<string[]> => {
    const text = await loadChapterText(chapterId);
    const chapter = await db.chapters.get(chapterId);
    if (!chapter || index < 0 || index >= text.chunks.length) throw new Error('This section is not here any more.');
    const now = new Date().toISOString();
    const chunks = text.chunks.map((c, i) => (i === index ? cleanEditedText(edited) : c));
    const updated: Chapter = { ...chapter, textEditedAt: now, wordCount: chunks.reduce((n, c) => n + (c.match(/\S+/g)?.length || 0), 0), updatedAt: now };
    await (db as any).transaction('rw', [db.chapterTexts, db.chapters], async () => {
      await db.chapterTexts.put({ ...text, chunks, editedAt: now, uploaded: false });
      await db.chapters.put(updated);
    });
    setChapters(prev => prev.map(c => (c.id === chapterId ? updated : c)));
    return chunks;
  };

  // Cards picked while reading. A term that already has a card, in any deck
  // and in any form ("decided" for "decide"), gets this place added to it
  // instead of a second card.
  const handleSaveReaderCards = async (items: ExtractedWordCard[], chapterId: string, chunk: number, options: { quiet?: boolean } = {}) => {
    const chapter = await db.chapters.get(chapterId);
    let source = chapter ? await db.sources.get(chapter.sourceId) : undefined;
    if (!chapter || !source) throw new Error('This chapter is no longer in the library.');
    let deck = source.deckId ? await db.decks.get(source.deckId) : undefined;
    if (!deck || deck.isDeleted) {
      deck = await deckNamed(source.title);
      source = { ...source, deckId: deck.id, updatedAt: new Date().toISOString() };
      await db.sources.put(source);
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const index = cardIndex(await db.flashcards.toArray());
    const newCards: Flashcard[] = [];
    const updatedExisting = new Map<string, Flashcard>();
    const discoveredThemes: string[] = [];
    const places: Occurrence[] = [];
    let attached = 0;
    for (const item of items) {
      if (item.themes?.length) discoveredThemes.push(...item.themes);
      // Another meaning of a word that has a card gets a card of its own.
      const existing = item.newSense ? undefined : findCard(item.front, index);
      let card = existing || cardFromExtracted(item, deck.id, now);
      if (existing) {
        attached++;
        if (item.themes?.length) {
          const base = updatedExisting.get(existing.id) || existing;
          card = withCardThemes(base, [...(base.themes || []), ...item.themes], nowIso);
          updatedExisting.set(card.id, card);
          index.set(normalizeTerm(card.front), card);
        }
      } else {
        newCards.push(card);
        index.set(normalizeTerm(card.front), card);
      }
      places.push(newOccurrence(card, chapter, chunk, item.sourceSentence, now));
    }
    if (discoveredThemes.length > 0) {
      updateSettings({ savedThemes: normalizeThemes([...(settings.savedThemes || []), ...discoveredThemes]) });
    }
    const changedExisting = Array.from(updatedExisting.values());
    const have = new Set(((await db.occurrences.bulkGet(places.map(p => p.id))) as (Occurrence | undefined)[]).filter(Boolean).map(o => o!.id));
    const fresh = places.filter(p => !have.has(p.id));
    await (db as any).transaction('rw', [db.flashcards, db.occurrences], async () => {
      if (newCards.length) await db.flashcards.bulkAdd(newCards);
      if (changedExisting.length) await db.flashcards.bulkPut(changedExisting);
      if (fresh.length) await db.occurrences.bulkPut(fresh);
    });
    // Only what changed goes into the screen's state: reading every table
    // again after each «+ کارت» made the tap slow on a phone with a big
    // library.
    if (newCards.length || changedExisting.length) {
      setFlashcards(prev => {
        const next = changedExisting.length ? prev.map(c => updatedExisting.get(c.id) || c) : prev;
        return newCards.length ? [...next, ...newCards] : next;
      });
    }
    if (fresh.length) {
      const ids = new Set(fresh.map(o => o.id));
      setOccurrences(prev => [...prev.filter(o => !ids.has(o.id)), ...fresh]);
    }
    const savedSource = source;
    const savedDeck = deck;
    setSources(prev => prev.map(s => (s.id === savedSource.id ? savedSource : s)));
    setDecks(prev => (prev.some(d => d.id === savedDeck.id) ? prev : [...prev, savedDeck]));
    // Meanings from the reader are short; the rest comes in the background.
    if (newCards.some(lacksExtras)) {
      cancelExtrasRef.current = false;
      void fillCardExtras(newCards, { silent: true });
    }
    if (!options.quiet) {
      const parts = [];
      if (newCards.length) parts.push(`${fa(newCards.length)} کارت تازه در «${deck.name}»`);
      if (attached) parts.push(`${fa(attached)} واژه که کارت داشت، این جمله را هم گرفت`);
      showToast(parts.join('؛ ') || 'چیزی برای ذخیره نبود.');
    }
    return { cardIds: places.map(p => p.cardId), added: newCards.length, attached };
  };

  // Answers of the quiz and of listening practice, kept with the account
  // (services/practiceLog): what keeps going wrong can be practised again.
  const handleSavePractice = async (answers: PracticeAnswer[]) => {
    if (answers.length === 0) return;
    try {
      await db.practice.bulkPut(answers);
      setPractice(await db.practice.toArray());
    } catch (error) {
      console.warn('Saving practice answers failed:', error);
    }
  };

  // Words played to the learner (podcast, driving), kept on this device for
  // today (services/heardToday).
  const handleHeardCards = async (cardIds: string[]) => { noteHeard(cardIds); };

  // A slip outside a review: a wrong choice in a quiz or a drill, a word not
  // caught in listening, a carded word looked up again while reading. The
  // card comes back tomorrow with its memory as it was (srsService
  // `bringBack`); the slip itself is kept as a practice answer by the caller,
  // not as a review log. It was "Again" with a study log, again on every
  // retry: one wrong click cost a learned card most of its stability.
  const handleQuizMiss = async (cardId: string) => {
    try {
      const next = await db.transaction('rw', db.flashcards, async () => {
        const card = await db.flashcards.get(cardId);
        if (!card || card.isDeleted) return null;
        const back = bringBack(card);
        if (back === card) return null;
        const updated = reschedule(card, back, new Date().toISOString(), false);
        await db.flashcards.put(updated);
        return updated;
      });
      if (next) setFlashcards(prev => prev.map(c => (c.id === next.id ? next : c)));
    } catch (error) {
      console.warn('Saving a quiz answer failed:', error);
    }
  };

  // The "I know it" list: one tap and the term is never suggested again, in
  // any book, on any device.
  const handleMarkKnown = async (term: string) => {
    const key = normalizeTerm(term);
    if (!key) return;
    if ((await db.knownWords.where('term').equals(key).toArray()).some(r => !r.isDeleted)) return;
    const row = newKnownWord(key);
    await db.knownWords.put(row);
    setKnownWords(prev => [...prev, row]);
  };

  // A try in pronunciation practice, kept with its feedback; it syncs like
  // the rest of the account.
  const handleSaveSpeechAttempt = async (attempt: SpeechAttempt) => {
    await db.speechAttempts.put(attempt);
    const compacted = compactAttempts(await db.speechAttempts.toArray());
    if (compacted.length) await db.speechAttempts.bulkPut(compacted);
    setSpeechAttempts(await db.speechAttempts.toArray());
  };

  // A note or a kept translation on a book: added, changed, or removed
  // (isDeleted); it syncs like the rest of the account.
  // A deleted note keeps none of its words (services/removedRows).
  const handleSaveNote = async (note: TextNote) => {
    const now = new Date().toISOString();
    const row = note.isDeleted ? removedNote(note, now) : { ...note, updatedAt: now };
    await db.notes.put(row);
    setNotes(prev => [...prev.filter(n => n.id !== row.id), row]);
  };

  const handleDeleteNote = async (noteId: string) => {
    const existing = notes.find(n => n.id === noteId) || await db.notes.get(noteId);
    if (!existing || existing.isDeleted) return;
    await handleSaveNote({ ...existing, isDeleted: true });
  };

  const handleSaveDriveCard = async (_sourceId: string, chapterId: string, chunk: number, card: ExtractedWordCard): Promise<number> => {
    const result = await handleSaveReaderCards([card], chapterId, chunk);
    return result.added + result.attached;
  };

  const handleOpenBookChunkById = (sourceId: string, chapterId: string, chunk: number) => {
    const chapter = chapters.find(c => c.id === chapterId && !c.isDeleted);
    if (chapter) {
      void handleOpenChunk(chapter, chunk);
      return;
    }
    handleOpenSource(sourceId);
  };

  const handleStartCustomStudy = (cardsToStudy: Flashcard[]) => {
    const live = cardsToStudy.filter(c => !c.isDeleted);
    if (live.length === 0) {
      showToast('کارتی برای مرور پیدا نشد.');
      return;
    }
    const returnTo = view === 'STUDY' ? 'TODAY' : view;
    setStudyMode('auto');
    setStudyDeckId(null);
    handleStartStudySession({ filter: 'all-cards', limit: clampReviewBatch(settings.reviewBatchSize) }, null, live, returnTo);
  };

  const persistModifiedCards = async (changed: Flashcard[]) => {
    if (changed.length === 0) return;
    await db.flashcards.bulkPut(changed);
    const byId = new Map(changed.map(c => [c.id, c] as [string, Flashcard]));
    setFlashcards(prev => prev.map(c => byId.get(c.id) || c));
  };

  const handleCreateTheme = async (name: string, memberIds: Set<string>) => {
    const clean = normalizeThemeName(name);
    if (!clean) return;
    const saved = normalizeThemes([...(settings.savedThemes || []), clean]);
    updateSettings({ savedThemes: saved });
    const nowIso = new Date().toISOString();
    const stored = await db.flashcards.toArray();
    const changed = setThemeMembership(stored, clean, memberIds, nowIso);
    await persistModifiedCards(changed);
    showToast(`بستهٔ موضوعی «${clean}» ساخته شد.`);
  };

  const handleSaveAudioPosition = async (
    sourceId: string,
    chapterId: string,
    chunk: number,
    pieceIndex: number,
  ) => {
    try {
      const updated = await db.transaction('rw', db.sources, async () => {
        const stored = await db.sources.get(sourceId);
        if (!stored || stored.isDeleted) return null;
        const next = withSavedAudioPosition(stored, chapterId, chunk, pieceIndex, new Date().toISOString());
        if (!next) return null;
        await db.sources.put(next);
        return next;
      });
      if (updated) {
        setSources(prev => prev.map(s => (s.id === updated.id ? updated : s)));
      }
    } catch (error) {
      console.warn('Saving audiobook position failed:', error);
    }
  };

  const handleSaveThemeExercise = async (exercise: SavedThemeExercise) => {
    const row: SavedThemeExercise = {
      ...exercise,
      updatedAt: exercise.updatedAt || new Date().toISOString(),
    };
    await db.themeExercises.put(row);
    setThemeExercises(prev => [...prev.filter(e => e.id !== row.id), row]);
  };

  const handleDeleteThemeExercise = async (exerciseId: string) => {
    const existing =
      themeExercises.find(e => e.id === exerciseId) || (await db.themeExercises.get(exerciseId));
    if (!existing || existing.isDeleted) return;
    const nowIso = new Date().toISOString();
    const row: SavedThemeExercise = removedThemeExercise(existing, nowIso);
    await db.themeExercises.put(row);
    setThemeExercises(prev => prev.map(e => (e.id === row.id ? row : e)));
  };

  const handleSaveStudyLesson = async (lesson: SavedStudyLesson) => {
    const row: SavedStudyLesson = {
      ...lesson,
      updatedAt: lesson.updatedAt || new Date().toISOString(),
    };
    await db.studyLessons.put(row);
    setStudyLessons(prev => [...prev.filter(l => l.id !== row.id), row]);
  };

  const handleDeleteStudyLesson = async (lessonId: string) => {
    const existing =
      studyLessons.find(l => l.id === lessonId) || (await db.studyLessons.get(lessonId));
    if (!existing || existing.isDeleted) return;
    const nowIso = new Date().toISOString();
    const row: SavedStudyLesson = removedLesson(existing, nowIso);
    await db.studyLessons.put(row);
    setStudyLessons(prev => prev.map(l => (l.id === row.id ? row : l)));
  };

  // Word podcast episodes: synced like the lessons, so an episode made on one
  // device is read and heard on the others. Only the newest MAX_EPISODES
  // stay; an episode removed (by hand or as an old one) keeps no script, so
  // what it leaves in the account is a few bytes.
  const savePodcastRows = async (rows: PodcastEpisode[]) => {
    if (rows.length === 0) return;
    await db.podcastEpisodes.bulkPut(rows);
    const byId = new Map(rows.map(r => [r.id, r]));
    setPodcastEpisodes(prev => [...prev.filter(e => !byId.has(e.id)), ...rows]);
  };

  const handleSavePodcastEpisode = async (episode: PodcastEpisode) => {
    const nowIso = new Date().toISOString();
    const live = (await db.podcastEpisodes.toArray()).filter(e => !e.isDeleted && e.id !== episode.id);
    const dropped = olderThanKept([{ ...episode, updatedAt: nowIso }, ...live], MAX_EPISODES).map(e => removedEpisode(e, nowIso));
    await savePodcastRows([{ ...episode, updatedAt: nowIso }, ...dropped]);
  };

  const handleDeletePodcastEpisode = async (id: string) => {
    const stored = await db.podcastEpisodes.get(id);
    if (!stored || stored.isDeleted) return;
    await savePodcastRows([removedEpisode(stored, new Date().toISOString())]);
  };

  // Where listening stopped, for every device: saved on pause, stop and each
  // new section only (each save is a sync).
  const handleSavePodcastPosition = async (id: string, position: number) => {
    const stored = await db.podcastEpisodes.get(id);
    if (!stored || stored.isDeleted || stored.position === position) return;
    const nowIso = new Date().toISOString();
    await savePodcastRows([{ ...stored, position, playedAt: nowIso, updatedAt: nowIso }]);
  };

  const handleOpenLessonDuration = (duration: LessonDuration) => {
    setPendingLessonDuration(duration);
    setView('LESSON');
  };

  const handleRenameTheme = async (from: string, to: string) => {
    const cleanTo = normalizeThemeName(to);
    if (!cleanTo || sameTheme(from, cleanTo)) return;
    const saved = normalizeThemes((settings.savedThemes || []).map(t => (sameTheme(t, from) ? cleanTo : t)));
    updateSettings({ savedThemes: saved });
    const nowIso = new Date().toISOString();
    const stored = await db.flashcards.toArray();
    const changed = renameThemeInCards(stored, from, cleanTo, nowIso);
    await persistModifiedCards(changed);
    const storedEx = await db.themeExercises.toArray();
    const changedEx = renameThemeInExercises(storedEx, from, cleanTo, nowIso);
    if (changedEx.length > 0) {
      await db.themeExercises.bulkPut(changedEx);
      const exById = new Map(changedEx.map(e => [e.id, e]));
      setThemeExercises(prev => prev.map(e => exById.get(e.id) || e));
    }
    showToast(`نام بسته به «${cleanTo}» تغییر کرد.`);
  };

  const handleDeleteTheme = async (theme: string) => {
    const saved = (settings.savedThemes || []).filter(t => !sameTheme(t, theme));
    updateSettings({ savedThemes: saved });
    const nowIso = new Date().toISOString();
    const stored = await db.flashcards.toArray();
    const changed = removeThemeFromCards(stored, theme, nowIso);
    await persistModifiedCards(changed);
    showToast(`بستهٔ «${theme}» برداشته شد (خودِ کارت‌ها سر جایشان ماندند).`);
  };

  const handleUpdateThemeMembers = async (theme: string, memberIds: Set<string>) => {
    const clean = normalizeThemeName(theme);
    if (!clean) return;
    if (!(settings.savedThemes || []).some(t => sameTheme(t, clean))) {
      updateSettings({ savedThemes: normalizeThemes([...(settings.savedThemes || []), clean]) });
    }
    const nowIso = new Date().toISOString();
    const stored = await db.flashcards.toArray();
    const changed = setThemeMembership(stored, clean, memberIds, nowIso);
    await persistModifiedCards(changed);
    showToast(`واژه‌های بستهٔ «${clean}» به‌روز شد.`);
  };

  const handleApplyBatchThemes = async (assignments: Map<string, string[]>, mode: 'merge' | 'replace') => {
    if (assignments.size === 0) return;
    const nowIso = new Date().toISOString();
    const stored = await db.flashcards.toArray();
    const changed: Flashcard[] = [];
    const discoveredThemes: string[] = [];
    for (const card of stored) {
      if (card.isDeleted) continue;
      const incoming = assignments.get(card.id);
      if (!incoming || incoming.length === 0) continue;
      discoveredThemes.push(...incoming);
      const nextList = mode === 'replace' ? incoming : [...(card.themes || []), ...incoming];
      changed.push(withCardThemes(card, nextList, nowIso));
    }
    if (discoveredThemes.length > 0) {
      updateSettings({ savedThemes: normalizeThemes([...(settings.savedThemes || []), ...discoveredThemes]) });
    }
    await persistModifiedCards(changed);
    showToast(`${fa(changed.length)} کارت در بسته‌های موضوعی چیده شد.`);
  };

  const handleUnmarkKnown = async (term: string) => {
    const gone = forgetRows(await db.knownWords.where('term').equals(normalizeTerm(term)).toArray(), term);
    if (gone.length === 0) return;
    await db.knownWords.bulkPut(gone);
    const byId = new Map(gone.map(r => [r.id, r]));
    setKnownWords(prev => prev.map(r => byId.get(r.id) || r));
  };

  // Cards the user looked at: confirmed as they are, or with a corrected
  // Persian meaning. Each is stamped checked, so it is not flagged again.
  const handleCheckCards = async (changes: { id: string; back?: string }[]) => {
    if (changes.length === 0) return;
    const now = new Date().toISOString();
    const found = await db.flashcards.bulkGet(changes.map(c => c.id));
    const updated: Flashcard[] = [];
    found.forEach((card, i) => {
      if (!card || card.isDeleted) return;
      const back = tidyMeaning(changes[i].back || '');
      updated.push({ ...card, ...(back ? { back } : {}), checkedAt: now, updatedAt: now });
    });
    if (updated.length === 0) return;
    await db.flashcards.bulkPut(updated);
    const byId = new Map(updated.map(c => [c.id, c]));
    setFlashcards(prev => prev.map(c => byId.get(c.id) || c));
  };

  // A short review of the cards of the section just finished, then back to
  // the book.
  const handleStartSectionReview = () => {
    if (!sectionReview) return;
    const ids = new Set(sectionReview.cardIds);
    setSectionReview(null);
    // The words in the sentences just read, each with its gap to fill.
    setStudyMode('cloze');
    setStudyDeckId(null);
    handleStartStudySession({ filter: 'all-cards', limit: clampReviewBatch(settings.reviewBatchSize) }, null, flashcards.filter(c => ids.has(c.id)), 'TEXTS');
    setStudySourceId(sectionReview.sourceId);
  };

  // Review the cards of one book or chapter: the due ones, or the weakest
  // when none is due. Back to the book afterwards. By default each word is
  // asked in a sentence of the book, with a gap (cloze).
  const handleStartSourceReview = (sourceId: string, chapterId?: string, mode: StudyMode = 'cloze') => {
    const mine = cardsOfSource(occurrences, flashcards, sourceId, chapterId);
    if (mine.length === 0) {
      showToast(chapterId ? 'هنوز از این فصل کارتی نساخته‌ای.' : 'هنوز از این کتاب کارتی نساخته‌ای.');
      return;
    }
    const { cards: picked, due } = pickBookReview(mine);
    if (!due) showToast(`کارت موعدداری نمانده؛ ${fa(picked.length)} کارتِ ضعیف‌تر مرور می‌شود.`);
    setStudyMode(mode);
    setStudyDeckId(null);
    handleStartStudySession({ filter: 'all-cards', limit: clampReviewBatch(settings.reviewBatchSize) }, null, picked, 'TEXTS');
    setStudySourceId(sourceId);
  };

  // Any cards, by id (the hardest words on the stats page, or a recorded lesson's words).
  const handleReviewCards = (ids: string[], returnTo: View = 'TODAY', mode: StudyMode = 'flip') => {
    const wanted = new Set(ids);
    setStudyMode(mode);
    setStudyDeckId(null);
    return handleStartStudySession({ filter: 'all-cards', limit: Math.max(ids.length, clampReviewBatch(settings.reviewBatchSize)) }, null, flashcards.filter(c => wanted.has(c.id)), returnTo);
  };

  // A chapter's hard words, picked before reading it: saved as cards at the
  // section each was found in, then reviewed at once.
  const handlePrestudyChapter = async (chapterId: string, picks: { item: ExtractedWordCard; chunk: number }[]) => {
    if (picks.length === 0) return;
    const byChunk = new Map<number, ExtractedWordCard[]>();
    for (const { item, chunk } of picks) byChunk.set(chunk, [...(byChunk.get(chunk) || []), item]);
    const ids: string[] = [];
    let added = 0;
    for (const [chunk, items] of byChunk) {
      const result = await handleSaveReaderCards(items, chapterId, chunk, { quiet: true });
      ids.push(...result.cardIds);
      added += result.added;
    }
    const wanted = new Set(ids);
    const fresh = (await db.flashcards.bulkGet([...wanted])).filter((c): c is Flashcard => !!c && !c.isDeleted);
    showToast(added ? `${fa(added)} کارت تازه برای پیش‌مطالعه ساخته شد.` : 'این واژه‌ها کارت داشتند؛ مرورشان کن.');
    setStudyMode('flip');
    setStudyDeckId(null);
    handleStartStudySession({ filter: 'all-cards', limit: clampReviewBatch(settings.reviewBatchSize) }, null, fresh, 'TEXTS');
  };

  // Cards extracted from a library chapter in AiTextExtractorView: saved at
  // the exact section each word was met in, linked to the book's deck and
  // occurrences, then returning straight to that book/chapter page.
  const handleSaveChapterExtractedCards = async (
    chapterId: string,
    picks: { item: ExtractedWordCard; chunk: number }[],
  ) => {
    if (picks.length === 0) return;
    const chapter = await db.chapters.get(chapterId);
    const source = chapter ? await db.sources.get(chapter.sourceId) : undefined;
    if (!chapter || !source) {
      showToast('این فصل دیگر در کتابخانه نیست.');
      return;
    }
    const byChunk = new Map<number, ExtractedWordCard[]>();
    for (const { item, chunk } of picks) {
      byChunk.set(chunk, [...(byChunk.get(chunk) || []), item]);
    }
    let added = 0;
    let attached = 0;
    for (const [chunk, items] of byChunk) {
      const result = await handleSaveReaderCards(items, chapterId, chunk, { quiet: true });
      added += result.added;
      attached += result.attached;
    }
    const parts: string[] = [];
    if (added) parts.push(`${fa(added)} کارت تازه در «${source.title}» ذخیره شد`);
    if (attached) parts.push(`${fa(attached)} واژهٔ قبلی به جمله‌های این فصل وصل شد`);
    showToast(parts.join('؛ ') || 'چیزی برای ذخیره نبود.');
    const sourceChapters = chaptersOf(source.id, chapters);
    setActiveSourceId(source.id);
    setActiveChapterId(sourceChapters.length === 1 ? sourceChapters[0].id : chapterId);
    setView('TEXTS');
  };

  // Opens AiTextExtractorView pre-focused on a specific book/chapter from the library.
  const handleOpenExtractFromLibrary = (sourceId: string, chapterId?: string) => {
    setActiveSourceId(sourceId);
    if (chapterId !== undefined) setActiveChapterId(chapterId);
    openFrom('AI_EXTRACT', 'TEXTS');
    setView('AI_EXTRACT');
  };

  const handleNavigate = (newView: View) => {
    if (newView === 'STUDY') {
        setStudyDeckId(null);
        setIsStudySetupModalOpen(true);
    } else if (newView === 'LIST' && view !== 'LIST') {
        setView('DECKS');
    } else if (newView === 'TEXTS') {
        // The library tab opens the shelf.
        setActiveSourceId(null);
        setActiveChapterId(null);
        setView('TEXTS');
    } else {
        openFrom(newView);
        setView(newView);
    }
  }

  const handleRenameDeck = async (deckId: string, newName: string) => {
    const name = newName.trim();
    if (!name) return;
    const existingDeck = decks.find(d => !d.isDeleted && d.id !== deckId && d.name.trim().toLowerCase() === name.toLowerCase());
    if (existingDeck) {
        showToast('دسته‌ای با این نام هست.');
        return;
    }
    await db.decks.update(deckId, { name, updatedAt: new Date().toISOString() });
    await fetchData();
    showToast('نام دسته عوض شد.');
  };

  const handleDeleteDeck = async (deckId: string) => {
    try {
      const cardsInDeck = await db.flashcards.where('deckId').equals(deckId).toArray();
      const cardIdsToSoftDelete = cardsInDeck.map(card => card.id);
      const now = new Date().toISOString();
      await (db as any).transaction('rw', db.flashcards, db.decks, async () => {
          if (cardIdsToSoftDelete.length > 0) {
              await db.flashcards.bulkPut(markDeleted(cardsInDeck.filter(c => !c.isDeleted), now));
          }
          await db.decks.update(deckId, { isDeleted: true, updatedAt: now });
      });
      await fetchData(); 
      showToast('دسته و کارت‌هایش حذف شد.');
    } catch (error) {
        console.error("Failed to delete deck:", error);
        showToast('حذف دسته ناموفق بود.');
    }
  };

  // Cards made before signing in (or with an older version that kept them
  // only in this browser) must survive signing in.
  const hasLocalData = async () => (await db.flashcards.count()) + (await db.sources.count()) + (await db.texts.count()) > 0;

  const handleLogin = async (username: string, password: string) => {
      setAuthLoading(true);
      try {
          const res = await callProxy('auth-login', { username, password });
          const user = { username: res.username || username };
          await claimLocalData(user.username);
          signIn(user.username);
          await mergeWithCloud({ pullOnly: !(await hasLocalData()) });
          setIsLoggedIn(true);
          showToast(`خوش برگشتی، ${username}!`);
      } catch(e) {
          showToast((e as Error).message || 'ورود ناموفق بود.');
      } finally {
          setAuthLoading(false);
      }
  };

  const handleRegister = async (username: string, password: string) => {
      setAuthLoading(true);
      try {
          const res = await callProxy('auth-register', { username, password });
          const user = { username: res.username || username };
          await claimLocalData(user.username);
          signIn(user.username);
          if (await hasLocalData()) await mergeWithCloud();
          else await fetchData();
          setIsLoggedIn(true);
          showToast(`حساب ساخته شد. خوش آمدی، ${username}!`);
      } catch (e) {
          showToast((e as Error).message || 'ساختن حساب ناموفق بود.');
      } finally {
          setAuthLoading(false);
      }
  };

  // `everywhere`: every device signed in to the account is signed out too
  // (a lost phone, a shared computer).
  const handleLogout = async (everywhere = false) => {
    if(confirm(everywhere ? 'از حسابت روی همهٔ دستگاه‌ها خارج می‌شوی؟ هر دستگاه باید دوباره وارد شود.' : 'از حسابت خارج می‌شوی؟')) {
        // What changed here goes up first: if another account signs in on
        // this browser, this account's data is cleared from it.
        if (signedInUser.current) {
            await mergeWithCloud();
            const user = signedInUser.current;
            const saved = (await db.meta.get('sync'))?.value as SyncState | undefined;
            const unsent = hasUnsentChanges(await readLocal(), saved?.user === user ? saved : undefined)
                || pendingChapterTexts(await db.chapterTexts.toArray(), await db.chapters.toArray()).length > 0;
            if (unsent && !confirm('بخشی از تغییرات این مرورگر هنوز به سرور نرسیده (شاید اینترنت قطع است). اگر بعد از خروج حساب دیگری این‌جا وارد شود، این تغییرات پاک می‌شوند. باز هم خارج می‌شوی؟')) return;
        }
        // A key typed here that the server does not have yet goes up first.
        if (readSavedSettings().keysChanged?.length) {
            try {
                await syncKeys();
            } catch (e) {
                console.warn('Syncing the keys before signing out failed:', e);
            }
            if (readSavedSettings().keysChanged?.length && !confirm('کلیدی که این‌جا وارد کرده‌ای هنوز به سرور نرسیده و با خروج از این مرورگر پاک می‌شود. باز هم خارج می‌شوی؟')) return;
        }
        await callProxy('auth-logout', everywhere ? { everywhere: true } : {}).catch(e => console.error('Logout request failed:', e));
        localStorage.removeItem(LAST_USER_KEY);
        // The keys stay with the account, not in this browser.
        localStorage.setItem('appSettings', JSON.stringify(withoutKeys(readSavedSettings())));
        window.location.reload();
    }
  };


  // `ai`: 'missing-meaning' asks the AI only for a card with no Persian
  // meaning (not for a missing note, which most cards have), 'off' never.
  const handleCompleteCardDetails = async (cardId: string, options: { silent?: boolean; ai?: 'always' | 'missing-meaning' | 'off' } = {}): Promise<{
    success: boolean;
    updates: { audio: boolean; def: boolean; ex: boolean; pron: boolean; trans: boolean };
    aiError?: unknown;
  }> => {
    const cardToComplete = await db.flashcards.get(cardId);
    const updates = { audio: false, def: false, ex: false, pron: false, trans: false };
    
    if (!cardToComplete) {
        if (!options.silent) showToast('کارت پیدا نشد.');
        return { success: false, updates };
    }

    try {
        // The user's dictionaries in order. Common expressions and a free
        // translation come too (no AI needed), but only when the card lacks
        // them: each one spends the small daily translation quota.
        const needsCollocations = cardToComplete.kind !== 'grammar' && !(cardToComplete.collocations && cardToComplete.collocations.length > 0);
        let enrichment: FreeEnrichment | null = null;
        let details: DictionaryResult = { headword: cardToComplete.front, pronunciation: '', partOfSpeech: '', definitions: [], exampleSentences: [] };
        if (cardToComplete.kind !== 'grammar') {
            if (needsCollocations || !cardToComplete.back) {
                enrichment = await freeEnrich(cardToComplete.front).catch(() => null);
                if (enrichment) details = { ...details, pronunciation: enrichment.pronunciation, partOfSpeech: enrichment.partOfSpeech, definitions: enrichment.definitions, exampleSentences: enrichment.examples, audioUrl: enrichment.audioUrl };
            } else {
                details = await lookupDictionary(cardToComplete.front).catch(() => details);
            }
        }

        let audioUrl: string | undefined = cardToComplete.audioSrc;
        if (details.audioUrl && !audioUrl) {
           audioUrl = details.audioUrl;
           updates.audio = true;
        }

        let persianDetails = { back: cardToComplete.back, notes: cardToComplete.notes };
        let aiError: unknown;
        const aiMode = options.ai || 'always';
        const askAi = aiMode === 'always' ? !cardToComplete.back || !cardToComplete.notes : aiMode === 'missing-meaning' && !cardToComplete.back;
        if (askAi) {
             try {
                const ai = await generatePersianDetails(cardToComplete.front, aiRequestOptions(settings));
                persianDetails = { back: cardToComplete.back || ai.back, notes: cardToComplete.notes || ai.notes };
             } catch (e) {
                 console.error("AI Generation failed during complete, using free translation:", e);
                 aiError = e;
                 persianDetails = { back: cardToComplete.back || enrichment?.translation || '', notes: cardToComplete.notes || '' };
             }
        } else if (!cardToComplete.back) {
             persianDetails = { back: enrichment?.translation || '', notes: cardToComplete.notes || '' };
        }
        if (persianDetails.back && persianDetails.back !== cardToComplete.back) updates.trans = true;

        if (!cardToComplete.pronunciation && details.pronunciation) updates.pron = true;
        if ((!cardToComplete.definition || cardToComplete.definition.length === 0) && details.definitions.length > 0) updates.def = true;
        if ((!cardToComplete.exampleSentenceTarget || cardToComplete.exampleSentenceTarget.length === 0) && details.exampleSentences.length > 0) updates.ex = true;

        const found: Partial<Flashcard> = {
            pronunciation: standardPronunciation(details.pronunciation),
            partOfSpeech: standardPartOfSpeech(details.partOfSpeech),
            definition: details.definitions,
            exampleSentenceTarget: details.exampleSentences,
            audioSrc: audioUrl,
            back: tidyMeaning(persianDetails.back || ''),
            notes: persianDetails.notes,
            ...(needsCollocations && enrichment?.collocations.length ? { collocations: enrichment.collocations } : {}),
        };

        // The lookups above take seconds: the card is read again and only
        // its still-empty parts are filled, so a review made meanwhile (or
        // during "auto-fix all") keeps its new schedule.
        const updatedCard = await db.transaction('rw', db.flashcards, async () => {
            const stored = await db.flashcards.get(cardId);
            if (!stored || stored.isDeleted) return null;
            const { card, filled } = fillEmptyFields(stored, found);
            if (filled.length === 0) return stored;
            const next = { ...card, updatedAt: new Date().toISOString() };
            await db.flashcards.put(next);
            return next;
        });
        if (!updatedCard) return { success: false, updates, aiError };

        setFlashcards(prev => prev.map(c => c.id === updatedCard.id ? updatedCard : c));

        if (!options.silent) showToast(`کارت «${cardToComplete.front}» کامل شد.`);
        return { success: true, updates, aiError };

    } catch (error) {
        console.error("Failed to complete card details:", error);
        if (!options.silent) showToast(`کامل کردن «${cardToComplete.front}» ناموفق بود.`);
        return { success: false, updates };
    }
  };

  // "Complete all": cards with an empty part the dictionaries fill, or with
  // no meaning. A missing note alone no longer counts (most cards have
  // none, so every run asked the AI once per card), the AI is asked only for
  // a missing meaning, and a card tried in the last month is not tried again
  // (this device keeps the list). A wrong or missing key stops the AI for
  // the rest of the run instead of failing once per card.
  const handleAutoFixCards = async () => {
    cancelAutoFixRef.current = false;
    const tried = readAutoFixTried();
    const incompleteCards = flashcards.filter(c =>
        !c.isDeleted && c.kind !== 'grammar' && !tried.has(c.id) && (
            !c.audioSrc ||
            !c.definition || c.definition.length === 0 ||
            !c.exampleSentenceTarget || c.exampleSentenceTarget.length === 0 ||
            !c.pronunciation ||
            !c.back
        )
    );

    if (incompleteCards.length === 0) {
        showToast(tried.size > 0 ? 'کارت تازه‌ای برای کامل کردن نیست (کارت‌هایی که این ماه امتحان شدند دوباره امتحان نمی‌شوند).' : 'همهٔ کارت‌ها کامل‌اند.');
        return;
    }
    if (!confirm(`${fa(incompleteCards.length)} کارت جای خالی دارند. فقط جاهای خالی پر می‌شوند و هر چه کارت دارد، حتی چیزی که دستی نوشته‌ای، دست نمی‌خورد.\n\nتلفظ، تعریف، مثال، صدا و ترکیب‌ها از دیکشنری‌های رایگان (به ترتیب تنظیمات) می‌آیند. هوش مصنوعی فقط برای کارتی که معنی فارسی ندارد پرسیده می‌شود؛ اگر جواب ندهد، معنی از ترجمهٔ رایگان.\n\nشروع شود؟`)) return;

    setAutoFixProgress({ current: 0, total: incompleteCards.length });

    const stats: AutoFixStats = {
        totalChecked: incompleteCards.length,
        totalUpdated: 0,
        audioAdded: 0,
        definitionsAdded: 0,
        examplesAdded: 0,
        pronunciationsAdded: 0,
        translationsAdded: 0,
    };

    let aiStopped = false;
    for (let i = 0; i < incompleteCards.length; i++) {
        if (cancelAutoFixRef.current) {
            break;
        }
        const card = incompleteCards[i];
        const result = await handleCompleteCardDetails(card.id, { silent: true, ai: aiStopped ? 'off' : 'missing-meaning' });
        if (result.aiError && isPermanentAiError(result.aiError)) aiStopped = true;
        tried.set(card.id, Date.now());
        
        if (result.success) {
            const u = result.updates;
            if (u.audio || u.def || u.ex || u.pron || u.trans) {
                stats.totalUpdated++;
                if (u.audio) stats.audioAdded++;
                if (u.def) stats.definitionsAdded++;
                if (u.ex) stats.examplesAdded++;
                if (u.pron) stats.pronunciationsAdded++;
                if (u.trans) stats.translationsAdded++;
            }
        }
        setAutoFixProgress({ current: i + 1, total: incompleteCards.length });
    }

    writeAutoFixTried(tried);
    setAutoFixProgress(null);
    if (aiStopped) showToast('هوش مصنوعی جواب نداد (کلید را در تنظیمات بررسی کن)؛ بقیهٔ کارت‌ها بی آن کامل شدند.');
    // Set report to trigger modal
    if (!cancelAutoFixRef.current) {
        setAutoFixReport(stats);
    } else {
        showToast('کامل کردن خودکار متوقف شد.');
    }
  };

  const handleStopAutoFix = () => {
      cancelAutoFixRef.current = true;
  };

  const handleStopFillExtras = () => {
      cancelExtrasRef.current = true;
  };

  // Synonyms, a common mistake, register, word family and root for cards
  // that lack them, a few per AI request. Each batch is saved as it comes.
  const fillCardExtras = async (cards: Flashcard[], options: { silent?: boolean } = {}): Promise<number> => {
    const todo = cards.filter(lacksExtras);
    let filled = 0;
    for (let i = 0; i < todo.length; i += EXTRAS_BATCH) {
      if (cancelExtrasRef.current) break;
      const batch = todo.slice(i, i + EXTRAS_BATCH);
      try {
        const { extras } = await extrasForCards(batch, aiRequestOptions(settings));
        const now = new Date();
        const stored = (await db.flashcards.bulkGet(batch.map(c => c.id))) as (Flashcard | undefined)[];
        const next = stored.map((c, n) => (c && !c.isDeleted ? withExtras(c, extras[n], now) : null)).filter((c): c is Flashcard => !!c);
        await db.flashcards.bulkPut(next);
        const byId = new Map(next.map(c => [c.id, c] as [string, Flashcard]));
        setFlashcards(prev => prev.map(c => byId.get(c.id) || c));
        filled += extras.filter(e => e && hasExtras(e)).length;
      } catch (error) {
        console.error('Filling card extras failed:', error);
        if (!options.silent) showToast(`پر کردن بخش‌های تازه نیمه‌کاره ماند: ${(error as Error).message || 'هوش مصنوعی جواب نداد'}`);
        // A wrong key or model fails the same way for every batch.
        if (isPermanentAiError(error) || !options.silent) break;
      }
      if (!options.silent) setExtrasProgress({ current: Math.min(i + EXTRAS_BATCH, todo.length), total: todo.length });
    }
    return filled;
  };

  const handleFillExtras = async (cards: Flashcard[]) => {
    const todo = cards.filter(lacksExtras);
    if (todo.length === 0) {
      showToast('همهٔ کارت‌ها این بخش‌ها را دارند.');
      return;
    }
    cancelExtrasRef.current = false;
    setExtrasProgress({ current: 0, total: todo.length });
    const filled = await fillCardExtras(todo);
    setExtrasProgress(null);
    showToast(filled ? `${fa(filled)} کارت هم‌معنی، خانوادهٔ واژه و نکته‌های تازه گرفت.` : 'چیزی اضافه نشد.');
  };

  // The changes picked after improving cards with an AI, over what the
  // database holds now.
  const handleApplyImprovements = async (picks: ImprovementPick[]) => {
    if (picks.length === 0) return;
    const now = new Date().toISOString();
    const stored = (await db.flashcards.bulkGet(picks.map(p => p.id))) as (Flashcard | undefined)[];
    const next: Flashcard[] = [];
    picks.forEach((p, i) => {
      const card = stored[i];
      if (!card || card.isDeleted) return;
      // "Empty parts only": a part filled since the run began (another
      // device, an edit) is left as it is.
      let fields = p.onlyEmpty ? p.fields.filter(f => { const v = (card as any)[f]; return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0); }) : p.fields;
      // Translations were made for the sentences the card had then.
      const sentences = (c: Flashcard) => examplesOf(c).map(e => e.text).join('\n');
      if (sentences(card) !== sentences(p.improvement.card)) fields = fields.filter(f => f !== 'exampleMeanings');
      if (fields.length === 0) return;
      const changed = standardCard(applyProposal(card, p.improvement.proposal, fields));
      const extras = fields.some(f => (EXTRA_FIELDS as readonly string[]).includes(f));
      next.push({ ...changed, ...(extras ? { extrasAt: now } : {}), updatedAt: now });
    });
    await db.flashcards.bulkPut(next);
    const byId = new Map(next.map(c => [c.id, c] as [string, Flashcard]));
    setFlashcards(prev => prev.map(c => byId.get(c.id) || c));
    showToast(`${fa(next.length)} کارت بهبود پیدا کرد.`);
  };

  // Old cards brought to the standard form (services/cardFields), after the
  // user saw the report. `picks`: the part of speech chosen for cards whose
  // own was not clear. An edit waiting on another device could be older than
  // this change and lose to it, so the account is synced first; and a backup
  // file is saved before anything changes.
  const handleStandardizeCards = async (picks: Map<string, PartOfSpeech>): Promise<boolean> => {
    if (signedInUser.current) {
      const started = Date.now();
      await mergeWithCloud();
      if (lastSyncAt.current < started) {
        showToast('اول باید همگام‌سازی انجام شود. اتصال را نگاه کن و چند لحظه بعد دوباره بزن.');
        return false;
      }
    }
    if (!(await handleExportBackup())) return false;
    try {
      const now = new Date().toISOString();
      const count = await db.transaction('rw', db.flashcards, async () => {
        const changed: Flashcard[] = [];
        for (const card of await db.flashcards.toArray()) {
          if (card.isDeleted) continue;
          const pick = picks.get(card.id);
          const next = standardCard(pick && !parsePartOfSpeech(card.partOfSpeech) ? { ...card, partOfSpeech: pick } : card);
          if (next !== card) changed.push({ ...next, updatedAt: now });
        }
        await db.flashcards.bulkPut(changed);
        return changed.length;
      });
      await fetchData();
      showToast(`${fa(count)} کارت یکدست شد. پشتیبان قبل از تغییر هم ذخیره شد.`);
      return true;
    } catch (error) {
      console.error('Standardizing cards failed:', error);
      showToast('یکدست کردن کارت‌ها ناموفق بود؛ چیزی عوض نشد.');
      return false;
    }
  };

  // A card whose content changed outside the form (a stubborn card's new
  // memory aid). The schedule in the database stays as it is.
  const handleSaveCardContent = async (card: Flashcard): Promise<Flashcard> => {
    const stored = (await db.flashcards.get(card.id)) || card;
    // Only what the aid changes: anything filled since the session began stays.
    const next: Flashcard = { ...stored, notes: card.notes, exampleSentenceTarget: card.exampleSentenceTarget, exampleMeanings: card.exampleMeanings, leechHelpLapses: card.leechHelpLapses, updatedAt: new Date().toISOString() };
    await db.flashcards.put(next);
    setFlashcards(prev => prev.map(c => (c.id === next.id ? next : c)));
    return next;
  };
  
  const handleCloseAutoFixReport = () => {
      setAutoFixReport(null);
  }

  return {
      // State
      flashcards, decks, view, editingCard, toastMessage, isLoggedIn, currentUser, authLoading, appLoading,
      syncStatus, lastSyncTimestamp, lastSyncErrorText, pendingQuizCardIds,
      studyDeckId, studyCards, studySessionId, isStudySetupModalOpen, studyMode, studySourceId, studyLogs, dbStatus, apiStatus,
      sources, chapters, occurrences, activeSourceId, activeChapterId, activeChunk, knownWords, speechAttempts, handleSaveSpeechAttempt, notes, handleSaveNote, sectionReview,
      freeDictApiStatus, mwDictApiStatus, settings, userProfile,
      openFrom, backTo, autoFixProgress, autoFixReport, extrasProgress,
      overlayEdit, openCardEditor, closeCardEditor, saveOverlayEdit,
      // Handlers
      setView, showToast, handleSync, recheckHealth, handleStartHardQuiz, clearPendingQuiz: () => setPendingQuizCardIds(null),
      handleAddCard, handleEditCard, handleDeleteCard, handleDeleteCards, handleSaveCard,
      handleSaveProfile, handleBulkSaveCards, handleSessionEnd, handleExportCSV, handleImportCSV, handleExportBackup, handleRestoreBackup, handleQuizMiss, practice, handleSavePractice,
      handleResetApp, handleDeleteAllCards, handleStudyDeck, handleStartStudySession, setIsStudySetupModalOpen,
      handleNavigate, handleRenameDeck, handleDeleteDeck, handleLogin, handleRegister, handleLogout,
      updateSettings, handleCompleteCardDetails,
      handleAutoFixCards, handleStopAutoFix, handleCloseAutoFixReport, handleSaveExtractedCards,
      startQuickReview, openStudySetup, setStudyMode, handleAddSource, handleOpenSource, handleOpenChapter, handleOpenChunk,
      handleDeleteSource, handleCompleteChunk, handleReadAgain, handleCardLookedUp, handleReadingTime, loadChapterText, handleEditChunk, handleSaveReaderCards,
      handleMarkKnown, handleUnmarkKnown, handleStartSectionReview, dismissSectionReview: () => setSectionReview(null),
      handleCheckCards, handleStartSourceReview, handleReviewCards, handlePrestudyChapter,
      handleSaveChapterExtractedCards, handleOpenExtractFromLibrary,
      handleFillExtras, handleStopFillExtras, handleSaveCardContent, handleApplyImprovements, handleStandardizeCards,
      handleDeleteNote, handleSaveDriveCard, handleOpenBookChunkById, handleStartCustomStudy, handleSaveAudioPosition,
      themeExercises, handleSaveThemeExercise, handleDeleteThemeExercise,
      studyLessons, handleSaveStudyLesson, handleDeleteStudyLesson,
      podcastEpisodes, handleSavePodcastEpisode, handleDeletePodcastEpisode, handleSavePodcastPosition, handleHeardCards,
      pendingLessonDuration, clearPendingLessonDuration: () => setPendingLessonDuration(null), handleOpenLessonDuration,
      handleCreateTheme, handleRenameTheme, handleDeleteTheme, handleUpdateThemeMembers, handleApplyBatchThemes,
  };
};