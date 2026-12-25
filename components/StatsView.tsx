import React, { useEffect, useMemo, useState } from 'react';
import { dueForecast, retention, vocabulary } from '../services/memoryStats';
import { dayString } from '../services/calendar';
import { db } from '../services/localDBService';
import type { Chapter, Flashcard, KnownWord, Occurrence, PracticeAnswer, SavedStudyLesson, Source, StudyLog } from '../types';
import { practiceMonth } from '../services/practiceStats';
import { stageCounts, STAGE_NAMES, type MasteryStage } from '../services/masteryService';
import { bookGrowth, hardestWords, isLearned, readingSummary, reviewsPerDay, yearGrid, type BookGrowth } from '../services/readingStats';
import { lastDays, minutes as toMinutes, readingByDay, totalOf, wordsPerMinute } from '../services/readingTime';
import { chaptersOf, sourceProgress } from '../services/library';
import { coverageOf, knownByFrom, savedProfile } from '../services/coverage';
import { AT_HOME, meetingSummary } from '../services/meetings';
import { fa, Icon } from './common/ui';

interface StatsViewProps {
  cards: Flashcard[];
  sources: Source[];
  occurrences: Occurrence[];
  onReviewCards: (ids: string[]) => void;
  onOpenSource: (sourceId: string) => void;
  chapters?: Chapter[];
  knownWords?: KnownWord[];
  userLevel?: string;
  studyLessons?: SavedStudyLesson[];
  practice?: PracticeAnswer[];
}

const NO_LESSONS: SavedStudyLesson[] = [];
const NO_PRACTICE: PracticeAnswer[] = [];

const WEEKS = 12;
const LINE_COLORS = ['#5B4BDB', '#0EA5E9', '#10B981', '#F59E0B', '#F43F5E'];

const Panel: React.FC<{ title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode }> = ({ title, hint, children, action }) => (
  <section className="bg-white dark:bg-slate-800 rounded-3xl p-5 flex flex-col gap-3 min-w-0">
    <div className="flex items-start gap-2">
      <div className="flex-1 min-w-0">
        <h2 className="font-bold text-ink dark:text-white">{title}</h2>
        {hint && <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5">{hint}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const Tile: React.FC<{ value: string; label: string; tone?: string }> = ({ value, label, tone = 'text-ink dark:text-white' }) => (
  <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 flex flex-col gap-1">
    <p className={`text-2xl md:text-3xl font-extrabold ${tone}`}>{value}</p>
    <p className="text-xs text-ink-muted dark:text-slate-400">{label}</p>
  </div>
);

// Reviews per day, last 30 days; today is the last bar (on the left in RTL).
const ActivityBars: React.FC<{ days: { day: string; count: number }[]; unit?: string }> = ({ days, unit = 'مرور' }) => {
  const max = Math.max(1, ...days.map(d => d.count));
  return (
    <div className="flex items-end gap-[3px] h-28" role="img" aria-label={`${unit} در ${fa(days.length)} روز اخیر`}>
      {days.map((d, i) => (
        <div key={d.day} className="flex-1 h-full flex items-end" title={`${d.day}: ${fa(d.count)} ${unit}`}>
          <div className={`w-full rounded-t ${i === days.length - 1 ? 'bg-brand-500' : d.count ? 'bg-brand-200 dark:bg-brand-800' : 'bg-slate-100 dark:bg-slate-700'}`}
            style={{ height: `${d.count ? Math.max(8, (d.count / max) * 100) : 4}%` }} />
        </div>
      ))}
    </div>
  );
};

// A year of reading, one square a day, Saturday at the top; the newest week
// on the left (RTL).
const YearLog: React.FC<{ grid: ({ day: string; minutes: number } | null)[][] }> = ({ grid }) => {
  const shade = (m: number) => (m <= 0 ? 'bg-slate-100 dark:bg-slate-700' : m < 10 ? 'bg-emerald-200 dark:bg-emerald-900' : m < 25 ? 'bg-emerald-400 dark:bg-emerald-700' : 'bg-emerald-600 dark:bg-emerald-500');
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <div className="flex gap-[3px] w-max" role="img" aria-label="کارنامهٔ خواندن در یک سال اخیر">
        {grid.map((week, w) => (
          <div key={w} className="flex flex-col gap-[3px]">
            {week.map((d, i) => <span key={i} title={d ? `${d.day}: ${fa(d.minutes)} دقیقه` : undefined} className={`w-3 h-3 rounded-[3px] ${d ? shade(d.minutes) : 'opacity-0'}`} />)}
          </div>
        ))}
      </div>
    </div>
  );
};

