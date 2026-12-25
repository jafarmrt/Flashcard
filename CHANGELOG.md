# Changelog

All notable changes to this project will be documented in this file.

This file is the one place a version is written: the app reads its version,
the changes page and the "new version" notice from the newest entry, and a
test keeps `package.json` on the same version. Every change that reaches
users gets an entry here in the same commit, as
`## [x.y.z] - YYYY-MM-DD - Title` with `- **Label:** text` items: a new
feature raises the middle number, fixes alone raise the last one.

## [7.39.0] - 2026-12-25 - Every Meeting of a Word in Your Books
- **Reading counts:** A word with a card was noted only the first time you met it in a book. Now every section you finish notes which of your words were in it, and which of them you read without looking at their meaning.
- **What counts as looking:** Tapping the word, its meaning written above it, an open translation of its paragraph, and the section the card was made in. A section you listened to in driving mode is counted as heard, not as read.
- **On the card:** The answer in a review says how many sections you met the word in, how many times without looking, and shows the newest sentence next to the first one. The gap to fill now comes from that newest sentence, so it is not the same sentence every time.
- **At the end of a section** you are told how many of your words were in it, and «پیشرفت» has the totals.
- **Your schedule does not change by it:** Passing over a word does not prove you know it, so meetings are shown and never rate a card. Counting starts now; a section read before counts when you read it again.

## [7.38.0] - 2026-12-22 - One Form for Pronunciation, Meaning and Style
- **Pronunciation in one form:** Every card's pronunciation is IPA between slashes. Merriam-Webster often gives only its own respelling ("ri-ˈlək-tənt"), which was saved as if it were IPA; it is now written in IPA (/rɪˈlʌk.tənt/).
- **Persian meanings written one way:** Persian ی and ک instead of the Arabic letters, the half-space where it belongs, «،» between meanings, and no full stop at the end. The words themselves do not change.
- **Search that finds the card:** «می‌رود» is found however you type it, with a half-space, a space or nothing between, and with Arabic letters. The words list, the book's words, podcast, lesson and thematic bundles all search this way.
- **Style as three choices:** How formal a word is, British or American, and how common it is were one free text. They are now three choices on the card, with room for a short explanation, and the words list can be filtered by them.
- **Filters you can read on the phone:** The words list's filters were squeezed to bare arrows beside the search box. They now stand two in a row under it.
- **Old cards, after the report:** As before, the words list shows what would change and changes nothing until you press the button. The style choices are read from the text your cards already have; «بهبود» fills the rest.

## [7.37.0] - 2026-12-22 - Tidier Cards, with How a Word Is Used
- **One spelling for a card's fields:** A noun could be "noun", "n." or "N." on different cards, and the app took them for different things: the quiz's wrong choices were no longer of the same kind as the word, and verbs landed among the names in thematic bundles. The part of speech is now one of nine, picked from a list and shown in Persian, whatever source filled the card.
- **«عبارت» as a kind of its own:** Every term of several words that was no idiom was called a phrasal verb. That name is now for verbs only; "civil war" and "in advance" are «عبارت». Words added in bulk get their kind too.
- **Old cards, after you have seen the report:** The words list tells you when cards are not in the standard form and shows what would change. Nothing changes before you press the button; the account is synced and a backup file is saved first. Where the part of speech is not clear, you pick it.
- **How a word is used:** Cards can hold patterns such as "depend on sth" and "avoid doing sth", and whether a noun is countable. New AI cards come with them; for older cards choose «الگوی کاربرد» in «بهبود».
- **Translations of the examples:** Behind a tap in a review, so the English is read first.
- **Irregular forms:** go, went, gone; child, children; good, better, best. The app knows them itself, so they show on old cards too, without AI.
- **Cards written with sth or sb are found in books:** A card for "decide sth" is now the card of "decide" in the reader.
- **CSV:** A definition or example with a ";" in it comes back whole, "a=b" expressions keep their meaning, and a kind written with a capital letter is read.

## [7.36.4] - 2026-12-22 - Lighter Sync, More of the Book on the Screen
- **Far less data while driving and in lessons:** Every small step (a card rated, thirty seconds of a book heard) started a sync that read and wrote the whole account. During a sitting (reading, review, lesson, driving) changes now wait on the device and go together every five minutes, and at once when you leave the screen or the app.
- **More text on each screen of the reader:** Lines stood far apart to leave room for the meanings above words. They are closer now, with the same type size and the meanings still clear of the line above, and the page's side margins are smaller on the phone.
- **Start buttons in reach:** The start button of driving mode, the podcast and a lesson was one to two screens down. It now stays at the bottom of the screen while the choices scroll behind it.
- **The podcast says why:** When the AI does not write an episode the reason is shown, over the button, and trying again no longer leaves another copy of the same short episode in the list.
- **Books from Project Gutenberg** come in without the site's notice and its long licence at the end, with the book's own title.
- **Small things:** The installed app's top bar has the app's green instead of the old purple, and the text of the upload box keeps clear of its edges.

## [7.36.3] - 2026-12-22 - PDF Chapters as in the Book
- **A chapter's big first letter no longer mixes up its lines:** In many printed books the first letter of a chapter is two or three lines tall. The lines beside it were read as one, word by word mixed («Mmornings, save upon those…»). The letter now goes back to its word and every line stays whole.
- **The real chapters of a book in parts:** A PDF whose contents list parts with chapters under them came in as a few huge "chapters" (a 350-page book as nine, one of them over a hundred sections). A long part is now divided by the chapters listed under it, and a chapter that begins in the middle of a page begins there.
- **Contents pages and notes:** A PDF without bookmarks no longer gets every chapter twice (once from its own contents page), and a book's endnotes and bibliography are offered unticked.

## [7.36.2] - 2026-12-22 - Closer to Hand on the Phone
- **Rating buttons always on the screen:** On a card with everything filled in, «دوباره / سخت / خوب / آسان» were two to three screens down, a long swipe for every card. They now stay at the bottom of the screen while the answer scrolls behind them, in a review and in a lesson.
- **No long silence while driving with the AI voice:** On a weak signal, driving mode and the podcast could be silent for over a minute, waiting for a voice that did not come. After ten seconds the sentence is now read with the phone's own voice and the next ones follow without waiting; the AI voice takes over again as soon as it answers.
- **The tapped word stays in view:** A word tapped in the middle of the screen could end up behind the sheet with its meaning. The page now moves it above the sheet, wherever it was.
- **A repeated word is where you tapped it:** Tapping a word that the section had already shown the meaning of, but in another place, kept its first place: the page did not move, the word could stay under its sheet, and «read from here» began at the first one. It now goes by the word you tapped.

## [7.36.1] - 2026-12-22 - Opens Offline, and No Review Lost
- **The app always opens without a connection:** When a new version was out and the app was opened once on a slow connection, the next open without a connection was an empty screen: the new page had been saved without its files. Now a new page replaces the saved one only once all its files are saved too, so the last version that is complete always opens. A freshly installed app opens offline after its first visit (it needed a second one), and all its screens come with it.
- **A review and an edit of the same card are both kept:** When a card was reviewed on one device (or in Telegram) and changed on another before the two had synced, the later change won whole: a corrected meaning put the card back to its schedule from before the review, and a review undid the correction. Now what a card says and when it comes back are merged separately, each from the device that changed it last. A word missed in a quiz on an old copy brings the card back tomorrow without undoing the review.
- **Answers that change nothing no longer count as changes:** «خوب» on a card that is not due yet keeps its schedule, but marked the card as changed, which could win over a real change made elsewhere.

## [7.36.0] - 2026-12-07 - Books from PDF
- **PDF books in the library:** «فایل کتاب» now takes a PDF as well as EPUB, TXT and subtitles. The text is read on this device (the file never leaves it) and cleaned before it becomes a book: page numbers, running headers and footers (the book's or chapter's name over every page) and footnotes are left out, note markers (a small raised ¹) are taken out of the sentences, words broken at the end of a line are made whole again («con-tinue» → «continue», while «well-known» keeps its hyphen), and lines are joined into paragraphs, also where a paragraph goes on over the page.
- **Chapters and pages:** Chapters come from the PDF's own contents (bookmarks) when it has them, otherwise from headings such as «Chapter 3». Before adding, you see how the text begins once cleaned, and can keep only some pages (to leave out a preface, the contents or an index). A page in two columns is read down the left column, then the right.
- **Text PDFs only, for now:** A PDF that is pictures of pages (a scan) has no text to read; the app says so instead of making an empty book.

