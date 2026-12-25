export interface Deck {
  id: string;
  name: string;
  isDeleted?: boolean;
  updatedAt?: string; // ISO; the newest rename or delete wins across devices
}

export type PerformanceRating = 'AGAIN' | 'HARD' | 'GOOD' | 'EASY';

export interface StudyLog {
  id?: number; // auto-incremented primary key, local to one device
  uid?: string; // the same on every device; older logs have none
  cardId: string;
  date: string; // YYYY-MM-DD of the review, on the device's calendar
  rating: PerformanceRating;
  // Where it was rated and when (older logs have neither). Only reviews are
  // logged here; a quiz's or a drill's answers are PracticeAnswer rows.
  source?: 'review' | 'lesson' | 'telegram';
  at?: string;
}

export interface UserProfile {
  id: number; // primary key, always 1 for the single user
  firstName?: string;
  lastName?: string;
  bio?: string;
  profileLastUpdated?: string; // ISO string for timestamp
  // Points, levels, daily goals and streak freezes were removed in 7.9.0.
  // Profiles saved before still carry them (xp, level, lastStreakCheck,
  // dailyGoals, streakFreezesEarned, frozenDates); they are kept as they are
  // and no longer read.
  [legacy: string]: unknown;
}

// Badges earned before 7.9.0: still synced with the account, no longer shown.
export interface UserAchievement {
  achievementId: string;
  dateEarned: string; // ISO string
}


// What a card teaches: a single word, a phrasal verb or other multi-word
// phrase, a collocation ("make a decision"), an idiom ("spill the beans"), a
// fixed expression ("no wonder"), slang, or a grammar structure.
// 'phrase' is a phrasal or other multi-word verb; a term of several words
// that is none of the others ("civil war", "in advance") is 'multiword'.
export type CardKind = 'word' | 'phrase' | 'multiword' | 'collocation' | 'idiom' | 'expression' | 'slang' | 'grammar';

// What is stored in `partOfSpeech` (services/cardFields). The field itself is
// a string: old cards may still hold another spelling, or several.
export type PartOfSpeech = 'noun' | 'verb' | 'adjective' | 'adverb' | 'pronoun' | 'preposition' | 'conjunction' | 'determiner' | 'interjection';
export type Countability = 'countable' | 'uncountable' | 'both';

// A term's style (services/cardStyle).
export type Formality = 'formal' | 'neutral' | 'informal' | 'slang';
export type Variety = 'british' | 'american' | 'both';
export type Frequency = 'high' | 'medium' | 'low';

// Another common expression the term appears in, e.g. "make a decision".
export interface Collocation {
  phrase: string;
  meaning?: string; // Persian meaning of the whole expression
}

// A word close in meaning, with what sets the two apart (Persian).
export interface Synonym {
  word: string;
  note?: string; // "large is more formal; big is everyday"
}

// Another word of the same family: decide, decision, decisive, indecisive.
export interface WordFamilyMember {
  word: string;
  partOfSpeech?: string;
  meaning?: string; // Persian
}

// The extra sections of a card (services/cardExtras).
export interface CardExtras {
  synonyms?: Synonym[];
  usage?: string[]; // English patterns it is used in: "depend on sth", "avoid doing sth"
  countability?: Countability; // nouns only
  commonMistake?: string; // Persian: a mistake Persian speakers often make with the term
  formality?: Formality;
  variety?: Variety; // where it is said
  frequency?: Frequency; // how common it is
  register?: string; // Persian: what the three above do not say of its style («بیشتر نوشتاری»)
  wordFamily?: WordFamilyMember[];
  wordRoot?: string; // Persian: its root, prefix and suffix
  reference?: string; // Persian: the historical, literary or cultural reference the term or its sentence makes
  extrasAt?: string; // ISO: when an AI was last asked for these
}

// Who filled in a card: an AI (with provider and model), the free
// dictionaries, the user by hand, or a CSV import. Cards made before this was
// recorded have no origin.
export interface CardOrigin {
  by: 'ai' | 'dictionary' | 'manual' | 'import' | 'rules'; // rules: the app's own grammar rules
  provider?: string; // "Gemini", "Groq", "OpenRouter"…
  model?: string;
  at?: string; // ISO
}

