# Lingua Cards — notes for the AI assistant

Read this first. It is the hand-over from earlier sessions: what the project
is, how to work on it, and what is still open. Keep it up to date when
something here changes.

The same notes serve opencode (reads AGENTS.md, MCP in `opencode.json` and
the global `~/.config/opencode/opencode.jsonc`) and Claude Code (CLAUDE.md
imports this file, MCP in `.mcp.json`). Keep both MCP lists alike.

## The user

- Speaks Persian: answer in Persian, short and clear. Code, comments and
  commit messages stay in English.
- Is the only user of the app (a Persian speaker learning English). Wants
  real learning value, not just features.
- Has asked that changes be committed and pushed to `main` once they are
  tested (Vercel deploys `main`). Still: say what was done and what was not
  tested before pushing.

## The project

- English learning app for Persian speakers: a library of books/articles read
  in ~300-word sections, flashcards with FSRS-5 review, pronunciation
  practice, AI services. Offline-first PWA.
- Repo: https://github.com/jafarmrt/Flashcard (branch `main`), local copy at
  `D:\Projects\flashcard`. Deployed on Vercel from `main`.
- Stack: React 19 + Vite + TypeScript + Tailwind, Dexie (IndexedDB) in the
  browser, one API endpoint `/api/proxy` (server/api.ts, action-based) run by
  Express (server.ts) locally/VPS and by Vercel (api/proxy.ts). Storage: JSON
  file (`DATA_DIR/.data_store.json`) or Upstash Redis on Vercel.
- UI is Persian, right to left (`dir="rtl"`, `font-fa`); English text sets
  `dir="ltr"`. Persian digits through `fa()` (components/common/ui.tsx).

## Commands (Windows, PowerShell 5.1)

- `npm install`, `npx tsc --noEmit` (type-check), `npm test` (node:test, ~320
  tests), `npm run build`, `npm run lint:hooks` (ESLint with only the two
  React hooks rules; no warnings left, keep it so).
- A changed package.json also needs bun.lock updated:
  `npx -y bun@1 install --lockfile-only` (bun is not installed globally).
- Context7 MCP gives current docs for Dexie, React 19, Vite, Tailwind: use it
  before writing code against a library API you are unsure of.
- The npm test output is long; write it to a file and read the tail:
  `npm test *> "$env:TEMP\opencode\test.log"; Get-Content "$env:TEMP\opencode\test.log" -Tail 8`
- Do not rewrite files with `Set-Content`/`Out-File` (they add a BOM / break
  Persian text). Use the Edit/Write tools. Files use LF line endings.