## [7.35.3] - 2026-12-01 - The AI Voice, at an Even Pace
- **Requests to the voice service go out spaced:** Saving a section or a chapter, reading aloud, driving mode and making a podcast file sent their requests to the AI voice as fast as each answer came back, until the service refused one for asking too often. Now they go out at least a second and a half apart; when the service still says "too many", the gap doubles (up to 20 seconds) and comes down again little by little while it answers. A chapter takes a little longer to save and no longer stops halfway. Pieces already on the device play at once, without waiting.

## [7.35.2] - 2026-12-01 - Saving the AI Voice Goes On
- **Saving a section's voice no longer stops halfway:** With a voice that makes no MP3 (Gemini's voices on OpenRouter), every piece was asked twice, and when the service refused one for a moment after several pieces (too many requests at once), the save stopped with a message about MP3 that said nothing of the real reason. Now such a voice is asked once per piece in the format it makes, a passing refusal is waited out and the same piece tried again (up to three times, with a note while it waits), and a lasting error shows its own reason. Pieces already saved stay; pressing again goes on from where it stopped.

## [7.35.1] - 2026-11-30 - Light on the Server
- **The app opens when the server cannot answer:** On 2026-11-30 the app's online storage was suspended for using up its monthly allowance, and the app opened on the sign-in page. Now, when the server cannot answer, the app opens on this device's own books and cards, says that the server is not answering, and syncs once it is back. Only a real "sign in again" signs you out.
- **Far less traffic per sync:** Every sync read your whole account (1.2 MB) from the storage, twice (once only to check that the account exists), and wrote it back when something changed. The account is now stored compressed (about a quarter of the size), the check reads nothing of it, and a sync with nothing new is answered from a few bytes.
- **Fewer syncs:** A review synced after every card. Automatic syncs now wait at least 20 seconds after the one before; leaving the app still syncs at once.

## [7.35.0] - 2026-11-29 - Multi-Voice Screenplay Reading and Stage Direction
- **Distinct voices and acting style for characters:** In books and transcripts written with speaker tags and audio cues (such as `[VICTOR]:`, `[ DANIEL / TROY]:`, `[MUFFLED]`, `[NORMAL AUDIO]`), AI read-aloud in the reader and in driving mode no longer reads those brackets aloud. Instead, the narrator keeps your chosen voice while each character gets a consistent voice of their own across the book, grouping rapid two-person exchanges smoothly and shifting delivery tone when cues like `[MUFFLED]` and `[NORMAL AUDIO]` appear.
- **Human vocal cues kept, technical labels skipped:** Expressive human sounds (`[LAUGHS]`, `[GASPS]`, `[BREATHING HEAVILY]`, `[PANTING]`, `[CHOKES]`) are performed naturally in the character's voice, while technical or unintelligible tags (`[SPEAKING INDISTINCTLY]`, `[MUSIC]`, `[STATIC]`) are silently skipped. When falling back to the device voice or a single-voice model, all speaker headers and brackets are stripped cleanly.
- **Cleaner screenplay layout and word extraction:** In the book reader, inline dialogue turns break onto clean lines with typographic speaker headers and muted italic stage cues (without coloured underlines on stage tags), and word lookups, pre-reading, and vocabulary extraction strip speaker names and stage brackets beforehand so only real words and clean sentences become cards.

## [7.34.0] - 2026-11-29 - Library Extraction, Podcast Control, and Deeper Lessons
- **Extract words straight from your library:** «استخراج از متن» now connects directly to your books, articles, and texts («از کتابخانهٔ من») alongside pasted text, and every book or chapter page in «کتابخانه» has a shortcut to open it there. Pick the book, the chapter, and whether to scan the whole chapter, unread sections, or a section range; saved cards go to the book's deck and record the exact chapter, section, and sentence where each word appeared.
- **Better control while reviewing extracted words:** Listen to any extracted word or sentence before saving, assign a thematic bundle («بستهٔ موضوعی») to the whole batch or individual words, or mark familiar words «بلدم» (with instant undo) so they are never suggested again.
- **Choose and edit your podcast words:** Before making a podcast episode, pick where the words come from («پیشنهاد هوشمند», a thematic bundle, a book, or a deck) and open the word list to remove words, swap any word one by one for the next candidate, or search and add a card of your choice.
- **Lessons with a fresh context and active recall:** Before starting a 30, 45, or 60 minute lesson, you can choose the word source (smart mix, a book, or a thematic bundle) and preview or adjust the session's words. Lessons now include «متن تازهٔ هم‌بافت»—a new cohesive short passage weaving the lesson's words into an unseen situation—followed by active typed and audio recall («تثبیت فعال املایی و شنیداری») with progressive letter hints instead of upfront multiple-choice buttons.

## [7.33.1] - 2026-11-29 - Deleted Cards Take No Room
- **Deleted cards are emptied:** A deleted card kept its meaning, definition, examples, collocations and notes in your account for good; 180 of them were about a third of the card rows. Now it keeps only the mark that it was deleted, so every device still deletes it. Cards, notes, theme exercises, lessons and podcast episodes deleted before are emptied on the server at the next sync, and on your devices after it. Nothing you can see changes.
- **«حجم داده‌ها»:** The podcast row of the table has its Persian name.

## [7.33.0] - 2026-11-29 - A Shorter Today
- **«امروز» in two screens:** On a phone «امروز» was more than three screens long; it is now about two. The book comes first, then the review with one button («شروع مرور»); flip, cloze, the four-choice quiz, choosing cards and the size of each round are under «روش‌های دیگر». The lesson card is three short buttons (۳۰، ۴۵، ۶۰ دقیقه) instead of three large boxes; what each holds shows when you hold the pointer on it.
- **No review twice:** «برنامهٔ امروز» no longer lists the review that has its own card right below; it shows only what has no card of its own (pronunciation practice).
- **Inside:** The reader's note sheets and the marks under words moved into their own parts of the code, with their own checks, so changes to the reader are safer.

## [7.32.0] - 2026-11-29 - Your Data, Kept Right
- **Settings merge between devices:** Each setting now keeps the time it was changed, and two devices that changed different settings both keep their change. Before, the device that changed any setting last replaced all of them, so a word marked «نشان» while driving could be lost to a theme changed on the laptop.
- **Type size per device:** The reader's type size is no longer copied between devices: the phone and the laptop each keep their own.
- **Backups hold settings and profile:** The backup file now also holds your settings (never your keys) and your profile. Restoring fills only what this device has not set; nothing you set here is replaced.
- **Deleted means gone:** A deleted note, translation, theme exercise or lesson keeps none of its text in your account (only the mark that it was deleted, so every device deletes it too). A deleted book's chapter texts are removed from the server, and texts left there by books deleted before are removed when you open «گزارش مصرف».
- **Another account on this browser:** When someone else signs in here, the last account's AI voice of its books, podcast files, "what happened so far", error log and reminders are cleared too, not only its data.
- **«پیشرفت» counts your practice:** A new panel shows the last 30 days' lessons and their minutes, how often your first answer in quizzes and listening was right, and how many reviews were done in the app, in lessons and in Telegram.
- **Back goes back:** «برگشت» on a screen now returns to the screen you opened it from: «نمایه» and «تغییرات نسخه‌ها» opened from «من» go back to «من», and leaving driving after editing a card no longer lands on «امروز».
- **Smaller:** Words heard in the podcast or while driving are kept on this device for the day, not as rows in your account; "what happened so far" keeps the newest 20.

## [7.31.0] - 2026-11-29 - Reading Without Wrong Turns
- **«ادامه» goes on where you are:** After finishing a section, «ادامه» now opens the next unfinished section after it, in the same chapter and then in the chapters after; only then one you skipped before it. It used to send you back to the first unfinished chapter, a preface you never meant to read.
- **Your card only for the same word:** A word in a book is no longer taken for another word's card because it looks like one of its forms: «ground» is not «grind», «evening» is not «even», «seed» is not «see», «news» is not «new». The card's part of speech decides which endings count. This also holds for the colour under carded words, the meaning written above them, and saving a word (a «ground» card is made, not added to «grind»).
- **When the guess is wrong:** A word shown with your card through another form («harbors» with «harbor») has «این واژه نیست؟ معنی از دیکشنری» under it. A word that may be a form of a card but is often a word of its own («ground», «left», «bit») opens the dictionary and offers «شاید شکلی از … باشد: کارت خودت».
- **Sentences:** A sentence no longer ends after «Mr.», «Dr.» or «St.», nor in dialogue such as “Why?” he asked. New books are cut into sections that end at a paragraph's end when the section is already well filled, instead of in the middle of the next paragraph.
- **A saved translation does not hide the word:** Tapping a word inside a kept translation shows the word's meaning again, with «ترجمهٔ ذخیره‌شده» in its sheet; it used to open the translation, and the meaning was one more tap away. Your own comments still open first.
- **Hard words before reading are only shown:** The words shown before a section («پیش‌خوانی») are no longer ticked for cards, so leaving the section asks nothing; «+ کارت» in a word's sheet makes its card.
- **Driving starts from the newer spot:** When you read a book on the phone after the last drive, driving mode starts where you read, not where you last listened; the same section keeps the exact sentence where listening stopped.
- **Faster «+ کارت»:** Making a card while reading no longer reads every table of the app again.