export interface Flashcard extends CardExtras {
  id: string;
  deckId: string;
  front: string; // Target Language (English)
  back: string; // Native Language (Persian)
  pronunciation?: string;
  partOfSpeech?: string;
  definition?: string[];
  exampleSentenceTarget?: string[];
  exampleMeanings?: string[]; // Persian, one per example in the same order, '' where unknown (services/examples)
  notes?: string;
  themes?: string[]; // Thematic bundles this card belongs to, independent of deckId (services/wordThemes)
  kind?: CardKind;
  sourceSentence?: string; // The exact sentence of the source text the term came from
  collocations?: Collocation[];
  grammarPattern?: string; // Grammar cards: the structure, e.g. "had + past participle"
  practicePrompt?: string; // Grammar cards: a sentence-building exercise
  grammarId?: string; // Grammar cards: the app's rule for the structure (services/grammarPatterns), when known
  level?: CefrLevel; // how advanced the term is, from its frequency or the AI
  origin?: CardOrigin;
  notInDictionary?: boolean; // the free dictionaries did not know the term when the card was made
  checkedAt?: string; // ISO: the user (or an AI check they accepted) confirmed the card is right
  isDeleted?: boolean;
  createdAt: string; // ISO string
  updatedAt?: string; // ISO string for timestamp-based sync

  // Field for audio
  audioSrc?: string; // URL of the audio file

  // Fields for Spaced Repetition System (SRS)
  repetition: number;
  easinessFactor: number;
  interval: number;
  dueDate: string; // ISO string

  // FSRS memory state; absent on cards not yet reviewed with FSRS
  stability?: number; // days until recall probability falls to 90%
  difficulty?: number; // 1 (easy) to 10 (hard)
  lastReviewed?: string; // ISO timestamp
  lapses?: number; // times forgotten after being learned
  leechHelpLapses?: number; // the lapses when a fresh memory aid was last made for it (services/cardExtras)

  // When each part last changed, for merging two devices' copies (services/cardSchedule)
  contentAt?: string; // ISO: the content, when a schedule change came after it
  ratedAt?: string; // ISO: the memory state (a rating or its undo)
  scheduledAt?: string; // ISO: the due date
}

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

// The AI services the app can use. They are tried in the order of
// Settings.aiProviders: when one fails (no quota left, a wrong key), the next.
export type AiProviderId = 'gemini' | 'anthropic' | 'groq' | 'openrouter' | 'deepseek' | 'ollama' | 'custom';

export interface AiProviderSetting {
  id: AiProviderId;
  enabled: boolean;
  model?: string;
  baseUrl?: string; // 'custom' (and a non-default Ollama address)
}

// A dictionary in the order they are tried (services/dictionaryCatalog).
export interface DictionaryEntrySetting {
  id: import('./services/dictionaryCatalog').DictionaryId;
  enabled: boolean;
}