- `package-lock.json` is local only (the repo uses `bun.lock`): never commit it.
- `npm run e2e`: Playwright checks of the main paths at phone size
  (e2e/*.spec.ts, playwright.config.ts). It builds the app and starts the
  server on port 3100 with a temp data folder and empty KV/AI/Telegram env
  (a local .env is never used for it). Once per machine:
  `npx playwright install chromium`. @playwright/test is pinned (1.63.0);
  the dictionaries are faked with `page.route` (e2e/reading.spec.ts), and
  `seedDueCards` puts cards in through the sync API. CI runs it too.

## Rules of the codebase

- **Versions:** `CHANGELOG.md` is the only place a version is written. Every
  change users see gets an entry `## [x.y.z] - YYYY-MM-DD - Title` with
  `- **Label:** text` items, and `package.json` "version" must match the
  newest entry (tests/changelog.test.ts checks this). Feature: raise the
  middle number; fixes only: the last.
- Comments explain *why*, in plain English, in the style of the existing code.
- Pure logic goes in `services/*.ts` with tests in `tests/*.test.ts`.
- Synced tables: decks, cards, sources, chapters, occurrences, knownWords,
  speechAttempts, notes, practice, themeExercises, studyLessons,
  podcastEpisodes (services/syncClient.ts SYNC_TABLES and
  server/syncStore.ts ROW_TABLES must list the same). A new synced table also
  needs: types.ts, a Dexie version in services/localDBService.ts,
  `readLocalRows` / `SYNC_DB_TABLES` in services/localSync.ts, the
  fingerprint and fetchData in hooks/useAppLogic.ts,
  and syncState.ts; also `BackupData` in services/backup.ts and the fakes
  in tests/backup.test.ts, tests/library.test.ts and tests/syncRunner.test.ts
  (7.29.0 `podcastEpisodes` is the latest example).
- Settings: change them only through `updateSettings` (it stamps
  `fieldsAt`); a setting that must stay on each device goes in
  settingsSync DEVICE_ONLY.
- A deleted synced row keeps no content (services/removedRows,
  podcastStore removedEpisode): tombstones stay in the account for good.
  The server empties every deleted row it stores (syncStore
  `emptyDeletedRows`); a table whose rows hold much belongs in
  removedRows `EMPTIED`.
- Every FSRS rating goes through `answerCard` and writes one studyHistory
  row (with `source` review/lesson/telegram and `at`, 7.30.0). A screen that
  rates cards must not rate the same card twice in one sitting (7.24.1: a
  resumed lesson did; `SavedStudyLesson.ratings`). Only the review
  (StudyView, also inside a lesson) and Telegram rate. A slip anywhere else
  (quiz, drill, listening, theme quiz, a carded word looked up in the
  reader) calls `handleQuizMiss` → srsService `bringBack` (due tomorrow,
  memory kept) and, where it is an answer, a `practice` row; never a
  rating. `answerCard` leaves a not-due card unchanged except for "Again".
- A change that starts a sync (any synced row's `updatedAt`) must not run
  per sentence or per second: throttle it (7.24.1 driving `POSITION_SAVE_MS`).
- CI (.github/workflows/ci.yml) runs tsc, lint:hooks, tests and build on
  every push; keep it green before merging to `main`.
- Chapter text lives apart from the sync (`chapter-put`/`chapter-get`);
  edits carry `editedAt`, and `Chapter.textEditedAt` makes other devices
  fetch the new text.
- AI: services/aiClient.ts tries the user's services in order (Gemini,
  Claude/Anthropic, Groq, OpenRouter, DeepSeek, Ollama, custom). Pronunciation
  only uses services that hear audio (services/aiSettings.ts
  `pronunciationOptions`: Gemini, OpenRouter audio models). Never send
  `temperature` to Claude (newer models refuse it).
- Security already done: private/IPv6-mapped addresses blocked for article
  fetch and custom AI base URLs (`ALLOW_PRIVATE_AI_URL=true` opts out).

## Testing in the browser

Playwright MCP is set up in opencode. To run the app locally with a throwaway
data folder, save this as `$env:TEMP\opencode\start-server.ps1` and start it
hidden:

```powershell
$env:DATA_DIR = "$env:TEMP\opencode\lc-data"
$env:PORT = '3000'; $env:HOST = '127.0.0.1'; $env:ALLOW_REGISTRATION = 'true'
Set-Location 'D:\Projects\flashcard'
npx tsx server.ts *> "$env:TEMP\opencode\lc-server.log"
```

`Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"$env:TEMP\opencode\start-server.ps1" -WindowStyle Hidden`
then open http://127.0.0.1:3000. Test accounts there: `ann` / `bob`,
password `long-enough-password-1` / `-2` (only if that data folder still
exists; otherwise register). Stop it with
`Stop-Process -Id (Get-NetTCPConnection -LocalPort 3000 -State Listen).OwningProcess`.

- The user reads on a phone: try every screen change at phone size too
  (Playwright `devices['iPhone 13']`, taps not clicks). The scroll bug and
  the hidden «+ کارت» of 7.17.0 were only seen there.
- No real microphone or AI keys on this machine: mock them (replace
  `navigator.mediaDevices.getUserMedia`, route `/api/proxy` `gemini-generate`).
- From this machine (Iran) Google and OpenRouter refuse requests ("User
  location is not supported", "Access denied by security policy"); Vercel's
  server is not affected. The app reports this as a region refusal.
- Windows speech (System.Speech) can check that a recording is intelligible.

## Git

- Work on a branch `feat/...`, then `git switch main; git pull --ff-only;
  git merge --no-ff <branch>; git push origin main <branch>`.
- `gh` is installed (`C:\Program Files\GitHub CLI\gh.exe`) but not logged in;
  pushing with git works.

## Telegram (7.8.0)

- server/telegram.ts holds the bot (pure logic over `TgDeps`, tested with
  fakes in tests/telegram.test.ts); server/api.ts builds the deps
  (`telegramDeps`), the app's actions `telegram-status/-link/-update/-send/
  -unlink`, and `handleTelegram` for /api/telegram (api/telegram.ts on
  Vercel, `app.all` in server.ts).
- Keys: `tg:user:<name>` (chat, words per day, tz offset, today's queue),
  `tg:chat:<id>` → name, `tg:code:<code>` (one-time link, 15 min).
- A rating goes into the account with `applyChanges` (new rev, a studyHistory
  log), so devices get it on their next sync.
- Daily: Vercel cron `30 4 * * *` (08:00 Tehran; Hobby allows one run a day)
  calls GET /api/telegram?cron=1 with `Authorization: Bearer $CRON_SECRET`;
  a VPS checks every 10 minutes and sends after 08:00 local
  (`startTelegramWorker`). `TELEGRAM_POLLING=true` makes a server poll
  instead of using the webhook (set on each link from the request's host).
- Env: `TELEGRAM_BOT_TOKEN` (required), `CRON_SECRET`, optional
  `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_POLLING`,
  `APP_URL` (the app's address for the bot's button when the server polls).
- Back to the book (7.19.0): services/readingInvite.ts (pure, shared with
  Today) builds "where were we" + the next section's first lines;
  `sendReading` opens the morning run with it (once a day, `readDay`, not
  after reading), `sendNudge` is the evening reminder on a day without a
  finished section (`nudgeDay`); `TgLink.reading` / `.nudge` turn them off;
  /read asks for it. `runDaily(deps, anyHour, part)`: Vercel has two crons
  (`?cron=1` morning, `?cron=evening` at `30 15 * * *` = 19:00 Tehran); a
  VPS goes by local hour (`TG_SEND_HOUR` 8, `TG_EVENING_HOUR` 19). The
  button opens `<app>/?read=1`, which App.tsx turns into the page where
  reading stopped. `TgDeps.readChapter` reads `chapter:<user>:<id>`.
- Telegram is blocked from this machine: only the fakes and
  tests/telegramApi.test.ts (mocked fetch) have run it here. The user uses
  the bot live on Vercel and says it works (2026-11-21).

## No game parts (7.9.0)

Points, levels, streak, freezes, combo, badges, daily goals, confetti and
chests were deleted (services xpRules, gamificationService, dailyGoalsService,
achievements, calm; AchievementsView, Dashboard and widgets). services/
streakService.ts became services/calendar.ts (dayString, addDays, weekStrip).
Old profiles keep their xp/level/goal fields (UserProfile has an index
signature for them) and `userAchievements` still syncs; nothing reads them.
Do not bring these back without the user asking.

## Things to know

- React has no type package here: tsc does not check JSX props. After
  changing a component's props, check its callers by hand (rg "<Name").
- Every screen but Today is lazy (App.tsx SCREENS); reader, study and
  library are prefetched at start. vite.config.ts puts react, react-dom,
  scheduler and dexie in a `vendor` chunk.
- Long-lived effects in useAppLogic call functions through `latest` (a ref
  updated each render), not the closure of the first render.
- The app runs in React.StrictMode: an effect's cleanup must not leave a ref
  in a state the next mount does not reset (ChunkReaderView `alive`).

## What is done (latest first)

- 7.39.0 (the user picked it from the proposals of 2026-12-23): every
  section read notes the carded words in it (services/meetings, on the
  word's row for the book: `Occurrence.met` "chapter order.section" → 0
  meaning seen, 1 read without looking, 2 heard; the lowest wins, rowMerge
  unions two devices' sections) and the newest other sentence
  (`Occurrence.recent`, first choice for the review's gap). Written by
  useAppLogic `recordMeetings` (section end, `handleReadAgain`,
  `handleCardLookedUp`); the reader passes `aidedCards` (glosses, opened
  items, open translations): anything new that shows a word's meaning in
  the reader belongs there. Never a rating. After a month of data, decide
  with the user whether meetings should touch the schedule.

- 7.38.0 (v2 and v3 of the card field plan, both asked for by the user):
  `standardCard` also covers `pronunciation` (services/ipa
  `standardPronunciation`; `respellingToIpa` writes Merriam-Webster's own
  respelling in IPA, used by server/dictionaries too), `back`
  (services/persianText `tidyMeaning`) and the style (services/cardStyle:
  `formality`, `variety`, `frequency`, read out of the old free `register`
  by `splitStyle`; `register` keeps only what they do not say; show them
  with `styleText`). Code that fills one field without `standardCard`
  (auto-fix, meaning check) calls that field's function itself. Every
  search over cards goes through `searchMatcher` (half-space, ي/ك). The
  report (`standardPlan`) lists each change. A respelling made only of
  plain letters ("ˈhat") cannot be told from IPA and stays.

- 7.37.0 (the user asked that free-form card fields be standardized, and
  chose to add new fields with it): services/cardFields: a part of speech is
  one of nine English names (`parsePartOfSpeech`; the screen shows
  `posLabel`), `tidyTerm` cleans the front, `inferKind` tells the kind
  (new kind `multiword` «عبارت»). Every path that saves a card goes through
  `standardCard` (it returns the same object when nothing changes); a new
  one must too, and compare parts of speech with `samePartOfSpeech`. Old
  cards change only from components/StandardizePanel (report, then sync,
  backup, convert: `handleStandardizeCards`; it syncs first because the
  newest content wins). New fields: `usage`, `countability`, and
  `exampleMeanings`, a list beside `exampleSentenceTarget` index by index:
  read and write the two only through services/examples. Irregular forms
  are not stored: services/irregularForms has a table. A card "decide sth"
  is found as "decide" (`addBareTerms`). CSV writes `\;` for a semicolon
  inside an item.

- 7.36.4 (phase 4): services/syncPace `autoSyncWait` (20 s between automatic
  syncs, 5 min on the `SITTINGS` screens; the auto-sync effect depends on
  `sitting`, so leaving one sends what waited). A new screen that saves
  something every few seconds belongs in `SITTINGS`. ReaderText leading 2.1
  with glosses (0.6em, needs about that) and 1.8 without; start buttons of
  DrivingView, PodcastView (its message sits over the button) and
  LessonView are `sticky`; podcast `onFail` / `sameOfflineEpisode`;
  importers `withoutGutenbergNotice`; services/errorText `describeError`.

- 7.36.3 (phase 3): services/pdfText `takeInitials` / `withInitial` (drop
  caps: taken out before lines are made, given to the first line beside
  them, whose x becomes the margin; `joinsInitial` decides "A man" or
  "After"); `PdfMark.level` (pdfImport reads three levels) and
  `chaptersFromMarks` (an entry over `DIVIDE_WORDS` with two or more entries
  under it is divided; an entry starts at its title on its page);
  `isContentsPage` only without bookmarks. When you make a test PDF with a
  big first letter, look at it rendered: reportlab overlaps the next
  paragraph.

- 7.36.2 (phase 2): StudyView's rating buttons are `sticky` at the bottom
  (`aboveTabs` in a lesson, where the app's tabs show);
  services/drivingMode `AiVoicePatience` (used by useDriveAudio, so also by
  the podcast): one wait of `AI_VOICE_PATIENCE_MS`, then the device voice
  while one request at a time finds out whether the service is back;
  aiSpeech `keptAiSpeech` looks in the cache only. ChunkReaderView measures
  the word's sheet (`data-word-sheet`) instead of guessing 45 %. e2e helper
  `expectOnScreen` (on the screen, nothing over it).

- 7.36.1 (phase 1 of the evaluation of 2026-12-22, see the plan below):
  public/service-worker.js `savePage` keeps a new page only after every
  file it names is saved (`saveFiles`; the page lists its lazy screens in
  `#offline-files`, written by vite.config.ts `offlineFiles`, without
  pdfjs); the asset cache keeps its name when VERSION changes.
  services/cardSchedule: a card's content and schedule are merged apart
  (`mergeCards`, called by rowMerge) by `contentAt` / `ratedAt` /
  `scheduledAt`; every change of a schedule must go through `reschedule`
  (StudyView rate and undo, handleQuizMiss, telegram.ts), a content save
  only moves `updatedAt`. e2e/offline.spec.ts publishes a "next version"
  behind a small server; e2e/sync.spec.ts has the offline edit.

- 7.36.0 (the user asked for PDF books, text PDFs first, with the text
  cleaned of page numbers and the like): pdfjs-dist 6.5.438 (pinned;
  loaded only when a PDF is picked: services/pdfImport `readPdf`, worker
  via `?url`, declared in vite-env.d.ts) gives items per page; pure
  services/pdfText does the rest (tests/pdfText.test.ts): `linesOfItems`
  (rows by baseline, raised/small note markers dropped, ligatures and
  U+2010/U+2011 hyphens normalized, a line-end soft hyphen kept for
  `joinLines`; `columnGutter` reads two-column pages left then right),
  `withoutPageFurniture` (page numbers and lines repeated at page edges on
  `REPEATS` pages, numbers ignored; "Chapter N" only when the exact line
  repeats; footnotes = smaller lines under the last body line; lines
  ≥ 1.15 × body size are never removed), `pdfParagraphs` (book-wide line
  gap, indents, short sentence-ending lines, headings ≥ 1.2 × body,
  paragraphs run over pages unless a sentence ended and the next page does
  not go on in lower case), `pdfToSource` (page range, chapters from
  bookmarks `chaptersFromMarks` (a title line equal to the chapter's name
  is dropped) or `splitTextIntoChapters`, `looksScanned` →
  `PdfImportError`). AddSourceForm: progress per page, a page range,
  a sample of the cleaned text. e2e/pdf.spec.ts uses a hand-made PDF
  (e2e/pdfFixture `makePdf`) and one printed by Chromium (`page.pdf`).
  Not yet: scanned PDFs (OCR).

- 7.35.3 (the user asked that OpenRouter be asked "little by little"):
  services/aiSpeech `SpeechPacer` (one per provider, in
  `aiSpeechWithMeta`, so every voice request: saves, driving, read
  aloud, podcast file) spaces requests `SPEECH_MIN_GAP_MS` (1.5 s) apart,
  doubles the gap on a 429 up to `SPEECH_MAX_GAP_MS` (20 s) and shrinks it
  ×0.85 per answer; cache hits do not wait.

- 7.35.2 (the user's screenshot: "OpenRouter voice (400): response_format
  mp3 is not supported ... Supported: pcm, wav" after a few pieces of
  «ذخیرهٔ صدای این بخش»): server/speech `openRouterSpeech` remembers
  models that refused MP3 (`pcmOnly`) and throws the PCM attempt's own
  error (it threw the MP3 refusal); services/aiSpeech
  `prefetchSpeechTexts` retries a piece on `isPassingSpeechError` (429,
  408, 5xx, network) after `SPEECH_RETRY_WAITS_MS`, with DrivingView
  saying it waits.

- 7.35.1 (2026-11-30: Upstash suspended the free database for its
  10 GB monthly bandwidth; every sync GET the whole 1.2 MB record twice,
  keys-sync and auth-session read it only to check the account exists,
  and a review synced after every card): server/api.ts stores the record
  gzipped (`packUser`/`unpackUser`, old plain records still read), checks
  existence with `hasKey` (Redis EXISTS), keeps `syncrev:<user>` =
  `<storeId>:<rev>` (deleted before the record is written, set after) so
  a sync with `hasNoChanges` from a device at that point is answered
  without reading the record; a storage failure in the session check
  answers 503 `STORAGE_UNAVAILABLE`. useAppLogic: `checkSession` opens
  the last user's local data on a 5xx/408 as on a network error;
  automatic syncs keep `AUTO_SYNC_GAP_MS` (20 s) after the last try.
  Keep an eye on bandwidth: anything that reads the account record per
  request is expensive.

- 7.33.1 (after the user's usage table of 2026-11-29: record 1.2 MB,
  cards 860 kB = 71 %, 180 of 471 card rows deleted with full content,
  studyHistory only 9 %, so it stays in the record): services/removedRows
  `removedCard` (cardDelete `markDeleted`, delete-all, delete-deck) and
  `emptiedRow(table, row)`; server/syncStore `emptyDeletedRows` runs in
  every `applyChanges` (rows deleted before are emptied once with a new
  rev, so devices get them emptied) and merged rows go through
  `emptiedRow`. UsageView names `podcastEpisodes`.

- 7.33.0 (phase D, simplicity): TodayView's review card has one main
  button and «روش‌های دیگر» (`moreWays`: flip, cloze, quiz, setup, batch
  size); the lesson card is three short duration buttons; `restOfPlan`
  drops the review step when the review card shows (2163 → 1526 px at
  iPhone 13 with a book and due cards). ChunkReaderView: the note sheets
  are components/reader/NoteSheets.tsx (`NoteEditor`, `NoteViewer`), the
  word marks services/readerMarks.ts (`masteryMarks`, `itemMarks`,
  tested). The word sheet stays inside ChunkReaderView: it uses ~25 of
  its handlers, and JSX props are not type-checked here (no React types),
  so moving it waits for @types/react. e2e: review.spec checks
  «روش‌های دیگر», reading.spec a note's write/open/edit/delete.

- 7.32.0 (phase C, data): services/settingsSync `stampChanges` gives
  each setting a time (`Settings.fieldsAt`); `newerSettings` merges field
  by field (whole-object as before when neither side has field times) on
  the server and in `applyIncomingSettings`; `readerFontSize` is
  device-only (DEVICE_ONLY). Backup holds `settings` (synced, no keys) and
  `profile`; `planRestore` fills only empty fields (`counts.settings`).
  Deleted notes/theme exercises/lessons keep no content
  (services/removedRows; handleSaveNote strips a deleted note). Server:
  a chapter deleted in a sync deletes `chapter:<user>:<id>`;
  `storageUsage` removes leftover texts of deleted chapters
  (`removedTexts`). services/accountCaches `clearAccountCaches` (speech
  cache, podcast files, lc_recap:*, bookProfile:v1:*, lc_error_log,
  lc_last_backup, lc_autofix_tried, lc_heard) runs with clearAccountData
  in claimLocalData. Heard words moved from synced practice rows to
  services/heardToday (localStorage `lc_heard`, today only;
  `pickPodcastWords(.., heardHere)`); 7.30.0's rows still count.
  services/recap keeps 20 (`MAX_RECAPS`). services/practiceStats
  `practiceMonth` → StatsView «جلسه‌ها و تمرین‌ها». Navigation:
  useAppLogic `cameFrom` / `openFrom` / `backTo` replace
  `previousViewRef` (handleNavigate records every forward move).

- 7.31.0 (phase B, reading): library `continuePoint` goes on after the
  saved position, then wraps; one card lookup for every place a word
  meets its card: services/cardLookup `matchCard` (`exact`, `sure`) /
  `cardForTerm` (sure only), over services/lemma `baseGuesses` (each
  guess with the part of speech it needs, `fitsPartOfSpeech`;
  `NOT_INFLECTED`, `OWN_WORD_FORMS`, no regular "-ed" for irregular
  verbs) and `sureForms` (known words, coverage, `isFormOf`, the reader's
  list). library `findCard` and `cardsInText` use it too. lemmaCandidates
  is left for dictionary lookups only (tolerant: the word itself is tried
  first). Reader items: `viaForm` (card found through a form: «این واژه
  نیست؟» → `lookUp(.., dictionary=true)`), `maybeCardId` (an unsure
  guess: dictionary first, card offered). textChunker `splitSentences`
  joins ICU's wrong cuts (`joinBroken`: titles, initials, "Why?" he
  asked); `splitIntoChunks` ends a section at a paragraph's end past 60 %
  (`PARAGRAPH_END_SHARE`); stored chunks of old books are not re-cut.
  Taps in a kept translation go to the word (comments still open first);
  pre-read words unticked (`extract(.., pick=false)`); the section review
  offer is not made when going on to the next section; drivingMode
  `resolveDriveStartPosition` takes the newer of `position.at` and
  `audioPosition.updatedAt`; `handleSaveReaderCards` updates state without
  fetchData; ReaderEntry lost the dead 'end'. e2e/reading.spec.ts covers
  the card forms.

- 7.30.0 (phase A of the review of 2026-11-29, learning correctness):
  quiz/listening/theme misses and carded-word lookups use `bringBack`
  instead of an AGAIN rating (`handleRateCardInLesson` deleted);
  `answerCard` keeps a not-due card for Hard/Good/Easy and
  `previewIntervals` shows the days left; server/telegram.ts rates through
  `answerCard` with the user's tz (`isDue(card, now, tz)`, `endOfDayIn`)
  and `pickTelegramCards(..., newLeft)` follows `newCardsPerDay` minus
  `newCardsStartedToday`; StudyLog `source`/`at`; practice kind `heard`
  (services/practiceLog `heardAnswers`, `heardOn`; written by DrivingView
  and PodcastView through `onHeardCards`, left out of `mistakeSummary`,
  avoided by `pickPodcastWords`). Tests: tests/learningGate.test.ts.
  Next: phases B (reading), C (data), D (simplicity) below.

- 7.29.0 (the user asked to read the podcast's script, have it on every
  device, and listen away from the car with seeking): `podcastEpisodes` is
  a synced table (types in types.ts; useAppLogic
  `handleSavePodcastEpisode` / `handleDeletePodcastEpisode` /
  `handleSavePodcastPosition`, position saved on pause, stop and each new
  section; services/podcastStore `MAX_EPISODES` 20, `removedEpisode`
  keeps no script). components/podcast: `useStepPlayer` (steps through
  useDriveAudio), `DrivePlayer`, `ListenPlayer` (time bar, ±10/+30 s,
  speed; `FilePlayer` on the episode's WAV, `StepPlayer` with
  `estimatedDurations` otherwise), `Transcript` (services/podcast
  `transcriptOf`, tap to jump). services/podcastAudio.ts renders an AI-voice
  episode to one WAV (`renderEpisodeAudio`, decode + resample to 24 kHz,
  `joinPcm`; IndexedDB `LinguaPodcastAudio`, 3 kept, key = episode +
  Persian switch + voices). The device voice cannot be recorded, so no
  file for it. e2e/podcast.spec.ts covers drive, listen + two devices +
  delete, and the file.

- 7.28.0 (the user drives a lot and asked for a podcast of their words:
  scenarios to choose, 15-20 minutes, explanations entirely in English,
  Persian meanings on a switch): services/podcast.ts (scenarios
  `PODCAST_SCENARIOS`, words by `pickLessonCards`, three AI parts per
  episode `SCENARIO_PARTS` / `buildPodcastPartPrompt` /
  `parsePodcastPart`, `offlinePodcast`, playback `podcastSteps`,
  `sectionStart`, `guestVoice`); services/podcastStore.ts (Dexie v20
  table `podcastEpisodes`, local only, not synced, 30 kept);
  components/podcast/PodcastView.tsx (view `PODCAST`, full screen like
  driving; uses `useDriveAudio` with `aiVoice` for the second speaker,
  `useWakeLock`, MediaSession; «نشان» adds to `driveFlaggedCardIds`);
  Settings `podcastScenario`, `podcastMinutes`, `podcastPersian`;
  e2e/podcast.spec.ts fakes the AI and speech (episodes synced since 7.29). 7.27.0: the usage page
  shows what the account record is made of (syncStore `recordBreakdown`).
  Next: the user sends that breakdown; then decide on moving studyHistory
  out of the record. Podcast ideas not built yet: sync episodes, log
  "heard" words and compare their recall, more scenarios.

- 7.24.1 (stabilization after the review of 2026-11-28, see the plan
  below): sync answers a row whose edit lost on the server
  (server/syncStore `applyChanges` gives it a new rev); `takeIncoming`
  confirms a merged row only when it equals the server's; all chapter
  texts upload in one sync (`CHAPTER_UPLOADS_PER_SYNC`) and sign-out
  counts unsent ones (`pendingChapterTexts`); `Source.position.at` merges
  the reading position on its own (services/rowMerge); driving saves the
  listening spot per section / 30 s / pause, and revokes each piece's URL;
  speech cache capped by size (`sizes` table, `piecesToDrop`; 300 MB, then 2 GB in 7.24.2 at the user's request);
  `navigator.storage.persist()`; lessons rate a card once
  (`withLessonRating`), keep the new-card cap, skip grammar cards, and the
  clock survives syncs; sign-in failures stored only for real accounts,
  with a TTL (`setKey` keepMs), length limits, Express body 10 MB.

- 7.21.0–7.24.0 (written in one day with another tool; AGENTS.md was not
  updated then): mixed quiz question types and a quiz of «هنوز سخت» words;
  components/DiagnosticsView.tsx «وضعیت و عیب‌یابی»; driving mode
  (components/driving/DrivingView.tsx, services/drivingMode.ts: book
  listening with `Source.audioPosition`, audio card review, bookmarks as
  `notes` with `by:'drive'`, MediaSession, wake lock); thematic bundles
  (services/wordThemes.ts, components/themes/*, synced `themeExercises`);
  AI speech cache (services/speechCache.ts, services/aiSpeech.ts); timed
  lessons of 30/45/60 minutes (components/lesson/LessonView.tsx,
  services/studyLesson.ts, synced `studyLessons`); a per-session review
  size (`Settings.reviewBatchSize`, services/dailyQueue `capStudyBatch`).

- 7.20.0 (the user likes the four-choice quiz and found its feedback and
  record-keeping weak): components/practice/QuizPractice.tsx (hint and a
  second try, both words with their meanings, «چرا؟» through
  services/quizExplain, missed questions asked again, an end list with
  «دوباره همین‌ها»); services/bookQuiz.ts now takes `{ count, random, only }`,
  gives each choice its meaning, never offers a word of the sentence, and
  asks from the meaning when `only` cards have no book sentence; synced
  table `practice` (PracticeAnswer: first answers of the quiz and of
  listening, services/practiceLog `mistakeSummary`);
  components/practice/MistakesPanel.tsx is the «اشتباه‌های من» tab.

- 7.19.0 (the user's trouble is coming back to reading): the book's next
  lines in the Telegram morning message and an evening reminder (see
  Telegram above); Today starts with «فقط همین یک بخش» (TodayView hero from
  `readingInvite`; the plan below drops its read step); an empty library
  invites to bring one's own book, article or subtitles.

- 7.18.0 (after trying the app at phone size): the reader's top is one slim
  bar with a «⋯» panel (ChunkReaderView `menuOpen`: sections, voice, hard
  words, grammar marks, editing); nothing under paragraphs unless a
  translation was kept; grammar marks off by default
  (`Settings.showGrammar`, was `hideGrammar`); «+ کارت» in the word sheet
  saves at once (`addCard`); "auto" review on a touch screen fills the gap
  in the mind (`thinkOnly`, StudyView `TOUCH`); the card's word is bold in
  its sentences; a backup reminder on Today (services/backup `backupDue`,
  localStorage `lc_last_backup`). 7.17.1: the next section opens at its
  top, a tapped word is scrolled above its sheet, «۱۰ کارت تازهٔ دیگر».

- 7.11.0–7.17.0 (the plan from the review of 2026-11-21, all shipped):
  7.11 a tap asks only the dictionary (AI on «معنی در این جمله» or when the
  dictionary has nothing; senses kept in services/senseCache), looked-up
  words not ticked for cards, book pages removed (scroll only; type size
  and chapter end moved there), refill from AI saves in one step;
  7.12 daily new-card cap (services/dailyQueue, `Settings.newCardsPerDay`),
  `auto` and `reverse` study modes, a new card asked twice, "Again" after
  ten cards, `meaningMatches` for typed meanings, `answerCard` (early
  Good/Easy keep the schedule); 7.13 JSON backup/restore (services/backup),
  `takeIncoming` + services/rowMerge for unsent rows in a multi-round sync,
  server clock cap (`CLOCK_SLACK_MS`), auto-fix asks AI only for a missing
  meaning, session versions ("sign out everywhere", `session:<user>`) and
  per-account login failures (`login-fail:<user>`); 7.14 a new sense of a
  carded word becomes its own card (`newSense`), quiz from book sentences
  (services/bookQuiz, a miss = "Again"), library sorted by fit, progress
  memory panel (services/memoryStats), chapter texts prefetched after
  sync; 7.15 listening/dictation (services/dictation,
  components/practice/ListeningPractice); 7.16 .srt/.vtt import
  (importers `subtitlesToText`); 7.17 weekly summary on Today
  (services/weekSummary).

- 7.9.0: game parts deleted (above); main bundle 810 → 265 kB (lazy
  screens, vendor chunk); the 7 hooks warnings fixed; tried in the browser:
  review end screen, paragraph translation from a word, next chapter's
  coverage, cloze chapter review, open on the book, offline start and
  reading, cache trimming keeps the start files.
- 7.8.0: Telegram daily review (above); calm mode; plain stage names
  (masteryService STAGE_NAMES); gloss above words with new cards
  (services/gloss.ts, ReaderText `glosses`, `Settings.readerGloss`); active
  reading time per book and day (services/readingTime.ts `ActiveClock` in
  ReaderScreen, `Source.reading`, merged per day in syncStore `mergeRow`);
  "what happened so far" (services/recap.ts, components/reader/Recap.tsx);
  next chapter's coverage on the chapter's end page
  (components/reader/ChapterCoverage.tsx, coverage `knownByTerms`); book,
  chapter and section reviews default to cloze; «ترجمهٔ پاراگراف» in the word
  sheet; `Settings.openBookOnStart`; StatsView as «پیشرفت»
  (readingStats `readingSummary`, `yearGrid`).
- 7.7.0: a word that has a card shows the card in the reader
  (services/cardLookup.ts, ChunkReaderView `lookUp` short-circuit and the
  `shown` item in the sheet) and in a review's sentences (StudyView
  `LinkedText`); "today's plan" (services/todayPlan.ts, TodayView); a book's
  notes tab with Markdown export (components/library/SourceNotes.tsx,
  services/notes.ts `notesMarkdown`); FSRS: "Again" = 10-minute step the
  same day (interval 0), calendar days (`calendarDaysBetween`), a lapse only
  for a learned card once a day; fixes: failed review save, `callProxy`
  timeouts (25 s / 70 s, status 408), service worker trims least recently
  used and never the start files, `fillEmptyFields` for "complete all",
  file store hands out copies so rollback works. Tooling: ESLint hooks rules,
  Context7, CLAUDE.md, .mcp.json.
- 7.6.0: books as pages (components/reader/BookPages.tsx, book layout in
  components/ChunkReaderView.tsx), continuous sections, end-of-chapter page,
  Aa panel (type size, paper, justify), editing a section's text
  (components/reader/TextEditor.tsx), notes and kept translations
  (services/notes.ts, table `notes`).
- 7.5.x: Claude as a service; pronunciation heard by Gemini or OpenRouter
  audio models; recordings sent as 16 kHz WAV, boosted when quiet, silence not
  sent; answers that did not really hear ("leaked audio") are not saved;
  scores checked against what was heard word by word.
- 7.4.0: pronunciation in the book's sentence with word-by-word feedback and
  its own review schedule; safe sign-out (another account's data is cleared);
  versions read from CHANGELOG.md.

## Direction (from the user)

The app is first a way to read English books with ease; learning grows out
of reading. The user did not like the Duolingo-style parts (XP, levels,
combo, streak, badges, confetti, chests, the "garden"); they were deleted in
7.9.0. Phases A–D of the 7.7.0 plan (calm mode, reading flow, learning from
the book, progress that means something) shipped in 7.8.0.

## Plan from the review of 2026-11-21

Done in 7.11.0–7.17.0 (above). Not done from the review: a hard limit on
the server's own GEMINI_API_KEY per account, a separate secret for the key
vault, and moving the sync loop out of hooks/useAppLogic.ts.

## Plan from the evaluation of 2026-12-22

The user asked for a strict evaluation measured on the running app and
approved four phases in order (each shown with its test results):

- 1 (7.36.1, done): offline opening, card merge.
- 2 (7.36.2, done): rating buttons always on the screen (they were 2.3-2.8 screens down on
  a full card), the AI voice in driving hands over to the device voice
  after a few seconds (it waited up to 70 s), a tapped word never under
  its sheet.
- 3 (7.36.3, done): PDF drop caps (they mixed the first lines of a chapter), chapters from
  the second level of the bookmarks.
- 4 (7.36.4, done): sync traffic while driving and in lessons (64-76 MB an hour measured),
  more text per screen in the reader, start buttons higher, small items.

## Plan from the review of 2026-11-29

The user asked for a full check of reading, learning, how the parts connect
and what is recorded, and approved four phases in order:

- A (7.30.0, done): learning correctness (see "What is done").
- B (7.31.0, done): reading. `continuePoint` = next unfinished section after the
  position, then wrap; the card shortcut for a lemma only on regular
  inflections (ground→grind, evening→even, seed→see were wrong) with a
  link to the dictionary, one card lookup shared by library/cardLookup/
  reader; one sentence splitter that knows Mr./Dr. and dialogue ("Why?"
  he asked), sections that prefer paragraph ends; kept translations must
  not catch word taps; the section review offer (cleared at once by
  handleOpenChunk); driving starts from the newer of `position.at` and
  `audioPosition.updatedAt`; «+ کارت» without a full fetchData.
- C (7.32.0, done): data. `driveFlaggedCardIds`/`savedThemes` out of the
  whole-object settings; device-only settings; record trimming (old
  practice, old lessons, empty deleted rows, server chapter texts deleted
  with their chapter); backup with settings and profile; sign-out clears
  the speech/podcast caches and per-account localStorage; «پیشرفت» counts
  lesson minutes and practice; back buttons go where they came from.
- D (7.33.0, done): simplicity. A shorter Today with one main action; split
  ChunkReaderView (word sheet, notes, items hook).

## Stabilization plan (review of 2026-11-28)

The user asked for a strict review and agreed to stabilize before new
features. Phase 0 (CI, storage.persist, these notes) and phase 1 (data
safety, 7.24.1) are done. Still open:

- Phase 1 leftovers done in 7.24.4: a known-device cookie (`lc_device`,
  server/auth `isKnownDevice`) lets the owner's browser past the account
  lock; failures counted atomically (`countLoginFailure`: Redis EVAL
  INCR+PEXPIRE, key `login-fails:<user>`; the old `login-fail:` JSON keys
  are no longer read); sync lock 65 s and KV requests time out at 15 s;
  TTLs on `tg:code:*` and `keys:<u>:unreadable:*`; security headers in
  vercel.json and server.ts (no script CSP yet). The account is one Redis
  value that grows (studyHistory, practice, tombstones): on 2026-11-28 the
  usage page showed 1.1 MB for it (and 602 kB for 36 chapter texts);
  Upstash free allows 10 MB per request and 100 MB per record, so no
  change of layout yet: look again when it nears ~5 MB;
  undoing a review after a sync leaves its log on the server (minor: stats
  only, and rare since the app syncs on leaving).
- Phase 2: done in 7.24.3: e2e flows (sign in, read and make a card,
  review, lesson pause/resume, two devices). They found that a review's
  ratings synced only at the session's end: the app now syncs when it goes
  to the background (useAppLogic `syncWhenLeaving`). 7.25.0: driving's
  audio engine is components/driving/useDriveAudio.ts (`useDriveAudio`,
  `useWakeLock`; the order of ways is services/drivingMode
  `utteranceWays`); e2e/driving.spec.ts fakes `speechSynthesis`. Still
  open: e2e for themes (needs faked AI).
- Phase 3: one review engine done in 7.25.0: the lesson's review stage
  renders StudyView (`onRated`/`onUndone` keep `SavedStudyLesson.ratings`,
  `finishLabel` «ادامهٔ جلسه»; studyLesson `unratedCardIds`,
  `reviewStageResult`, `withoutLessonRating`). StudyView restarts its
  session when its `cards` prop changes: keep that array fixed. 7.26.0:
  the device side of the sync is services/localSync.ts (`readLocalRows`,
  `applySyncRound`, `deviceSyncDeps`, `SYNC_DB_TABLES`); useAppLogic keeps
  only when to sync and the screen state. Errors are kept on the device
  (services/errorLog.ts, localStorage `lc_error_log`, installed in
  index.tsx; console.error is wrapped) and shown on DiagnosticsView
  «گزارش خطاهای برنامه» with a report to copy: when the user reports a
  problem, ask for that report. The user uses lessons, driving mode
  and thematic bundles every day (2026-11-28): keep all three, make them
  sturdy rather than remove any.
- Smaller bugs found in the review were fixed in 7.24.3 (MicroStory audio,
  driving card order `driveCardIds`, cache refresh offline guard, lesson
  cloze items fixed per stage, MediaSession cleared). 7.25.0: Today for
  an account with no cards, a sync right after the session check at start.

## Open ideas (ask the user before starting)

0. Offered and not yet built: more question types mixed into the quiz
   (Persian meaning → word, word → meaning, hearing the word → choice), on
   top of the `practice` log; a quiz of the review's "still hard" words.

1. Ask how 7.11–7.17 feel in daily use: the daily cap (15), the «خودکار»
   review, a tap without AI, listening, subtitles.
2. Telegram works live; the 7.19.0 messages (book lines, evening reminder,
   the `?read=1` button) have only run against fakes: ask how they arrive.
   Only if the user asks: a choice of hour for the
   daily message (needs an hourly cron, which Vercel Hobby does not allow,
   or an outside cron service).
3. Pronunciation has not yet been tried with a real voice and a real Gemini /
   OpenRouter key on the deployed site; ask the user how it went.