## [7.30.0] - 2026-11-29 - Learning That Counts Right
- **A miss outside a review no longer erases a word:** A wrong choice in a quiz (in practice, in a lesson or in a thematic bundle) or a word not caught in listening used to count as «دوباره» in the review, again for every miss, so a word learned weeks ago could drop to a few days. Now it only brings the card back tomorrow (unless it is due sooner) and keeps what you had learned; the review then decides.
- **A carded word looked up while reading:** When you tap a word in a book that already has your card, the card comes back in tomorrow's review: looking it up was a sign it was not there yet.
- **Answering a card before its day:** «سخت»، «خوب» and «آسان» on a card that is not due yet keep its schedule (before, «سخت» pushed it later); «دوباره» still counts. The buttons now show the days left before it comes back.
- **Telegram follows the app:** A card already reviewed in the app today is no longer pushed further by an answer in Telegram; the day is your own day (Tehran), not London's, so a card due tomorrow is not asked this morning; and new words in Telegram count against the app's daily limit of new cards.
- **Where each answer came from:** Each review answer now records whether it was given in a review, a lesson or Telegram, and its time.
- **Heard words:** The podcast and driving mode now note the words you heard, and the next podcast picks other words first.

## [7.29.0] - 2026-11-29 - Read It, Seek It, Everywhere
- **The script on screen:** «متن» shows an episode's whole script, section by section; while listening, the line being heard is marked and kept in view, and a tap on any line plays from there.
- **Listening, not only driving:** «گوش دادن» opens a player for anywhere but the wheel: a bar to go to any moment, ten seconds back, ten or thirty seconds on, and the speed (۰٫۷۵ to ۱٫۵). «رانندگی» keeps the dark screen with three big buttons. Headphones and the car's buttons can go back and forward ten seconds.
- **One sound file:** With the AI voice, «ساخت فایل صوتی» makes the whole episode one file on the device. Every second can then be reached exactly, it plays without the internet, and «ذخیرهٔ فایل» saves it to listen in any player. (The device's own voice cannot be recorded: with it the times are estimated and a jump starts the sentence it lands in.)
- **On every device:** Episodes, their scripts and where you stopped listening now sync between your devices; an episode deleted on one is gone on the others and leaves nothing of its script in your account. The newest 20 are kept.

## [7.28.0] - 2026-11-29 - A Podcast of Your Own Words
- **«پادکست واژه‌ها»:** An episode of 15 or 20 minutes made from your own cards, for listening in the car, entirely in English. The words are the ones closest to being forgotten (words you missed in quizzes, due reviews, a few new ones). Open it from «من» or from driving mode.
- **Four ways to tell it:** «داستان» (one story with all the words, then word by word, then recall and a retelling), «گفت‌وگوی دو نفره» (a host and a guest talk with the words, explain them and quiz each other; two different voices with Gemini), «مربی واژه» (simple meaning, examples, word partners and a mistake to avoid for each word) and «از کتاب‌های من» (your own book sentences, explained and retold).
- **Persian only when you want it:** «معنی فارسی بعد از هر واژه» adds your card's Persian meaning after each word; off, the episode is English from start to end.
- **Remember, not just hear:** Recall questions leave a few seconds of silence to answer in your head before the answer comes.
- **Hands-free:** Three big buttons (previous section, pause, next section) that the car's buttons also work, the screen kept on, the spot kept where you stopped, and «نشان» to mark a word for after the drive. «آماده‌سازی صدا برای بی‌اینترنت» makes and keeps an episode's AI voice at home, so it plays in the car without the internet.
- **Without AI:** When no AI service answers, a shorter episode is made from the cards themselves (the word, its definition, your book sentence and a recall pause).

## [7.27.0] - 2026-11-29 - What Your Account Is Made Of
- **The size of each part of your account:** «گزارش مصرف» › «حجم داده‌ها» now shows what the account's record on the server is made of: the review history, cards, practice answers, where words appear in your texts and the rest, each with its size, its share, its rows and how many of them are deleted. How the account is stored will be changed by what actually takes the room.

## [7.26.0] - 2026-11-28 - Errors You Can Send
- **«گزارش خطاهای برنامه»:** Every error the app runs into on this device (a failed sync or save, an AI or dictionary call that went wrong, anything unexpected) is now kept, up to 100, newest first, a repeated one counted instead of listed again. They are on «وضعیت و عیب‌یابی», and «کپی گزارش برای ارسال» copies them as one plain-text report to paste in a message. They stay on this device unless you send them; «پاک کردن فهرست» clears them.
- **For development:** The browser's side of the sync (reading this device's rows, writing what the server sends) moved out of the app's main logic into a module of its own, unchanged.

## [7.25.0] - 2026-11-28 - One Review, Wherever You Review
- **The lesson's review is the review you know:** A timed lesson's review step is now the app's own review screen, with all its rules: a card you missed comes back after ten others, a new card is asked twice, a typed meaning is checked, «واگرد» undoes the last answer, and the review modes are there. The lesson had a simpler copy of its own without any of them. Its end screen has «ادامهٔ جلسه», which goes on to the lesson's quiz; a lesson left in the middle still asks only the cards not answered yet.
- **More room on a phone during a lesson:** The list of the lesson's steps is left out on a small screen (the line at the top names the step you are on), so the card and its button are in view.
- **Driving mode, sturdier:** Its audio is now one piece of its own, and a pause or a skip no longer leaves the cut-off sentence waiting in the background.
- **Today for a new account:** With no cards yet, Today says where cards come from, instead of a review box with sizes and modes for zero cards.
- **Up to date at once:** Opening the app now fetches what your other devices changed right away, instead of two seconds after the app has loaded.
- **For development:** A sixth check runs driving mode in the browser with the device's voice replaced, and the lesson check goes through the review, a pause and on to the quiz.

## [7.24.4] - 2026-11-28 - No One Can Lock You Out
- **Your own browser is not locked out:** Twenty wrong passwords lock an account's sign-in for fifteen minutes, and until now that kept the owner out as well: anyone who knew the account name could do it again and again. A browser that has signed in to the account before now keeps a mark of it and may still sign in with the right password while the lock lasts; other browsers wait.
- **Guesses sent all at once are all counted:** Failed sign-ins sent at the same moment were counted as one. They are now counted one by one, so the lock comes after twenty, however they arrive.
- **For the server:** A sync's lock on the account outlasts the longest a function may run, and every request to the cloud store gives up after 15 seconds; Telegram link codes and keys kept aside after a change of secret now expire on their own; every page carries headers that keep other sites from framing the app and limit what it may use of the device (only the microphone).

## [7.24.3] - 2026-11-28 - Reviews Reach Your Other Devices Sooner
- **A review in progress is sent when you leave the app:** Ratings made in a review were sent to the server only when the review ended. A phone locked or closed in the middle of a review kept them until it was opened again, and another device meanwhile asked the same cards from the old schedule. What changed is now sent as soon as the app goes to the background.
- **Driving mode keeps its cards in order:** The order of a drive's cards is fixed when it starts. After a sync it could repeat or skip cards, and the bookmark button could flag a word other than the one being spoken. When the drive stops, the lock screen and the car's display no longer show it as playing.
- **The micro-story stops when you leave it:** Its AI audio went on playing after going back, when the story was a saved one.
- **«تازه‌سازی کش برنامه» only when the server answers:** Offline, or on a network that blocks the site, it removed the files the app opens with, and the app could not start until the connection came back. It now leaves them and says why.
- **Lesson sentences hold still:** The choices of a lesson's fill-in sentences no longer reshuffle while you answer, and a lesson whose words have no sentence to fill in can still be finished.
- **For development:** Five checks run the app in a phone-sized browser on every push (sign-in, reading and making a card, a review, a paused lesson, two devices on one account).

## [7.24.2] - 2026-11-28 - Room for More Saved Speech
- **2 GB of saved AI speech:** Read-aloud audio kept on this device may now take up to 2 GB (about 11 hours), instead of 300 MB. The pieces played least recently still go first when it is full.