export interface Settings {
    theme: 'light' | 'dark' | 'system';
    dictionaries?: DictionaryEntrySetting[]; // the order they are tried in
    dictKeys?: Partial<Record<import('./services/dictionaryCatalog').DictionaryKeyId, string>>; // kept with the account, encrypted (services/keySync)
    extractKinds?: CardKind[]; // what extraction looks for in a text; all when unset
    bulkAddConcurrency?: number;
    bulkAddAiTimeout?: number;
    bulkAddDictTimeout?: number;
    aiProvider?: 'gemini' | 'openai-compatible';
    aiBaseUrl?: string;
    customApiKey?: string;
    aiModel?: string;
    aiProviders?: AiProviderSetting[]; // the order they are tried in; replaces aiProvider/aiBaseUrl/aiModel
    aiKeys?: Partial<Record<AiProviderId, string>>; // kept with the account, encrypted (services/keySync); replaces customApiKey
    keysChanged?: import('./services/keySync').KeyId[]; // keys typed or removed here that the server does not have yet
    userLevel?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'IELTS' | 'TOEFL';
    extractionSource?: 'ai' | 'free';
    preReadAuto?: boolean; // the reader shows a section's hard words before it
    showGrammar?: boolean; // the reader underlines grammar structures (off by default since 7.18.0: the marks crowded the page)
    readAloudVoice?: 'device' | 'ai'; // reading aloud with the device's voice (default) or an AI voice
    aiSpeechProvider?: 'gemini' | 'openrouter'; // the service that makes the AI voice (Gemini by default)
    aiSpeechVoice?: string; // the AI voice (a Gemini voice name)
    aiSpeechModel?: string; // the Gemini text-to-speech model
    orSpeechModel?: string; // the OpenRouter speech model
    orSpeechVoice?: string; // its voice; unset: the model's own default
    newCardsPerDay?: number; // new cards started per day in the day's review (services/dailyQueue; unset: 15, 0: no cap)
    reviewBatchSize?: number; // bounded word count per review session (services/dailyQueue; 10, 15, 20, 30; default 20)
    readerFontSize?: number; // the reader's type size, step 0-4 (READER_FONT_SIZES)
    pronunciationService?: 'auto' | 'gemini' | 'openrouter'; // who listens in pronunciation practice; auto: Gemini, then OpenRouter
    orAudioModel?: string; // the OpenRouter model that listens (one that takes audio)
    readerGloss?: 'off' | 'new' | 'learning'; // a word's meaning from its card above it in the text, while the card is new (default) or still being learned
    openBookOnStart?: boolean; // the app opens on the page of the book being read
    savedThemes?: string[]; // custom thematic bundle names kept even when empty (services/wordThemes)
    driveVoice?: 'device' | 'ai'; // voice used in hands-free driving mode
    driveRate?: number; // speech speed in driving mode (0.85, 1, 1.15)
    drivePauseSeconds?: number; // silent thinking pause in audio flashcard loop (3, 5, 7)
    driveFlaggedCardIds?: string[]; // cards flagged during driving for post-drive review
    podcastScenario?: 'story' | 'dialogue' | 'coach' | 'book'; // how the word podcast is told (services/podcast)
    podcastMinutes?: 15 | 20; // the length of a podcast episode
    podcastPersian?: boolean; // the card's Persian meaning after each word in the podcast (English only when off)
    updatedAt?: string; // when settings last changed
    fieldsAt?: Record<string, string>; // when each setting last changed: across devices each field's newest wins (services/settingsSync)
}

// A book, an article or a pasted text in the library. Its words go to one
// deck (by id, so renaming the deck keeps the link).
export type SourceKind = 'book' | 'article' | 'text';

// One day of reading a book: active minutes, words and sections finished.
export interface ReadingDay { ms: number; words: number; sections: number }

export interface AudioPosition {
  chapterId: string;
  chunk: number; // section index within the chapter
  pieceIndex?: number; // piece/sentence index within the section
  updatedAt: string;
}

