import React, { useState } from 'react';
import type { CardKind, PartOfSpeech } from '../types';
import { PARTS_OF_SPEECH, POS_LABEL, posLabel, type StandardChange, type StandardPlan } from '../services/cardFields';
import { KIND_LABEL } from '../services/cardKinds';
import { fa, Icon } from './common/ui';

interface StandardizePanelProps {
  plan: StandardPlan;
  onApply: (picks: Map<string, PartOfSpeech>) => Promise<boolean>;
  onClose: () => void;
}

const FRONTS_SHOWN = 20;
const UNCLEAR_SHOWN = 30;

const button = 'min-h-[44px] px-4 rounded-xl text-sm font-bold disabled:opacity-40';
const kindName = (kind: string) => (kind ? KIND_LABEL[kind as CardKind] || kind : 'بدون نوع');

const Changes: React.FC<{ title: string; list: StandardChange[]; from: (v: string) => string; to: (v: string) => string }> = ({ title, list, from, to }) => (
  list.length === 0 ? null : (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-bold text-ink dark:text-white">{title}</h3>
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-700">
        {list.map(c => (
          <li key={`${c.from}>${c.to}`} className="py-2 flex flex-wrap items-center gap-x-2 text-sm text-ink dark:text-slate-200">
            <bdi dir="auto" className="text-ink-muted dark:text-slate-400">{from(c.from)}</bdi>
            <span aria-label="می‌شود">←</span>
            <b>{to(c.to)}</b>
            <span className="text-ink-muted dark:text-slate-400">{fa(c.count)} کارت</span>
            <bdi dir="ltr" className="w-full truncate font-en text-xs text-ink-muted dark:text-slate-400 text-right">{c.terms.join(', ')}</bdi>
          </li>
        ))}
      </ul>
    </section>
  )
);

// One line per card: how the field is written now, and how it will be.
const Rewrites: React.FC<{ title: string; list: { term: string; from: string; to: string }[]; dir: 'ltr' | 'rtl' }> = ({ title, list, dir }) => (
  list.length === 0 ? null : (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-bold text-ink dark:text-white">{title} <span className="font-normal text-ink-muted dark:text-slate-400">({fa(list.length)} کارت)</span></h3>
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-700">
        {list.slice(0, FRONTS_SHOWN).map((c, i) => (
          <li key={i} className="py-2 text-sm text-ink dark:text-slate-200">
            <bdi dir="ltr" className="block font-en text-xs text-ink-muted dark:text-slate-400 text-right">{c.term}</bdi>
            <span dir={dir} className={`block break-words ${dir === 'ltr' ? 'font-en text-left' : ''}`}>
              <bdi className="text-ink-muted dark:text-slate-400">{c.from}</bdi> {dir === 'ltr' ? '→' : '←'} <bdi className="font-bold">{c.to || 'خالی'}</bdi>
            </span>
          </li>
        ))}
      </ul>
      {list.length > FRONTS_SHOWN && <p className="text-xs text-ink-muted dark:text-slate-400">و {fa(list.length - FRONTS_SHOWN)} کارت دیگر</p>}
    </section>
  )
);