## [7.24.1] - 2026-11-28 - Safer Sync, Lighter Driving, Honest Lessons
- **A review that lost on the server comes back:** When the same card was changed on two devices and the server kept the other one (a phone whose clock runs a little slow, for one), the device that lost kept its own version for good, and the card had two different schedules. It now gets the server's version on the same sync.
- **Finished sections and listening spots reach the server:** A chapter's finished sections, minutes read or listening spot that met a newer copy from another device stayed on this device only. They are now sent.
- **Whole books upload at once:** A book's chapter texts went up 20 per sync, so chapters 21 and on of a long book could not be read on another device for a while, and signing out did not warn about them. All of them go up now, and signing out counts them.
- **Driving mode saves less often:** The listening spot was saved, and a full sync started, after every sentence. It is now saved when the section changes, every 30 seconds, and when playback pauses or stops. Listening on one device no longer brings back an older reading position from another. AI speech no longer piles up in memory during a long drive.
- **Kept AI speech has a size limit:** Saved read-aloud audio is kept within 300 MB (it was limited only to 5,000 pieces, which could be gigabytes), least recently played first. The app also asks the browser to keep its storage when the phone runs low on space.
- **A lesson rates each card once:** Resuming a paused lesson asked again the cards already answered and rated them a second time; a miss in the lesson's quiz rated a card already reviewed minutes before. Each card is now rated once per lesson, a lesson keeps to the daily limit of new cards, grammar cards are left out, and the lesson clock no longer goes back after every sync.
- **For the server:** A failed sign-in with a name that has no account no longer leaves a record in the store, records of failures expire, overlong names and passwords are refused at once, and requests are limited to 10 MB. A CI check runs the types, tests, lint and build on every push.

## [7.24.0] - 2026-11-27 - Daily Timed Study Lessons, Bounded Reviews, and Smooth AI Speech
- **«جلسهٔ آموزشی زمان‌بندی‌شده» (30, 45, or 60 minutes):** Build a structured daily lesson from your own flashcards (`۳۰ دقیقه`، `۴۵ دقیقه`، `۶۰ دقیقه`) combining active FSRS review, a mixed four-choice quiz, and contextual sentence consolidation prioritizing words that stayed hard. Every lesson is recorded under its calendar day (`studyLessons`, synced across devices and backups) so you can resume, inspect its words, re-review, or re-test any day's lesson.
- **Bounded word-count rule on every review & cleaner menu:** Removed the standalone «مرور» link from the side menu (since Today already hosts review) and enforced a clear per-session word limit (`۱۰`، `۱۵`، `۲۰`، `۳۰` واژه در هر نوبت، حداکثر ۵۰ کارت) across Today, custom setup, deck, book, and bundle reviews so no review ever dumps an unbounded queue of words.
- **Smooth AI speech playback without mid-line restarts:** Isolated active book and card playback in «حالت رانندگی» from background progress saves and auto-sync refreshes, preventing AI-generated audio from cutting off and restarting from the beginning of a sentence.
- **Automatic PWA shell update check:** Bumped the Service Worker cache (`v5`) and registered `updateViaCache: 'none'` with foreground update checks so mobile installations pick up newly deployed builds promptly.

## [7.23.0] - 2026-11-27 - Audiobook Chapter Picker, Saved AI Voices, and Saved Bundle Exercises
- **Audiobook chapter & section picker + exact resume:** In «حالت رانندگی», choose any chapter (such as Chapter 3) and any section directly from an interactive audiobook picker with completion badges, jump chapters or sections mid-playback via «فصل و بخش», and resume next time from the exact chapter, section, and sentence where listening stopped (`Source.audioPosition`, synced across devices and backups).
- **Persistent AI speech cache without paying twice:** All AI-generated read-aloud audio (OpenRouter and Gemini) is stored in IndexedDB (`LinguaSpeechCache`, up to 5,000 pieces) as universal byte buffers with normalized keys and shared chunk boundaries across Reader, Driving Mode, and Micro-Story playback, alongside one-tap «ذخیرهٔ صدای این بخش» and «ذخیرهٔ صدای کل این فصل» pre-download controls.
- **Saved thematic bundle exercises & anti-repetition:** Micro-stories (`داستانک هم‌بافت`) and close-word drills (`تفکیک واژه‌های نزدیک`) are automatically saved and synced in `themeExercises` so you can replay any past exercise without calling AI again, while new exercises prioritize unseen words/pairs and exclude previously generated scenes and sentences.

## [7.22.0] - 2026-11-26 - Driving Mode, Thematic Bundles, and Vazheh-Khwan Identity
- **«حالت رانندگی»:** Hands-free continuous book listening across section and chapter boundaries plus eyes-free audio vocabulary review (English word and sentence, silent thinking pause, Persian or fallback meaning, and repeat) without altering FSRS schedules, paired with steering-wheel `MediaSession` controls and screen Wake Lock.
- **One-tap driving bookmarks (`نشان‌های رانندگی`):** A giant one-tap button bookmarks the current book sentence or flags the current card without stopping playback; after driving, Today and Driving Mode show a review tray where any word in a bookmarked sentence can be looked up and turned into a card.
- **«بسته‌های موضوعی» (thematic word bundles):** Group flashcards into multi-dimensional thematic scenes (such as forest, animals, history, or emotion) without moving them out of their book decks, with human-approved AI batch sorting, scene-role grouping, cohesive micro-story cloze passages (`داستانک هم‌بافت`), and close-word nuance drills (`تفکیک واژه‌های نزدیک`).
- **Editorial «واژه‌خوان» identity:** Warm archival paper (`#F7F5F0`), library forest green (`#1F6E58`), deep night mode, `Literata` book typography for English headwords and sentences, full Persian sign-in and unified Persian terminology (`واژه‌خوان`, `واژه‌های دیرگیر`, `تمرین و آزمون`), and clean unboxed card metadata.

## [7.21.0] - 2026-11-26 - Mixed Quizzes, Diagnostics, and Safer Sync
- **Mixed four-choice quizzes:** The four-choice quiz now mixes sentence gaps from your books with Persian-to-English, English-to-Persian, and audio-to-meaning questions (or stays on book sentences alone when chosen), while still recording every answer by its English word in «اشتباه‌های من».
- **Quiz the words that stayed hard:** When a review finishes with «هنوز سخت» words, «آزمون چهارگزینه‌ای از همین واژه‌ها» opens a quiz of just those cards right away.
- **«وضعیت و عیب‌یابی»:** A troubleshooting page in «من» and Settings shows your sync revision, unsent cards, reviews, chapter texts and keys, live service checks, plain Persian explanations for recent network, region, key or quota errors, offline cache status with a safe «تازه‌سازی کش برنامه» refresh, and an app install guide.
- **Edited chapters across devices and backups:** Chapters edited on another device or in a newer backup file are now re-fetched in the background, exported in full backups, and restored without losing reading progress.
- **Safer reviews, offline cache, and sign-out:** Undoing a new card's first confirmation in a review asks it twice again, ending a review no longer re-stamps untouched cards, the service worker falls back to the offline page on server 5xx errors with true least-recently-used cache order, and «خروج از همهٔ دستگاه‌ها» revokes AI, speech, and page-fetch endpoints at once.

## [7.20.0] - 2026-11-23 - A Quiz That Teaches When You Are Wrong
- **A hint and a second try:** A wrong choice in the four-choice quiz no longer gives the answer away. The word you picked shows what it means, a hint comes (the Persian meaning of the right word), and you choose once more. The card still counts as not remembered.
- **Both words, side by side:** After a wrong answer the right word and the one you picked stand together with their meanings, from your own cards, and every choice shows its meaning. «چرا؟» asks the AI, only when you want it, to say in a line or two why one fits this sentence and the other does not.
- **Mistakes come back:** A question you got wrong is asked once more at the end of the same quiz. The quiz ends with the list of what went wrong (the word, its meaning, what you picked instead) and «دوباره همین‌ها», a new quiz of just those words.
- **Your answers are kept:** Every first answer in the quiz and in listening practice is now saved with your account and synced: the word, right or wrong, and what you picked instead. They are in the full backup too.
- **«اشتباه‌های من»:** A new tab in practice lists the words you keep getting wrong, what you take them for, and the pairs you mix up, with a quiz made of them. A word leaves the list after two right answers in a row. A word with no usable book sentence is asked from its meaning there.
- **Better choices:** A word that already stands in the sentence is never offered as a choice, and two words with the same meaning are not offered against each other.
- **Closer at hand:** Today's review box has «آزمون چهارگزینه‌ای».