export interface Source {
  id: string;
  kind: SourceKind;
  title: string;
  author?: string;
  url?: string; // where an article came from
  deckId: string;
  position?: { chapterId: string; chunk: number; at?: string }; // where reading stopped; `at` (when) lets it merge on its own
  audioPosition?: AudioPosition; // where audiobook listening stopped (services/drivingMode)
  reading?: Record<string, ReadingDay>; // active reading time per local day (services/readingTime)
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// A chapter of a source. Its text lives apart (ChapterText): it never changes,
// so it is uploaded once instead of travelling with every sync.
export interface Chapter {
  id: string;
  sourceId: string;
  order: number; // 1, 2, 3… within the source
  title: string;
  chunkCount: number; // sections of at most 300 words
  wordCount: number;
  completed: number[]; // indexes of finished sections
  textEditedAt?: string; // when the reader last edited its text: devices with an older copy fetch it again
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

export interface ChapterText {
  id: string; // the chapter's id
  sourceId: string;
  chunks: string[];
  uploaded?: boolean; // this device: the server has a copy
  editedAt?: string; // the edit this copy holds (Chapter.textEditedAt)
}

// How a carded word went in one section (services/meetings): 0 its meaning
// was looked at, 1 read without looking, 2 the section was listened to.
export type Meeting = 0 | 1 | 2;

// Where a card's term was met: one row per card and chapter.
export interface Occurrence {
  id: string; // `${cardId}@${chapterId}`
  cardId: string;
  sourceId: string;
  chapterId: string;
  chunk: number; // section index within the chapter
  sentence?: string;
  met?: Record<string, Meeting>; // the book's sections read with the word in them, by "chapter order.section"
  recent?: { sentence: string; at: string }; // the newest other sentence it was met in
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// The reader's own note on a passage of a book: a comment, or a Persian
// translation kept for it. It points at the section's words, and keeps the
// words themselves, so it is found again after the text is edited.
export interface TextNote {
  id: string;
  sourceId: string;
  chapterId: string;
  chunk: number; // section within the chapter
  kind: 'comment' | 'translation';
  from: number; // first and last word of the passage, in the section
  to: number;
  quote: string; // the passage as written
  text: string; // the comment, or the translation
  by?: string; // a translation: the service that made it ("Gemini", "MyMemory")
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// A term the user already knows: never suggested again, in any book. Ids are
// random so a term removed from the list can be added again (a deleted row
// stays deleted on every device).
export interface KnownWord {
  id: string;
  term: string; // normalized: lower case, single spaces
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// Before the library: a long text read section by section. Kept only to move
// old texts into the library.
export interface TextDoc {
  id: string;
  title: string;
  chunks: string[]; // sections of at most 300 words
  completed: number[]; // indexes of finished sections
  deckName: string; // cards made from this text go to this deck
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

export interface ExtractedWordCard extends CardExtras {
  front: string;
  back: string;
  pronunciation?: string;
  partOfSpeech?: string;
  definition?: string[];
  exampleSentenceTarget?: string[];
  exampleMeanings?: string[];
  notes?: string;
  themes?: string[];
  kind?: CardKind;
  sourceSentence?: string;
  collocations?: Collocation[];
  grammarPattern?: string;
  practicePrompt?: string;
  grammarId?: string;
  level?: CefrLevel;
  audioSrc?: string;
  origin?: CardOrigin;
  notInDictionary?: boolean;
  selected?: boolean;
  alreadyInDeck?: boolean; // A card with the same term already exists
  newSense?: boolean; // a card of its own for another meaning of a term that has a card
  chunkIndex?: number; // section index inside a library chapter when extracted from a chapter
}

export interface StudySessionOptions {
  filter: 'all-due' | 'new' | 'review' | 'all-cards';
  limit: number;
}
// One spoken try in pronunciation practice, with what the AI heard. Kept
// without the sound itself (too heavy to sync), so the history follows the
// account to every device.
export interface SpeechIssue {
  sound: string; // an id from services/speechPractice SOUNDS ('th-voiceless', 'stress'…)
  word?: string; // the word where it happened
  detail: string; // Persian: what was heard and how to say it
}

// A word of the read text that did not come out right; words without a mark
// were right. `i` counts the text's words from 0 (services/speechPractice
// speechTokens).
export interface SpeechMark {
  i: number;
  status: 'unclear' | 'wrong' | 'missed';
  heard?: string; // how it sounded, in English letters
  sound?: string; // a SOUNDS id
}

// The parts of a sentence's score, each 0-100.
export interface SpeechParts {
  accuracy?: number; // the sounds of the words
  fluency?: number; // smooth, without long pauses, restarts or hesitations
  rhythm?: number; // word and sentence stress, intonation
  completeness?: number; // every word read, none added
}

// One answer in a practice outside the review (the four-choice quiz,
// listening): which card, whether the first answer was right, and what was
// picked instead. Kept and synced, so the words that keep going wrong, and
// the words they are taken for, can be shown and practised again.
export interface PracticeAnswer {
  id: string;
  cardId: string;
  // heard: the word was played to the learner (the podcast, driving mode's
  // card review), with no answer asked; `right` is true and means nothing.
  kind: 'quiz' | 'listening' | 'heard';
  right: boolean; // the first answer
  chose?: string; // quiz: the word picked first, when it was the wrong one
  score?: number; // listening: 0-100
  day: string; // YYYY-MM-DD on the device's calendar
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

export interface SpeechAttempt {
  id: string;
  cardId?: string;
  target: string; // the word or sentence that was read aloud
  kind: 'word' | 'sentence';
  score: number; // 0-100
  heard?: string; // what the AI heard, in English
  feedback: string; // Persian summary
  correction?: string; // IPA of the right pronunciation
  issues: SpeechIssue[];
  focus?: string; // the card's word inside a sentence
  focusScore?: number; // how that word alone came out, 0-100
  marks?: SpeechMark[]; // sentence: the words that did not come out right
  parts?: SpeechParts; // sentence: what the score is made of
  tip?: string; // Persian: the one thing to do on the next try
  by?: string; // the service and model that listened ("Gemini · gemini-2.5-flash")
  compact?: true; // an old try kept without its long texts (services/speechPractice)
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// Saved AI exercises inside thematic word bundles ("بسته‌های موضوعی") so any
// generated micro-story or contrastive drill can be replayed at zero AI cost,
// and new generations avoid repeating previously practised words/plots/sentences.
export type SavedStorySegment =
  | { kind: 'text'; text: string }
  | {
      kind: 'blank';
      blankIndex: number;
      cardId: string;
      targetWord: string;
      surface: string;
      hintFa: string;
      audioSrc?: string;
    };

export interface SavedMicroStory {
  titleFa: string;
  segments: SavedStorySegment[];
  blanks: Extract<SavedStorySegment, { kind: 'blank' }>[];
  wordBank: string[];
  translationFa?: string;
  byAi: boolean;
}

export interface SavedContrastBlank {
  before: string;
  after: string;
  answerWord: string;
  cardId: string;
}

export interface SavedContrastUnit {
  id: string;
  cardAId: string;
  cardBId: string;
  wordA: string;
  backA: string;
  posA?: string;
  regA?: string;
  wordB: string;
  backB: string;
  posB?: string;
  regB?: string;
  differenceFa: string;
  sentence1: SavedContrastBlank;
  sentence2: SavedContrastBlank;
  byAi: boolean;
}

export interface SavedThemeExercise {
  id: string;
  themeName: string;
  kind: 'story' | 'contrast';
  titleFa: string;
  cardIds: string[];
  targetWords: string[];
  story?: SavedMicroStory;
  contrastUnits?: SavedContrastUnit[];
  playCount?: number;
  lastPlayedAt?: string;
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// Structured timed study lessons (30, 45, or 60 minutes) built from the user's
// cards, combining FSRS flashcard review, mixed four-choice testing, and
// contextual sentence consolidation, recorded to that calendar day and synced.
export type LessonDuration = 30 | 45 | 60;
export type LessonStageKind = 'review' | 'quiz' | 'story' | 'cloze';

export interface LessonWordSnapshot {
  cardId: string;
  front: string;
  back: string;
  partOfSpeech?: string;
  sentence?: string;
}

export interface LessonStageSpec {
  id: string;
  kind: LessonStageKind;
  titleFa: string;
  subtitleFa: string;
  estimatedMinutes: number;
  cardIds: string[];
  targetCount: number;
  completed: boolean;
  rightCount?: number;
  totalCount?: number;
}

export interface SavedStudyLesson {
  id: string;
  day: string; // YYYY-MM-DD on the device's calendar
  durationMinutes: LessonDuration;
  titleFa: string;
  sourceLabelFa?: string; // optional book or thematic bundle label when scoped
  status: 'in_progress' | 'completed';
  currentStageIndex: number;
  cardIds: string[];
  words: LessonWordSnapshot[];
  stages: LessonStageSpec[];
  reviewedCount: number;
  quizRight: number;
  quizTotal: number;
  storyRight?: number;
  storyTotal?: number;
  clozeRight: number;
  clozeTotal: number;
  hardCardIds: string[];
  // Cohesive novel-context passage generated once for the lesson's story stage
  // so resuming or replaying never calls AI again.
  passage?: SavedMicroStory;
  // The rating each card got in this lesson. A card is rated (FSRS and the
  // study log) once per lesson: a resumed review does not ask it again and a
  // miss in the lesson's quiz does not rate it a second time.
  ratings?: Record<string, PerformanceRating>;
  elapsedSeconds: number;
  startedAt: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  isDeleted?: boolean;
}

// --- Word podcast (services/podcast) -----------------------------------------

export type PodcastScenario = 'story' | 'dialogue' | 'coach' | 'book';
export type PodcastMinutes = 15 | 20;
export type PodcastSpeaker = 'A' | 'B';

export type PodcastSegment =
  | { kind: 'section'; title: string } // where «بعدی» and «قبلی» jump
  | { kind: 'say'; speaker: PodcastSpeaker; text: string }
  | { kind: 'word'; cardId: string } // the word, said slowly; its Persian meaning when that is on
  | { kind: 'pause'; seconds: number }; // silence to answer in one's head

export interface PodcastWord {
  cardId: string;
  word: string;
  meaningFa: string;
}

// A podcast episode's script, synced so it can be read and heard on every
// device; its sound is made and kept on each device (services/speechCache).
export interface PodcastEpisode {
  id: string;
  title: string;
  scenario: PodcastScenario;
  minutes: PodcastMinutes;
  words: PodcastWord[];
  segments: PodcastSegment[];
  byAi: boolean; // false: made from the cards alone (no AI answered)
  createdAt: string;
  updatedAt: string;
  position?: number; // the step where listening stopped (any device)
  playedAt?: string;
  isDeleted?: boolean; // a deleted episode keeps no script, only this mark
}
