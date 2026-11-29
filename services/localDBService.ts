import Dexie, { type Table } from 'dexie';
import type { PodcastEpisode } from './podcast';
import { Flashcard, Deck, StudyLog, UserProfile, UserAchievement, TextDoc, Source, Chapter, ChapterText, Occurrence, KnownWord, SpeechAttempt, PracticeAnswer, SavedThemeExercise, SavedStudyLesson, TextNote } from '../types';

// Small values this browser keeps for itself, such as how far it has synced.
export interface MetaRow {
  key: string;
  value: any;
}

// A word looked up in the free dictionaries, kept so a second tap is instant
// and works offline (services/lookupCache).
export interface LookupRow {
  term: string;
  value: any;
  until: number; // ms; asked again after this
}

// One request to an outside service, for the usage page (services/usageLog).
// Kept on this device for 30 days, never synced.
export interface UsageRow {
  id?: number;
  day: string; // YYYY-MM-DD on this device's calendar
  at: string; // ISO
  service: string; // "Gemini", "Groq", "dictionary", "translation"
  task: string; // what it was for: "extract", "sense", "grammar"…
  ok: boolean;
  status?: number;
  error?: string;
  chars?: number; // characters sent for translation (the free daily quota counts them)
  model?: string; // the AI model asked
  tokensIn?: number; // tokens the AI read (the prompt)
  tokensOut?: number; // tokens it wrote, thinking included
  cost?: number; // dollars, when the service says (OpenRouter)
}

export class LinguaCardsDB extends Dexie {
  flashcards!: Table<Flashcard>; 
  decks!: Table<Deck>;
  studyHistory!: Table<StudyLog>;
  userProfile!: Table<UserProfile>;
  userAchievements!: Table<UserAchievement>;
  texts!: Table<TextDoc>;
  sources!: Table<Source>;
  chapters!: Table<Chapter>;
  chapterTexts!: Table<ChapterText>;
  occurrences!: Table<Occurrence>;
  meta!: Table<MetaRow>;
  knownWords!: Table<KnownWord>;
  lookups!: Table<LookupRow>;
  usage!: Table<UsageRow>;
  speechAttempts!: Table<SpeechAttempt>;
  notes!: Table<TextNote>;
  practice!: Table<PracticeAnswer>;
  themeExercises!: Table<SavedThemeExercise>;
  studyLessons!: Table<SavedStudyLesson>;
  // Word podcast episodes (services/podcast): kept on this device only, like
  // their sound; not synced.
  podcastEpisodes!: Table<PodcastEpisode>;