## [7.19.0] - 2026-11-21 - Back to the Book
- **The book starts in Telegram:** The morning message now opens with your book: «کجا بودیم» (the last lines you read), the first lines of the next section and how few minutes it takes, with «ادامه در برنامه», which opens the app on that very page. The day's words follow as before. In the bot, /read sends it any time.
- **An evening reminder, only when needed:** On a day when you finished no section, one short message comes around 7 in the evening with the first lines of the next section. On a day you read, nothing comes. Both can be turned off in Settings › Telegram; /stop stops every automatic message.
- **One small thing first, on Today:** Today now starts with «فقط همین یک بخش»: where you were, the first lines of the next section, about how many minutes, and one button. The plan below it keeps the cards and the pronunciation.
- **Read what you are after:** With nothing in progress, Today invites you to bring what you want to read yourself: a book, an article, or the subtitles of the next episode of the series you are watching.
- **For the server:** A second daily cron (`/api/telegram?cron=evening`) sends the evening reminder on Vercel. The button uses the address the bot is called at; a server that polls Telegram can set `APP_URL`.

## [7.18.0] - 2026-11-21 - A Page That Is Mostly Text
- **The text first:** The reader's top is now one slim bar: back, the title, read aloud, type size and «⋯». Sections, the reading voice, the section's hard words, grammar marks, the colour guide and editing the text are in «⋯». On a phone the first screen shows about nine lines of text; it showed three.
- **Nothing under the paragraphs:** The two links under every paragraph are gone. A paragraph's translation and «از اینجا بخوان» are in a word's sheet; a translation you kept still shows under its paragraph.
- **Grammar marks off until you want them:** The dotted lines under grammar structures are off by default («⋯» or Settings turns them on).
- **«+ کارت» makes the card:** One tap on «+ کارت» in a word's sheet makes its card at once; there is no second «ساخت کارت». (Words from "find hard words" are still ticked in their list and made together.)
- **Review without typing on a phone:** In «خودکار» on a touch screen, the gap in the book's sentence is filled in your mind and then checked against the answer, instead of opening the keyboard for every card. «جای خالی» as a chosen mode is still written.
- **Your word in bold:** In a card's sentences during a review, the word under review is bold.
- **A reminder to back up:** Today says so quietly when you have never saved a backup or the last one is over a month old; Settings shows when the last one was made on this device.

## [7.17.1] - 2026-11-21 - Fixes From Reading on a Phone
- **The next section opens at its top:** After «پایان این بخش و بعدی» the next section opened scrolled to its last lines; it now opens at the first line.
- **«+ کارت» in sight:** On a phone the word's sheet is half the screen and «+ کارت» sat at its end, out of sight. It is now beside the meaning, at the top. The sheet is shorter too: the sentence, which is on the page itself, is no longer repeated in it on small screens.
- **The word stays in view:** A tapped word that would be covered by its sheet moves up into the part of the page still in view, so you read it in its line while the meaning shows.
- **More new cards when you want them:** When today's cards are done and new cards were kept for later by the daily cap, Today offers «۱۰ کارت تازهٔ دیگر».
- **Fewer requests:** A chapter whose text the server does not have is no longer asked for again after every sync.

## [7.17.0] - 2026-11-21 - Your Week in a Glance
- **This week, on Today:** The «این هفته» box now shows the minutes you read (next to the week before), the new cards and «بلدم» words of the week, and how many of your reviews you remembered, with one line of advice that comes from those numbers (too many new cards for what is remembered, a week with reviews but no reading, reading more or less than last week). No points and no streak: only what happened.

## [7.16.0] - 2026-11-21 - Subtitles as Something to Read
- **Films and series:** «فایل کتاب» now also takes subtitles (.srt, .vtt). Numbers, times, tags and sound notes ([music], ♪) are left out, the lines join into paragraphs, and a pause in the film starts a new one. Read the episode with everything the reader offers, make cards of its words, then watch it.

## [7.15.0] - 2026-11-21 - Listening to Your Books
- **Listening practice:** «تمرین مکالمه و آزمون» › «شنیدن» reads aloud a sentence from your books that holds a word you are learning, and you write what you hear. The sentence then comes back word by word (right, nearly, another word, left out), with a score and whether you caught your word. Hear it again, slower, or ask for a hint (your word and its meaning). The ear learns the same words the eye met in the book.

## [7.14.0] - 2026-11-21 - Learning From the Book
- **Another meaning, another card:** Tapping a word that has a card, «معنی در این جمله» shows what it means in this sentence next to your card's meaning. When it is another meaning («bank» of a river, when your card says the bank for money), «کارت تازه برای این معنی» makes a card of its own for it, instead of adding the sentence to the old card.
- **A quiz from your books:** The quiz now asks the words you are learning in the sentences of your books, with a gap and four of your own words to choose from. It needs no AI and starts at once; the AI writes questions only when your books give too few. A wrong answer counts as forgetting the word, so it comes back in your review.
- **Which book next:** In the library, books not started yet are sorted by how well they fit you, with a word on each («مناسب»، «کمی سخت»…) and «پیشنهاد برای خواندن بعدی» on the best one (for books whose words were measured on their page).
- **Memory and the week ahead:** «پیشرفت» shows how many reviews of learned cards you remembered in the last 30 days (the schedule aims at 90%), how many words you know (grown cards and the «بلدم» list) and are learning, and the reviews of the next seven days.
- **Books offline:** After each sync, the texts of chapters never opened on this device are fetched in the background, so a book added on another device can be read here without a connection.
- **Restoring a backup:** A card that comes back under a new id keeps the places in books where it was met.
- **Fix:** The quiz's "due" cards are the same as the review's.