// What would change on the old cards, before anything does.
export const StandardizePanel: React.FC<StandardizePanelProps> = ({ plan, onApply, onClose }) => {
  const [picks, setPicks] = useState<Map<string, PartOfSpeech>>(new Map());
  const [busy, setBusy] = useState(false);
  const pick = (id: string, value: string) => setPicks(prev => {
    const next = new Map<string, PartOfSpeech>(prev);
    if (value) next.set(id, value as PartOfSpeech); else next.delete(id);
    return next;
  });
  const apply = async () => {
    setBusy(true);
    try {
      if (await onApply(picks)) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="standard-title" onClick={busy ? undefined : onClose}>
      <div dir="rtl" className="font-fa w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 flex flex-col gap-4" onClick={e => e.stopPropagation()}>
        <header className="flex items-center gap-3">
          <h2 id="standard-title" className="flex-1 text-xl font-extrabold text-ink dark:text-white">یکدست کردن کارت‌ها</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="بستن" className="w-10 h-10 rounded-full flex items-center justify-center text-ink-muted hover:bg-slate-100 dark:hover:bg-slate-700"><Icon.Close size={20} /></button>
        </header>
        <p className="text-sm leading-7 text-ink dark:text-slate-200">
          {plan.cards > 0 ? <><b>{fa(plan.cards)} کارت</b> عوض می‌شود. </> : null}
          فقط شکل نوشتن عوض می‌شود؛ خود معنی، یادداشت و زمان مرور دست نمی‌خورد. اول حساب همگام می‌شود و یک فایل پشتیبان ذخیره می‌شود.
        </p>

        <Changes title="نقش دستوری" list={plan.partOfSpeech} from={v => v || 'خالی'} to={v => (v ? posLabel(v) : 'خالی')} />
        <Changes title="نوع کارت" list={plan.kind} from={kindName} to={kindName} />
        {plan.front.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-bold text-ink dark:text-white">شکل نوشتن واژه</h3>
            <ul dir="ltr" className="flex flex-col gap-1 font-en text-sm text-left text-ink dark:text-slate-200">
              {plan.front.slice(0, FRONTS_SHOWN).map((f, i) => <li key={i}><span className="text-ink-muted dark:text-slate-400">{f.from}</span> → <b>{f.to}</b></li>)}
            </ul>
            {plan.front.length > FRONTS_SHOWN && <p className="text-xs text-ink-muted dark:text-slate-400">و {fa(plan.front.length - FRONTS_SHOWN)} واژهٔ دیگر</p>}
          </section>
        )}
        <Rewrites title="تلفظ" list={plan.pronunciation} dir="ltr" />
        <Rewrites title="معنی فارسی" list={plan.meaning} dir="rtl" />
        {plan.letters > 0 && <p className="text-sm text-ink dark:text-slate-200">در معنی {fa(plan.letters)} کارت{plan.meaning.length > 0 ? ' دیگر' : ''} فقط حروف عربی (ي و ك)، فاصله یا نیم‌فاصله درست می‌شود.</p>}
        <Rewrites title="سبک و کاربرد" list={plan.style} dir="rtl" />
        {plan.family > 0 && <p className="text-sm text-ink dark:text-slate-200">نقش دستوری در خانوادهٔ واژهٔ {fa(plan.family)} کارت هم یکدست می‌شود.</p>}

        {plan.unclear.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-bold text-ink dark:text-white">این‌ها را خودت انتخاب کن</h3>
            <p className="text-xs text-ink-muted dark:text-slate-400">نقش دستوری این کارت‌ها روشن نیست. هر کدام را انتخاب نکنی، همان‌طور می‌ماند.</p>
            <ul className="flex flex-col gap-2">
              {plan.unclear.slice(0, UNCLEAR_SHOWN).map(c => (
                <li key={c.id} className="flex items-center gap-3">
                  <span className="flex-1 min-w-0 text-sm">
                    <bdi dir="ltr" className="font-en font-bold text-ink dark:text-white">{c.front}</bdi> <span className="text-ink-muted dark:text-slate-400">{c.back}</span>
                    <bdi dir="auto" className="block text-xs text-ink-muted dark:text-slate-400">{c.partOfSpeech}</bdi>
                  </span>
                  <select aria-label={`نقش دستوری ${c.front}`} value={picks.get(c.id) || ''} onChange={e => pick(c.id, e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-ink dark:text-white">
                    <option value="">—</option>
                    {PARTS_OF_SPEECH.map(p => <option key={p} value={p}>{POS_LABEL[p]}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            {plan.unclear.length > UNCLEAR_SHOWN && <p className="text-xs text-ink-muted dark:text-slate-400">{fa(plan.unclear.length - UNCLEAR_SHOWN)} کارت دیگر بعد از این‌ها نشان داده می‌شود.</p>}
          </section>
        )}

        <div className="sticky -bottom-5 sm:-bottom-6 -mb-5 sm:-mb-6 -mx-5 sm:-mx-6 px-5 sm:px-6 py-3 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 justify-end">
          <button type="button" onClick={onClose} disabled={busy} className={`${button} text-ink dark:text-slate-200 border border-slate-200 dark:border-slate-600`}>فعلاً نه</button>
          <button type="button" onClick={apply} disabled={busy || (plan.cards === 0 && picks.size === 0)} className={`${button} text-white bg-brand-500 hover:bg-brand-600`}>
            {busy ? 'در حال یکدست کردن…' : 'پشتیبان بگیر و یکدست کن'}
          </button>
        </div>
      </div>
    </div>
  );
};