// Cards from each book, week by week (cumulative), oldest week on the right.
const GrowthChart: React.FC<{ books: BookGrowth[] }> = ({ books }) => {
  const width = 320;
  const height = 140;
  const pad = 8;
  const max = Math.max(1, ...books.flatMap(b => b.points));
  const x = (i: number) => width - pad - (i * (width - 2 * pad)) / (WEEKS - 1);
  const y = (v: number) => height - pad - (v / max) * (height - 2 * pad);
  return (
    <div className="flex flex-col gap-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36" role="img" aria-label="رشد کارت‌های هر کتاب در دوازده هفتهٔ اخیر">
        {[0.25, 0.5, 0.75, 1].map(f => (
          <line key={f} x1={pad} x2={width - pad} y1={y(max * f)} y2={y(max * f)} className="stroke-slate-100 dark:stroke-slate-700" strokeWidth="1" />
        ))}
        {books.map((b, n) => (
          <polyline key={b.sourceId} fill="none" stroke={LINE_COLORS[n % LINE_COLORS.length]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
            points={b.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        ))}
      </svg>
      <div className="flex justify-between text-[11px] text-ink-muted dark:text-slate-400"><span>{fa(WEEKS)} هفته پیش</span><span>این هفته</span></div>
    </div>
  );
};

export const StatsView: React.FC<StatsViewProps> = ({ cards, sources, occurrences, onReviewCards, onOpenSource, chapters = [], knownWords = [], userLevel, studyLessons = NO_LESSONS, practice = NO_PRACTICE }) => {
  const [logs, setLogs] = useState<StudyLog[] | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await db.studyHistory.toArray();
      if (alive) setLogs(all);
    })();
    return () => { alive = false; };
  }, []);

  const live: Flashcard[] = useMemo(() => cards.filter(c => !c.isDeleted), [cards]);
  const days = useMemo(() => (logs ? reviewsPerDay(logs, 30) : []), [logs]);
  const books: BookGrowth[] = useMemo(() => bookGrowth(occurrences, live, sources, WEEKS), [occurrences, live, sources]);
  const hardest = useMemo(() => (logs ? hardestWords(logs, live, 10) : []), [logs, live]);
  const stages = useMemo(() => stageCounts(live), [live]);
  const learned = useMemo(() => live.filter(isLearned).length, [live]);
  const summary = useMemo(() => readingSummary(sources, chapters, occurrences), [sources, chapters, occurrences]);
  const meetings = useMemo(() => meetingSummary(occurrences, new Set(live.map(c => c.id))), [occurrences, live]);
  const readDays = useMemo(() => readingByDay(sources.filter(s => !s.isDeleted)), [sources]);
  const readMonth = useMemo(() => lastDays(30).map(day => ({ day, count: toMinutes(readDays.get(day)?.ms || 0) })), [readDays]);
  const year = useMemo(() => yearGrid(new Map(Array.from(readDays, ([d, r]) => [d, toMinutes(r.ms)] as [string, number]))), [readDays]);
  const yearTotals = useMemo(() => {
    const days = year.flat().filter((d): d is { day: string; minutes: number } => !!d);
    return { minutes: days.reduce((n, d) => n + d.minutes, 0), days: days.filter(d => d.minutes > 0).length };
  }, [year]);
  const known = useMemo(() => knownByFrom(live, knownWords), [live, knownWords]);
  // Each book: how far, how long, at what pace, and how much of it is known
  // (when its words were measured on this device).
  const bookRows = useMemo(() => sources.filter(s => !s.isDeleted).map(s => {
    const total = totalOf(s.reading);
    const profile = savedProfile(s.id);
    return {
      source: s, progress: sourceProgress(chaptersOf(s.id, chapters)), minutes: toMinutes(total.ms), wpm: wordsPerMinute(total),
      coverage: profile ? coverageOf(profile, userLevel, known).percent : null,
    };
  }).filter(r => r.progress.done > 0 || r.minutes > 0).sort((a, b) => b.source.updatedAt.localeCompare(a.source.updatedAt)), [sources, chapters, userLevel, known]);

  const practiced = useMemo(() => practiceMonth(studyLessons, practice, logs || [], dayString(new Date())), [studyLessons, practice, logs]);

  const memory = useMemo(() => ({
    retention: retention(logs || [], dayString(new Date())),
    forecast: dueForecast(live),
    vocab: vocabulary(live, knownWords),
  }), [logs, live, knownWords]);

  if (!logs) return <p dir="rtl" className="font-fa text-center py-20 text-ink-muted">در حال آماده‌سازی آمار…</p>;

  const month = days.reduce((n, d) => n + d.count, 0);
  const activeDays = days.filter(d => d.count > 0).length;

  return (
    <div dir="rtl" className="font-fa max-w-4xl mx-auto w-full flex flex-col gap-5">
      <h1 className="text-2xl font-extrabold text-ink dark:text-white">پیشرفت</h1>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Tile value={fa(summary.minutes)} label="دقیقه خواندن" tone="text-brand-600 dark:text-brand-300" />
        <Tile value={fa(summary.chaptersFinished)} label={`فصل خوانده‌شده · ${fa(summary.booksFinished)} کتاب تمام`} />
        <Tile value={fa(summary.wordsMet)} label="واژهٔ کارت‌دار که در کتاب‌ها دیدی" />
        <Tile value={fa(summary.words)} label="واژه خواندی" />
      </div>

      <Panel title="خواندن در هر روز" hint={`دقیقه‌های خواندن فعال در ۳۰ روز اخیر؛ ${fa(readMonth.filter(d => d.count > 0).length)} روز کتاب خواندی.`}>
        <ActivityBars days={readMonth} unit="دقیقه" />
      </Panel>

      <Panel title="کارنامهٔ سال" hint={`در یک سال اخیر: ${fa(yearTotals.minutes)} دقیقه در ${fa(yearTotals.days)} روز.`}>
        <YearLog grid={year} />
      </Panel>

      {bookRows.length > 0 && (
        <Panel title="کتاب‌هایت" hint="چقدر خواندی، با چه سرعتی، و چند درصد واژه‌هایش را می‌شناسی (اگر در صفحهٔ کتاب سنجیده شده باشد).">
          <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-700">
            {bookRows.map(r => (
              <li key={r.source.id}>
                <button type="button" onClick={() => onOpenSource(r.source.id)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl px-1">
                  <span dir="auto" className="flex-1 min-w-[10rem] font-en font-bold text-ink dark:text-white truncate">{r.source.title}</span>
                  <span className="text-xs text-ink-muted dark:text-slate-400">{fa(r.progress.percent)}٪ خوانده</span>
                  {r.minutes > 0 && <span className="text-xs text-ink-muted dark:text-slate-400">{fa(r.minutes)} دقیقه{r.wpm ? ` · ${fa(r.wpm)} واژه در دقیقه` : ''}</span>}
                  {r.coverage !== null && <span className="text-xs rounded-full bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100 px-2 py-0.5">{fa(Math.round(r.coverage))}٪ واژه‌ها آشنا</span>}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="واژه‌هایت در متن کتاب" hint={meetings.total === 0
        ? 'از این به بعد، با پایان هر بخش شمرده می‌شود که به کدام واژه‌های کارت‌دارت رسیدی و معنی کدام را لازم داشتی.'
        : 'هر واژهٔ کارت‌دار در هر بخش یک بار شمرده می‌شود. نمرهٔ مرور از این شمارش عوض نمی‌شود.'}>
        {meetings.total > 0 && (
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(meetings.total)}</p><p className="text-xs text-ink-muted dark:text-slate-400">بار به آن‌ها رسیدی</p></div>
            <div><p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">{meetings.read ? `${fa(Math.round((meetings.unaided / meetings.read) * 100))}٪` : '—'}</p><p className="text-xs text-ink-muted dark:text-slate-400">بدون نگاه به معنی</p></div>
            <div><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(meetings.atHome)}</p><p className="text-xs text-ink-muted dark:text-slate-400">واژه که {fa(AT_HOME)} بار یا بیشتر بی‌نگاه خواندی</p></div>
          </div>
        )}
      </Panel>

      <Panel title="حافظه و مرورهای پیش رو" hint={memory.retention.percent === null
        ? 'وقتی چند کارت را دوباره مرور کنی، این‌جا می‌بینی چند درصدشان را به یاد آوردی.'
        : `در ۳۰ روز اخیر ${fa(memory.retention.remembered)} از ${fa(memory.retention.reviews)} مرورِ کارت‌های آموخته را به یاد آوردی. برنامهٔ مرور ۹۰٪ را هدف گرفته؛ خیلی پایین‌تر یعنی کارت تازه زیاد است یا کارت‌ها سخت‌اند.`}>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div><p className={`text-2xl font-extrabold ${memory.retention.percent === null ? 'text-ink-muted' : memory.retention.percent >= 85 ? 'text-emerald-700 dark:text-emerald-300' : memory.retention.percent >= 75 ? 'text-amber-700 dark:text-amber-300' : 'text-red-700 dark:text-red-300'}`}>{memory.retention.percent === null ? '—' : `${fa(memory.retention.percent)}٪`}</p><p className="text-xs text-ink-muted dark:text-slate-400">به یاد ماند</p></div>
          <div><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(memory.vocab.known)}</p><p className="text-xs text-ink-muted dark:text-slate-400" title={`${fa(memory.vocab.fromCards)} از کارت‌ها، ${fa(memory.vocab.fromList)} از فهرست «بلدم»`}>واژه که بلدی</p></div>
          <div><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(memory.vocab.learning)}</p><p className="text-xs text-ink-muted dark:text-slate-400">در حال یادگیری</p></div>
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-bold text-ink dark:text-white">مرورهای ۷ روز آینده</p>
          <div className="grid grid-cols-7 gap-1.5 items-end h-24" role="img" aria-label="تعداد کارت‌های موعددار در ۷ روز آینده">
            {memory.forecast.map((d, i) => {
              const max = Math.max(1, ...memory.forecast.map(x => x.count));
              return (
                <div key={d.day} className="h-full flex flex-col justify-end items-center gap-1" title={`${d.day}: ${fa(d.count)} کارت`}>
                  <span className="text-[11px] text-ink-muted dark:text-slate-400">{fa(d.count)}</span>
                  <div className={`w-full rounded-t ${i === 0 ? 'bg-brand-500' : 'bg-brand-200 dark:bg-brand-800'}`} style={{ height: `${d.count ? Math.max(6, (d.count / max) * 70) : 3}%` }} />
                  <span className="text-[11px] text-ink-muted dark:text-slate-400">{i === 0 ? 'امروز' : new Date(`${d.day}T12:00:00`).toLocaleDateString('fa-IR', { weekday: 'short' })}</span>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Tile value={fa(month)} label="مرور در ۳۰ روز" />
        <Tile value={fa(learned)} label="واژهٔ آموخته (آشنا و بلدم)" tone="text-emerald-700 dark:text-emerald-300" />
        <Tile value={fa(live.length)} label="همهٔ کارت‌ها" />
      </div>

      <Panel title="مرورهای هر روز" hint={`${fa(activeDays)} روز از ۳۰ روز اخیر مطالعه کردی.`}>
        <ActivityBars days={days} />
      </Panel>

      <Panel title="جلسه‌ها و تمرین‌ها" hint="در ۳۰ روز اخیر: جلسه‌های آموزشی، جواب اول آزمون‌ها و شنیدن، و این‌که مرورها کجا انجام شد.">
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {([
            [fa(practiced.lessons), `جلسهٔ آموزشی · ${fa(practiced.lessonMinutes)} دقیقه`, 'text-brand-600 dark:text-brand-300'],
            [practiced.percent === null ? '—' : `${fa(practiced.percent)}٪`, `جواب اول درست در ${fa(practiced.answers)} سؤال`, 'text-emerald-700 dark:text-emerald-300'],
            [fa(practiced.reviews.review + practiced.reviews.lesson), `مرور در برنامه · ${fa(practiced.reviews.lesson)} در جلسه‌ها`, 'text-ink dark:text-white'],
            [fa(practiced.reviews.telegram), 'مرور در تلگرام', 'text-ink dark:text-white'],
          ] as const).map(([value, label, tone]) => (
            <div key={label} className="rounded-2xl bg-slate-50 dark:bg-slate-900/50 p-3 flex flex-col-reverse gap-1">
              <dt className="text-xs text-ink-muted dark:text-slate-400">{label}</dt>
              <dd className={`text-2xl font-extrabold ${tone}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel title="واژه‌های هر کتاب" hint="کارت‌هایی که از هر کتاب ساختی، هفته به هفته، و چندتایشان آموخته شده.">
        {books.length === 0 ? (
          <p className="text-sm text-ink-muted dark:text-slate-400">هنوز از کتاب یا متنی کارت نساخته‌ای.</p>
        ) : (
          <>
            <GrowthChart books={books} />
            <ul className="flex flex-col gap-2.5">
              {books.map((b, n) => {
                const pct = Math.round((b.learned / Math.max(1, b.total)) * 100);
                return (
                  <li key={b.sourceId}>
                    <button type="button" onClick={() => onOpenSource(b.sourceId)} className="w-full flex items-center gap-3 text-right rounded-2xl p-2 hover:bg-slate-50 dark:hover:bg-slate-700/50">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: LINE_COLORS[n % LINE_COLORS.length] }} aria-hidden="true" />
                      <span className="flex-1 min-w-0 flex flex-col gap-1">
                        <span dir="auto" className="font-en font-bold text-ink dark:text-white truncate">{b.title}</span>
                        <span className="h-2 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden flex" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                          <span className="bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                        </span>
                      </span>
                      <span className="text-xs text-ink-muted dark:text-slate-400 whitespace-nowrap">{fa(b.learned)} از {fa(b.total)} آموخته</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Panel>

      <div className="grid gap-5 md:grid-cols-2">
        <Panel title="سخت‌ترین واژه‌ها" hint="بیشترین «دوباره» در مرورها."
          action={hardest.length > 0 ? (
            <button type="button" onClick={() => onReviewCards(hardest.map(h => h.card.id))}
              className="min-h-[40px] px-4 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-sm font-bold whitespace-nowrap">مرور همین‌ها</button>
          ) : undefined}>
          {hardest.length === 0 ? (
            <p className="text-sm text-ink-muted dark:text-slate-400">هنوز واژه‌ای را «دوباره» نزده‌ای.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-slate-100 dark:divide-slate-700">
              {hardest.map(h => (
                <li key={h.card.id} className="py-2 flex items-center gap-2 min-w-0">
                  <bdi dir="ltr" className="font-en font-bold text-ink dark:text-white truncate">{h.card.front}</bdi>
                  <span className="text-sm text-ink-muted dark:text-slate-300 truncate flex-1">{h.card.back}</span>
                  <span className="shrink-0 text-xs rounded-full bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-100 px-2 py-0.5">{fa(h.again)} بار از {fa(h.reviews)}</span>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title="رشد واژه‌ها" hint="هر کارت با مرورهای درست از «تازه» تا «بلدم» پیش می‌رود.">
          <ul className="flex flex-col gap-2">
            {([0, 1, 2, 3, 4] as MasteryStage[]).map(stage => {
              const pct = Math.round((stages[stage] / Math.max(1, live.length)) * 100);
              return (
                <li key={stage} className="flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-ink dark:text-slate-200">{STAGE_NAMES[stage]}</span>
                  <span className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden flex">
                    <span className={`rounded-full ${stage >= 3 ? 'bg-emerald-500' : 'bg-brand-400'}`} style={{ width: `${pct}%` }} />
                  </span>
                  <span className="w-10 shrink-0 text-left text-ink-muted dark:text-slate-400">{fa(stages[stage])}</span>
                </li>
              );
            })}
          </ul>
          {live.length === 0 && <p className="text-sm text-ink-muted dark:text-slate-400 flex items-center gap-1.5"><Icon.Plus size={16} />با ساختن کارت شروع کن.</p>}
        </Panel>
      </div>
    </div>
  );
};