## [7.13.0] - 2026-11-21 - Your Data, Safe
- **Full backup:** Settings › Data › «ذخیرهٔ پشتیبان» saves the whole account in one file: cards with their review schedule, the review history, books with the text of every chapter, notes, kept translations and the «بلدم» list. «برگرداندن» puts back what is missing or was deleted, and never deletes or replaces anything; a deleted card comes back with its history. (The CSV is still there, for the cards' text only.)
- **No edit lost in a long sync:** When many rows changed at once (deleting hundreds of cards, a device offline for weeks), a sync goes in rounds; a change still waiting for its round could be overwritten by another device's older copy and never sent. Now the two are merged by the server's own rule, so deleted cards no longer come back.
- **A wrong clock does not win:** A device whose clock runs ahead no longer wins every conflict; the server brings such times back to its own clock.
- **"Complete all" asks the AI less:** A card missing only a note no longer counts as incomplete, the AI is asked only for a card with no Persian meaning, a card tried in the last month is not tried again, and a wrong or missing key stops the AI for the rest of the run instead of failing on every card.
- **Sign out everywhere:** Settings › Account › «خروج از همه» signs every device out of the account (a lost phone, a shared computer).
- **Safer sign-in:** Failed sign-ins are counted per account on the server (twenty in fifteen minutes lock it for fifteen), so they no longer start again from zero on each of Vercel's servers.

## [7.12.0] - 2026-11-21 - A Lighter, More Active Review
- **New cards per day:** Today's review brings the cards you are learning first, then at most 15 new cards (Settings › Study › «کارت تازه در روز»: 5 to 50, or no cap). The rest wait for the next days, and Today says how many. Forty words saved from one chapter no longer mean forty extra reviews today and a heap three days later. «ادامه» at the end of a session still takes more.
- **Asked by how well you know it («خودکار», the default):** A new card is flipped; once you are learning it, you have to bring the word back yourself: in the book's sentence with a gap, or from its Persian meaning.
- **Persian to English:** A new review mode shows the Persian meaning; you recall the English word, then see the answer.
- **Asked once more:** A new card you answer right the first time comes back once later in the session, to be sure it was learned and not just seen.
- **"Again" comes back later:** A card you forgot comes back after ten other cards (or at the end), not after four, when the answer was still in mind.
- **Synonyms count:** In the written review, any one of the meanings on the card is right («قصد کردن» for «تصمیم گرفتن، قصد کردن»); Arabic ي/ك and the half space no longer make a right answer wrong.
- **Cramming does not fool the schedule:** Answering «خوب» or «آسان» to a card that is not due yet (a free review of all cards, a book's weakest words) leaves its schedule as it was; forgetting it still counts.
- **Fix:** Editing a section's text no longer ticks off "read today" on Today's plan.

## [7.11.0] - 2026-11-21 - Reading Without Friction
- **A tap is a quick look:** Tapping a word shows the dictionary's meaning at once and no longer asks the AI each time. «معنی در این جمله» under it asks the AI for the meaning in this very sentence; when the dictionary does not know the word, the AI is asked by itself. A structure's word («توضیح برای این جمله») works the same way.
- **Meanings kept:** The AI's meaning of a word in a sentence is kept on this device for three months: tapping it again in that sentence shows it at once, with no new request.
- **Cards only when you say so:** A looked-up word is no longer picked for a card. «+ کارت» in its sheet picks it; leaving the section asks only about the words you picked.
- **One scrolling page:** Book pages are gone; every text reads as one scrolling page per section. The type size moved to the reader's header (A A). «پایان این بخش و بعدی» goes on to the next section, and the chapter's last section ends with what was on the book's end page: how much of the next chapter you know, a review of the chapter's words, and the next chapter. Notes in the list take you to their place on the page.
- **Filling a card again in one step:** Editing a card, «گذاشتن و ذخیرهٔ کارت» puts the picked suggestions in the card and saves it; a second «ذخیره» is no longer needed. (A new card is only filled, as before.)

## [7.10.0] - 2026-10-31 - Delete the Cards You Choose
- **Choose cards to delete:** On the cards page, «انتخاب» puts a box beside each card; tick the ones you want gone (or a whole page at once) and press «حذف». Only cards in the list as it is filtered now are deleted.
- **Always asked first:** Deleting one card or many opens a window that names the cards and how many, with «انصراف» chosen by default; nothing is deleted until you press the red button. The trash button on each card, which used to delete at once, now asks too.
- **Delete from the card form:** Editing a card has «حذف کارت», with the same question (not while editing from inside a review).
- **Everywhere:** A deleted card goes from all your devices with the next sync; books, notes and other cards stay.

## [7.9.0] - 2026-10-28 - No More Points: The App Is About Reading
- **Game parts removed:** Points, levels, the day streak and its shields, combos, badges, daily goals, confetti and reward chests are gone for good, with the setting that brought them back. Progress is what you read and learned («پیشرفت»). Old points and badges stay untouched in your account, unused.
- **Words page:** The level, streak and goals box at the top of the word list is gone.
- **Faster start:** The app's main file is a third of its size (810 kB → 265 kB): every screen but Today loads when first opened, and the reader and the review are fetched at once in the background so they open offline. React and the database library sit in a file of their own, so an update of the app no longer makes the phone download them again.
- **Fixes:** The word list no longer changes state while drawing (going back to page 1 when the filters change); the reading-aloud voice you picked is kept when the browser's voices arrive late; the app's start-up and sync listeners always use the newest code. In development mode a tapped word's meaning could stay "searching…" for ever.
- **Review end screen:** It no longer touches the top of the screen.

## [7.8.0] - 2026-10-27 - Reading First: Calm Mode, Meanings in the Margin, Your Words in Telegram
- **Your words in Telegram:** Every day 5 to 10 of your cards come to Telegram, about 8 in the morning: the word in the sentence of the book it was met in, the meaning one tap away, then «دوباره / سخت / خوب / آسان» as in the app. The answers reach your account and every device; "Again" brings the word back at the end of the day's list. In the bot, /review starts a review any time, /stop and /resume turn the daily one off and on. Link it once in Settings › Telegram and pick how many words a day. (The server needs `TELEGRAM_BOT_TOKEN` from @BotFather, and `CRON_SECRET` for the daily message on Vercel.)
- **Calm mode, by default:** Points, levels, the streak and its shields, combos, badges, confetti and reward chests are hidden; nothing is deleted, and Settings › «امتیاز، سطح، زنجیره و نشان‌ها» brings them back. Today starts with your book; a chapter is a table of contents with the minutes each section takes; a review ends with the words you now know better and the ones still hard, with the book each came from.
- **Plain stage names:** «تازه، آغاز یادگیری، در حال یادگیری، آشنا، بلدم» instead of seed, sprout, sapling, tree and rooted.
- **Meanings in the margin:** While reading, a word whose card is new has its short meaning written small above it, from your own card, once per section; it goes away by itself as you learn the word (Settings: new words, until familiar, or off).
- **What happened so far:** Opening a book after two days or more shows a short reminder of the pages you read last: a summary in simple English and Persian with AI, else the last lines you read.
- **Reading time and pace:** Active reading time is kept per book and per day (a book left open on the table does not count) and syncs. The book page shows minutes read, your words per minute and the time to the end; the reader's footer shows the minutes to the end of the chapter, at your own pace.
- **The next chapter, measured:** The end of a chapter says how much of the next one you already know («۹۳٪ واژه‌های فصل بعد را می‌شناسی») and how many new words to expect in each section.
- **Book reviews in the book's sentences:** Reviewing a book, a chapter or the section just read now asks each word in a sentence of the book, with a gap to fill; flipping cards is the other button.
- **A paragraph in Persian from a word:** The sheet of a tapped word has «ترجمهٔ پاراگراف», which translates its whole paragraph (in book pages too).
- **Open on the book:** An option opens the app on the page where you stopped, instead of Today.
- **Progress that means something:** «پیشرفت» shows minutes read, chapters and books finished, words read, the words with cards you met again in books, reading minutes per day, a year of reading day by day, and for each book how far you are, your pace and how much of its words you know.

## [7.7.0] - 2026-10-27 - Your Own Cards While Reading, a Plan for the Day, a Book's Notes
- **Your card, in the book:** Tapping a word that already has a card now shows what your card says (its meaning, notes and how well you know it) at once, also offline. It used to look the word up in a dictionary as if it were new, so it showed another meaning, or nothing when the dictionary could not be reached.
- **…and in the review:** In a card's sentences during a review, words that have a card of their own are underlined with dots; a tap shows that card's meaning.
- **Today's plan:** The Today screen starts with a short plan: the next section of your book, the cards due, and the sentences due for pronunciation, each with about how many minutes it takes and one tap to start. Parts done today are ticked off.
- **A book's notes:** A new tab «یادداشت‌ها» on a book lists every note and kept translation in reading order, each a tap away from its place in the text. Copy them, or save them as a Markdown file.
- **Fairer review schedule:** "Again" brings a card back in 10 minutes, the same day, instead of tomorrow. Days between reviews are counted on the calendar, not in 24-hour spans (a card seen at night and again next morning was seen a day later). Only forgetting a learned card counts as a lapse, once a day, so one bad session no longer makes a card "stubborn".
- **A failed save:** If saving an answer fails during a review, the app says so and the card can be answered again; before, the session stopped taking answers.
- **No endless waiting:** A request to the server that gets no answer gives up after 25 seconds (70 for AI, sync and uploads), so a dead connection no longer leaves a screen waiting for ever.
- **Offline start:** The offline copy no longer drops the app's main files when it trims old ones, so the app keeps opening without a connection.
- **"Complete all cards":** Filling empty parts of many cards no longer undoes a review or an edit made while it runs: only parts still empty are filled.
- **Server data file:** When saving the data file fails, the server's memory goes back to what is on disk, so nothing looks saved that is not.

## [7.6.0] - 2026-10-16 - Reading Like a Book: Pages, Your Own Text, Notes and Kept Translations
- **Pages:** Books now open as pages that fill the screen, with nothing around them but a thin bar: one page on a phone, two facing pages with a spine on a wide screen. Turn pages by swiping, by tapping the edge of the page, or with the arrow keys; the footer shows the page and how far into the chapter you are. The old scrolling page is still there (Aa › continuous).
- **One continuous book:** Turning past the last page of a section finishes it (the same XP and progress as before) and the next section follows; paging back from the first page opens the previous section on its last page. A chapter ends on a page of its own, with a review of its words and the next chapter.
- **The page as you like it:** Type size (the place on the page is kept when it changes), cream, white or night paper, justified text, and paragraphs indented as in print. Punctuation no longer starts a line. Reading aloud starts from the page in view and turns the pages as it goes; where you stopped on the page is kept on the device.
- **Edit the text:** Correct a section's text, cut out a paragraph that does not belong (page numbers, footnotes), or empty a whole section, which reading then passes over without a reward. The edited text reaches every device; a device with the old copy fetches the new one.
- **Notes:** Write a note on a word, a phrase or a passage (pick it, then ✎). Noted words are green; a tap opens the note to read, edit or delete it, and still offers the word's meaning.
- **Kept translations:** A sentence's or a whole paragraph's translation can be saved («ترجمهٔ کل پاراگراف», then «ذخیرهٔ این ترجمه»). Its words turn blue and a tap shows it; in the scrolling page it shows under its paragraph every time.
- **Your notes, everywhere:** Notes and kept translations sync between devices, are found again after the text is edited, and are listed per chapter (in «واژه‌ها»), each taking you to its place in the book.

## [7.5.1] - 2026-10-16 - Claude Models, and a Listener That Really Hears
- **Claude:** Newer Claude models refused every request ("`temperature` is deprecated for this model"); the app no longer sends a temperature to Claude.
- **A listener that did not hear:** When the listener answers without having heard a recording that has a voice in it (it heard nothing, or wrote about the recording itself, like "leaked audio" or "[inaudible]"), the answer is not saved as a score. The same recording can be sent again with one tap, and after two such answers the app suggests another listener.
- **Quiet recordings:** A quiet recording (a phone held far away) is made up to ten times louder before it is sent; a recording with no voice in it is not sent at all, and the app says to hold the phone closer. The listener is also told to leave "heard" empty rather than guess words from noise.
- **Wrong tries:** A try can be deleted from the pronunciation history, so a wrong score does not stay in the progress or the review schedule.

## [7.5.0] - 2026-10-16 - Claude, and Another Listener for Pronunciation
- **Claude (Anthropic):** A new AI service in Settings, with its own key and the list of Claude models to pick from. It can be put anywhere in the order of services and does everything the other text services do (finding words, meanings, grammar, checks, quizzes). It cannot hear, so it is never asked in pronunciation practice.
- **Pronunciation through OpenRouter:** Pronunciation practice is no longer tied to Gemini. In Settings › Study, its listener is Gemini, an OpenRouter model that takes audio (Gemini Flash by default; the list shows only models that hear), or Gemini first and OpenRouter when Gemini fails. Recordings are sent as WAV, which every such model takes. Each try says which service and model listened.
- **Fairer scores:** The AI now writes down what was said word for word, without correcting it, and the app lines it up with the sentence itself: a word left out or said as another word is marked even when the AI did not mark it, completeness is counted from it, and the score cannot stand far above what was actually read. A different word altogether no longer scores well in word practice.
- **Clearer failures:** When the listener fails, the message says why and where to set up another one. A service that refuses the server for its region or for sanctions (Google's "User location is not supported", OpenRouter's "Access denied by security policy") is reported as that, not as a wrong key. Pronunciation feedback on the card form is in Persian and works with Safari's recordings.

## [7.4.0] - 2026-10-16 - Safer Sign-out, Versions and Pronunciation in Sentences
- **Accounts:** Signing out first sends what changed on this browser and warns if something could not reach the server. When another account signs in on the same browser, the previous account's cards are cleared from it first; before, they were uploaded into the new account.
- **Security:** Article links written as an IPv6 address (`[::ffff:127.0.0.1]` and the like) can no longer reach the server itself or its network.
- **Security:** The base URL of a custom AI service must be a public address, and its redirects are not followed. A VPS running its own Ollama allows private addresses with `ALLOW_PRIVATE_AI_URL=true`.
- **Versions:** The version in Settings and the changes page are read from this file, so they always match what is installed; the page lists every release with its date. After an update the app says once which version arrived.
- **Pronunciation in sentences:** A word is now practised inside the sentence it was met in (from the book first, then the card's own sentence or example; a long one is cut around the word). The word is underlined, its meaning is a tap away, and the sentence can be heard first, slowly, or the word alone.
- **Feedback on the whole sentence:** The sentence comes back word by word in colour (right, unclear, wrong, left out) with what each wrong word sounded like, four part scores (sounds, fluency, stress and rhythm, completeness), a separate score for the card's word, and one thing to do on the next try.
- **Pronunciation that comes back:** Each item has its own review schedule, worked out from its tries: the first try of a day decides it; a weak one comes back the next day, a good one after 3, 7, 16 and 35 days, and three good days in a row make it settled. Today's plan takes the items due first, then a couple of new ones; a try below 60 is asked once more at the end of the same session.
- **Practice history:** The progress page shows learning, settling and settled items, what is due today, and every try with its marked sentence; a session ends with each item's first and last score and when it comes back.

## [7.3.0] - 2026-10-11 - Reading Aloud and Pronunciation Feedback
- **Read aloud:** A section can be read aloud by the device voice or an AI voice (Gemini or OpenRouter speech models), goes on from where it was paused, and a paragraph can be translated. AI audio is kept on the device.
- **Pronunciation:** Practice names the sounds that went wrong, keeps every try with the AI's feedback (synced between devices) and shows progress by day and the weakest cards.
- **Improve cards with AI:** Pick the parts to fill (empty only, or rewrite), the service and how many cards, then tick the changes to keep. A new reference part explains historical and literary allusions.
- **Cards page:** Says what the fill buttons use and that they only fill empty parts, and asks before filling all.

## [7.2.0] - 2026-10-10 - Richer Cards, Dictionaries and Keys on Every Device
- **Keys:** AI and dictionary keys follow the account, encrypted on the server, so a key typed once works on every device; they leave the browser on sign-out.
- **Richer cards:** Synonyms with how they differ, a common mistake, register, word family and root, and fresh help for stubborn cards. A card can be refilled from a chosen AI service or dictionary with a preview, and edited from any screen.
- **Dictionaries:** Set up in Settings like the AI services, in the order you choose; idioms, collocations, expressions and slang become their own kinds of card.
- **AI models:** Picked from each service's own list, and a token report by day, week and month.
- **Reliability:** The browser database and sync say why they failed and offer a repair; every browser starts afresh once; sign-in errors show on the sign-in screen; a 500 on every request on Vercel was fixed.

## [7.1.0] - 2026-10-09 - Books: Reviews, Difficulty and Progress
- **Review by book:** Each book and chapter reviews its own cards (due ones first, else the weakest); a chapter's hard words can be pre-studied before reading it.
- **Gap in the sentence:** A new review mode («جای خالی») leaves the word out of the book's sentence; a typo or another form counts as close.
- **Difficulty:** A book's page shows how many of its words you know, new words per section and the text's level, measured once with a 400-word sample.
- **Bookshelf and rewards:** The library is a shelf (reading, not started, finished); finishing a chapter or book gives extra XP and badges; reading counts toward the daily goal.
- **Stats:** Rewritten in Persian, with each book's words over time and the hardest words to review.
- **Persian everywhere:** Decks, the word list, the card form, bulk add, review setup, badges, profile and all messages.

## [7.0.0] - 2026-10-09 - Library, Reading Mode and Checks
- **Library:** Books (EPUB), articles (a link) and texts in one library, read section by section, with the place every card came from and which service made it.
- **Reading:** A tap gives the meaning in the sentence; drag over words for a phrase or a sentence (meaning, grammar, translation); «بلدم» takes a word off the suggestions for good; words are underlined by how well you know them; a section's hard words can be shown before reading it.
- **AI services:** Several services in the order you choose, each with its own key; when one fails the next is asked, then the free dictionaries. A usage page shows requests, failures, cards per service, the free translation quota and data size.
- **Checks:** Word levels (A1 to C2); a «بررسی» tab per book for cards the dictionary did not know, without a Persian meaning, or not in their sentence; an AI meaning check of 20 cards at a time whose suggestions you accept or keep.
- **Grammar:** About 20 structures found by the app's own rules and underlined while reading, each with a built-in Persian explanation and exercise; reviewing a grammar card asks for your own sentence, checked by the rules and, with AI, explained, with a suggested rating.
- **Settings:** Now in Persian.
- **Matching:** A card's term is found in a text without its placeholders («take something into account» finds «took the cost into account») and in irregular plurals («children» for «child»).

## [6.0.0] - 2026-10-08 - New Look: Today Screen, Reading Path & Fairer Rewards
- **Design:** A Persian, right-to-left interface with the Vazirmatn font; English words and texts stay left-to-right. Older screens (decks, card list, settings, stats, practice) keep their English layout inside the new frame.
- **Design:** On a computer a side menu lists every section (Today, Review, Practice, Texts, Words, Stats, Settings) with quick-add buttons and the sync status. On a phone there are four tabs (Today, Texts, Words, Me) and an add button.
- **Feature:** The Today screen is the new home: a daily goal ring with one Start Review button for all due cards, typing and practice shortcuts, this week's streak days, a "word garden" of mastery stages, and the text you are reading.
- **Feature:** The review screen shows the word, its pronunciation and your source sentence, then the meaning, expressions, definitions and examples on the same card. Each of the four FSRS buttons shows when the card comes back. Keyboard: Space shows the answer, 1-4 rate, P plays, Z undoes the last answer, Esc ends.
- **Feature:** A session summary shows XP, first-try accuracy, time, your streak and the words that moved up a stage, with "10 more cards" and confetti when the daily goal is reached.
- **Feature:** Texts are kept as a path of 300-word sections. Each section opens in a reader where you find its hard words (AI or free dictionaries), tap any word to look it up, make cards into the text's deck, and finish the section. Texts sync like cards. The one-shot extractor is still there as "استخراج یکجا".
- **Gamification:** XP now comes from reviews (more for a correct answer, plus a bonus for 5 right in a row) and from finishing text sections, not from adding cards. The daily goal is a fixed number of reviews you choose in Settings (default 20) instead of random goals.
- **Gamification:** Streak freezes: every third finished section gives one (you can hold two), and a freeze covers a missed day automatically so the streak survives.
- **Words:** Each card has a mastery stage from its FSRS stability: seed, sprout, sapling, tree, rooted.

## [5.4.0] - 2026-10-08 - FSRS Scheduling
- **Feature:** Reviews are now scheduled with FSRS-5, which tracks how well you know each card (stability and difficulty) and shows it again just before you are likely to forget it, aiming for 90% recall. It needs noticeably fewer reviews than the old SM-2 rule for the same retention.
- **Feature:** A fourth answer button, **Hard**, sits between Again and Good. Each button shows when the card will come back (for example `3d`, `2mo`).
- **Improvement:** Existing cards keep their schedule: their current interval and easiness are converted to FSRS the first time you review them.
- **Fix:** A card answered "Again" and repeated in the same session now continues from that answer instead of being scored twice from its old state.

## [5.3.0] - 2026-10-08 - Long Texts, Richer Cards & Free Dictionary Mode
- **Feature:** Long texts are split into sections of at most 300 words on sentence boundaries; each section is analysed on its own with a progress bar and a Stop button, and the results are merged without repeats.
- **Feature:** Terms that already have a card are excluded from the AI request and flagged ("قبلاً کارت دارد") instead of being added again.
- **Feature:** Cards now keep the exact sentence of your text, 3-5 common expressions that use the term (each with a listen button), a type (word, phrase, idiom, grammar) and, for grammar structures, the pattern and a sentence-building exercise. Every sentence and expression on a study card can be read aloud.
- **Feature:** "Free dictionaries" extraction works without AI: hard words are chosen by word frequency for your level, phrasal verbs are kept when a dictionary knows them, and meaning, IPA, audio, Persian translation (MyMemory) and common expressions (Datamuse) are fetched for each. If AI fails for a section, that section falls back to this mode automatically.
- **Fix:** A failed AI translation no longer saves "Could not generate translation." onto the card; "Complete card" now uses your AI settings and falls back to a free translation, and also adds common expressions.
- **Fix:** The Express server crashed on start in production mode (`app.get('*')` is invalid in Express 5).

## [5.2.1] - Secure Cloud Sync
- **Security:** Cloud sync now needs a real sign-in. The server sets a signed, HttpOnly session cookie at login, and sync only reads or writes the signed-in account. Before, anyone who knew a username could read or overwrite its cards.
- **Security:** Passwords are stored as scrypt hashes. Existing plain-text passwords are converted the next time you sign in.
- **Security:** Five wrong passwords lock that username from that address for 15 minutes.
- **Security:** The audio proxy only fetches from known dictionary hosts, and the API no longer accepts calls from other websites.
- **Setting:** `ALLOW_REGISTRATION=false` closes sign-up once your account exists. Everyone has to sign in once after this update.

## [5.2.0] - Auto-Fix Reporting & Stability Fixes
- **Feature:** Added a detailed report summary after the "Auto-Fix All" process completes. You can now see exactly how many cards were updated and what specific information (Audio, Definitions, Translations, etc.) was added to your collection.
- **Fix:** Resolved a critical issue where cards updated via "Auto-Fix" would revert to their previous state after a few moments. This was caused by a race condition in the background synchronization process, which has now been fixed by pausing sync during intensive operations and improving the data merge strategy.

## [5.1.1] - Improved Study Logic & Stats Redesign
- **Fix:** Refined the "New Cards" filter logic for study sessions. Previously, cards marked as forgotten ("Again") were incorrectly included in the "New Cards" list. The filter now ensures only truly new cards (never successfully reviewed) are shown.
- **Feature:** Redesigned the "Stats" page. The 90-day heatmap has been replaced with a cleaner, more intuitive "Weekly Activity" bar chart, giving you a clearer view of your recent study habits.

## [5.1.0] - Auto-Fix All Feature
- **New Feature:** Added a "Magic Wand" button to the "All Cards" list. With a single click, the app now scans your entire collection for incomplete cards (missing audio, definitions, translations, etc.) and automatically fetches the missing details.
- **Improvement:** This process runs intelligently in the background, skipping cards that are already complete to save time and data. A progress indicator allows you to monitor the operation, and a "Stop" button provides control if you wish to pause.

## [5.0.9] - Bulk Add Stability Fix
- **Fix:** Resolved a race condition in the Bulk Add feature where manual edits to a card's translation or notes could be overwritten by a delayed AI response. The app now respects your inputs and will not overwrite existing content with AI suggestions.
- **Fix:** Fixed an issue where the edit form in Bulk Add would reset while typing if other parts of the card (like audio) finished loading in the background.

## [5.0.8] - Daily Goals Stability Fix
- **Fix:** Resolved a critical bug where "Today's Goals" charts would disappear or reset immediately after a practice session. This was caused by a conflict between the server's UTC time and the user's local timezone, leading the app to incorrectly believe it was already "tomorrow" during evening usage. The app now correctly uses your local date for tracking daily progress.

## [5.0.7] - Accessibility & Bandwidth Optimization
- **Accessibility Fix:** Resolved an accessibility issue in the login/registration form where input fields were not associated with their labels. This improves the experience for users relying on screen readers.
- **Optimization:** Pronunciation audio files fetched from dictionaries are now cached on the Edge network for 24 hours. This significantly reduces bandwidth usage and speeds up playback for frequently accessed words.

## [5.0.6] - Reliability Improvements
- **Fix:** Addressed a potential crash in the "Practice" mode caused by an undefined variable when shuffling cards.
- **Improvement:** The "Bulk Add" feature now provides clearer feedback when the dictionary service times out, distinguishing it from other network errors.

## [5.0.5] - Stability & UX Fixes
- **Fix:** Improved error handling in "Practice" mode. If the AI service fails to generate a quiz, a user-friendly message is now shown on the screen instead of a disruptive system alert.
- **Fix:** Resolved a Service Worker registration error that could cause a 404 error in the browser console and prevent offline capabilities from working correctly.

## [5.0.4] - Practice Mode Reliability Fix
- **Fix:** Resolved a critical issue where the AI-powered "Practice" mode would frequently fail or time out. The quiz size has been reduced from 10 to 5 questions to create a lighter, faster API request.
- **Improvement:** Added validation to ensure only cards with valid English words are used to generate quizzes, preventing errors and improving stability.

## [5.0.3] - Data Persistence Fix
- **Fix:** Resolved a critical data loss bug where recent edits to a flashcard could be overwritten by an automated cloud sync. A new timestamp-based sync logic has been implemented. Now, when syncing, the app compares the local and cloud versions of a card and always keeps the one that was most recently updated, ensuring no work is ever lost.

## [5.0.2] - Practice Mode Fix
- **Fix:** Resolved a major issue where the "Practice" feature would not work if the user had fewer than 4 "new" cards. The quiz generation logic is now more flexible, prioritizing new cards, then falling back to cards due for review, and finally using any available cards to ensure the feature is always accessible.

## [5.0.1] - Concurrency Fix & UI Polish
- **Fix:** Resolved a critical data integrity bug in the "All Cards" list where making rapid, consecutive changes to different cards could cause previous updates to be reverted. The inline completion logic now fetches the latest card data directly from the database to prevent race conditions.
- **UI/UX:** The loading spinner on the inline "Complete Card" button is now centered and more visually stable during the update process.

## [5.0.0] - "All Cards" Page Overhaul
- **Feature:** Added advanced sorting options to the "All Cards" list. Users can now sort by English (A-Z, Z-A), Persian (A-Z, Z-A), latest added, and cards that are missing audio.
- **Feature:** Implemented pagination for the "All Cards" list, displaying 100 cards per page to improve performance and usability for large collections.
- **Feature:** Introduced an inline "Complete Card" feature. Cards with missing information (audio, definition, etc.) now show visual indicators. A new "magic wand" button allows users to automatically fetch all missing details for a single card using AI and dictionary APIs directly from the list view, without needing to open the editor.
- **Improvement:** Added a `createdAt` timestamp to all new cards to enable more accurate sorting by "latest". A database migration ensures older cards have a fallback creation date.