  constructor() {
    super('LinguaCardsDB');
    
    // Version 1 Schema (Original)
    (this as any).version(1).stores({
      flashcards: 'id, deckId, front, back, dueDate',
      decks: 'id, name',
    });
    
    // Version 2 Schema (Adds studyHistory)
    (this as any).version(2).stores({
      flashcards: 'id, deckId, front, back, dueDate',
      decks: 'id, name',
      studyHistory: '++id, cardId, date'
    }).upgrade((tx: any) => {
      console.log("Upgrading database to version 2, adding studyHistory table.");
    });

    // Version 3 Schema (Adds userProfile for gamification)
    (this as any).version(3).stores({
      flashcards: 'id, deckId, front, back, dueDate',
      decks: 'id, name',
      studyHistory: '++id, cardId, date',
      userProfile: 'id' // 'id' will always be 1 for the single user profile
    }).upgrade((tx: any) => {
       console.log("Upgrading database to version 3, adding userProfile table.");
       return tx.table('userProfile').add({ id: 1, xp: 0, level: 1, lastStreakCheck: '' });
    });
    
    // Version 4 Schema (Adds userAchievements for gamification)
    (this as any).version(4).stores({
      flashcards: 'id, deckId, front, back, dueDate',
      decks: 'id, name',
      studyHistory: '++id, cardId, date',
      userProfile: 'id',
      userAchievements: '&achievementId'
    }).upgrade((tx: any) => {
      console.log("Upgrading database to version 4, adding userAchievements table.");
    });

    // Version 5 Schema (Adds profile fields to userProfile)
    (this as any).version(5).stores({
        flashcards: 'id, deckId, front, back, dueDate',
        decks: 'id, name',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
    }).upgrade((tx: any) => {
        console.log("Upgrading database to version 5, adding profile fields to userProfile table.");
        return tx.table('userProfile').toCollection().modify((profile: any) => {
            profile.firstName = '';
            profile.lastName = '';
            profile.bio = '';
        });
    });

    // Version 6: Add profileLastUpdated timestamp for smarter syncing
    (this as any).version(6).stores({
        flashcards: 'id, deckId, front, back, dueDate',
        decks: 'id, name',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
    }).upgrade((tx: any) => {
        console.log("Upgrading database to version 6, adding profileLastUpdated to userProfile.");
        return tx.table('userProfile').toCollection().modify((profile: any) => {
            if (!profile.profileLastUpdated) {
                profile.profileLastUpdated = new Date(0).toISOString(); // Set to epoch if it doesn't exist
            }
        });
    });

    // Version 7: Add daily goals to userProfile for gamification
    (this as any).version(7).stores({
        flashcards: 'id, deckId, front, back, dueDate',
        decks: 'id, name',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
    }).upgrade((tx: any) => {
        console.log("Upgrading database to version 7, adding dailyGoals to userProfile.");
        return tx.table('userProfile').toCollection().modify((profile: any) => {
            if (!profile.dailyGoals) {
                profile.dailyGoals = {
                    date: '1970-01-01', // old date to trigger refresh
                    goals: [],
                    allCompleteAwarded: false
                };
            }
        });
    });

    // Version 8: Add index for isDeleted for performance
    (this as any).version(8).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted',
        decks: 'id, name',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId'
    });

    // Version 9: Add createdAt for better sorting and index it.
    (this as any).version(9).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId'
    }).upgrade((tx: any) => {
        console.log("Upgrading database to version 9, adding createdAt to flashcards and isDeleted to decks.");
        // Add createdAt to existing cards using their ID (which is a timestamp) as a fallback.
        return tx.table('flashcards').toCollection().modify((card: any) => {
            if (!card.createdAt) {
                // Old ids start with a timestamp; anything else gets today,
                // since an invalid date would throw and stop the database opening.
                const timestamp = parseInt(String(card.id).split('-')[0], 10);
                const made = new Date(timestamp);
                card.createdAt = (Number.isNaN(made.getTime()) ? new Date() : made).toISOString();
            }
        });
    });

    // Version 10: Add updatedAt for reliable data sync.
    (this as any).version(10).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId'
    }).upgrade((tx: any) => {
        console.log("Upgrading database to version 10, adding updatedAt to flashcards for sync.");
        return tx.table('flashcards').toCollection().modify((card: any) => {
            if (!card.updatedAt) {
                card.updatedAt = card.createdAt; // Set initial value to createdAt
            }
        });
    });

    // Version 11: Texts read section by section on the reading path.
    (this as any).version(11).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted'
    });

    // Version 12: the library. Books, articles and texts with chapters; a
    // chapter's text is kept apart from its progress; occurrences say where a
    // card's term was met. Old texts move over at start-up (services/library).
    (this as any).version(12).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key'
    });

    // Version 13: reading mode. Words the user already knows (synced), and
    // dictionary lookups kept on this device.
    (this as any).version(13).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term'
    });

    // Version 14: requests to the AI services and dictionaries, for the usage page.
    (this as any).version(14).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day'
    });

    // Version 15: tries in pronunciation practice, with the AI's feedback (synced).
    (this as any).version(15).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day',
        speechAttempts: 'id, cardId, createdAt'
    });

    // Version 16: the reader's notes and kept translations on a book (synced).
    (this as any).version(16).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day',
        speechAttempts: 'id, cardId, createdAt',
        notes: 'id, sourceId, chapterId, updatedAt'
    });

    // Version 17: answers of the quiz and of listening practice (synced).
    (this as any).version(17).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day',
        speechAttempts: 'id, cardId, createdAt',
        notes: 'id, sourceId, chapterId, updatedAt',
        practice: 'id, cardId, day, updatedAt'
    });

    // Version 18: saved AI micro-stories and contrastive drills per thematic bundle (synced).
    (this as any).version(18).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day',
        speechAttempts: 'id, cardId, createdAt',
        notes: 'id, sourceId, chapterId, updatedAt',
        practice: 'id, cardId, day, updatedAt',
        themeExercises: 'id, themeName, kind, updatedAt'
    });

    // Version 19: structured timed daily study lessons (30/45/60 min) recorded per day (synced).
    (this as any).version(19).stores({
        flashcards: 'id, deckId, front, back, dueDate, isDeleted, createdAt, updatedAt',
        decks: 'id, name, isDeleted',
        studyHistory: '++id, cardId, date',
        userProfile: 'id, firstName, lastName, bio',
        userAchievements: '&achievementId',
        texts: 'id, updatedAt, isDeleted',
        sources: 'id, updatedAt',
        chapters: 'id, sourceId, updatedAt',
        chapterTexts: 'id, sourceId',
        occurrences: 'id, cardId, sourceId, chapterId',
        meta: 'key',
        knownWords: 'id, term, updatedAt',
        lookups: 'term',
        usage: '++id, day',
        speechAttempts: 'id, cardId, createdAt',
        notes: 'id, sourceId, chapterId, updatedAt',
        practice: 'id, cardId, day, updatedAt',
        themeExercises: 'id, themeName, kind, updatedAt',
        studyLessons: 'id, day, status, updatedAt'
    });
    // The word podcast's episodes; every other table stays as it is.
    (this as any).version(20).stores({
        podcastEpisodes: 'id, createdAt'
    });
  }
}

export const db = new LinguaCardsDB();

// Last resort when this browser's database will not open: delete it and start
// again. Whatever is on the server comes back at the next sync; anything never
// synced is lost, so the caller asks first.
export const resetLocalDatabase = async (): Promise<void> => {
  db.close();
  await Dexie.delete('LinguaCardsDB');
  window.location.reload();
};

// A default deck and user profile, as a new database starts with.
const seedDefaults = async () => {
  await db.decks.put({ id: 'default', name: 'Default Deck' });
  await db.userProfile.put({
      id: 1,
      firstName: '',
      lastName: '',
      bio: '',
      profileLastUpdated: new Date().toISOString(),
  });
};

// Pre-populate with a default deck and user profile if none exist
(db as any).on('populate', seedDefaults);

// Everything one account keeps in this browser, removed when another account
// signs in here. Dictionary lookups are not anyone's and stay.
export const clearAccountData = async (): Promise<void> => {
  const tables = (db as any).tables.filter((t: any) => t.name !== 'lookups');
  await (db as any).transaction('rw', tables, async () => {
    for (const table of tables) await table.clear();
    await seedDefaults();
  });
};