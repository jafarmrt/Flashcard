// The reader's two note sheets: writing or changing a note (or a kept
// translation), and the notes on a tapped word. They sit where the word
// sheet sits (services/notes holds the notes' logic).

import React from 'react';
import type { TextNote } from '../../types';
import type { Range } from './ReaderText';
import { sheetClass } from './SelectionBar';
import { fa, Icon } from '../common/ui';

export interface NoteDraft { range: Range; kind: TextNote['kind']; text: string; by?: string; note?: TextNote }

// English inside a Persian line, kept apart so it does not reorder the line.
const ltr = (text: string) => `⁨${text}⁩`;

export const NoteEditor: React.FC<{
  draft: NoteDraft;
  quote: string; // the passage as written
  floating: boolean;
  onText: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove?: () => void; // a note that is already kept
}> = ({ draft, quote, floating, onText, onSave, onCancel, onRemove }) => (
  <section aria-label="یادداشت" className={`${sheetClass(floating)} gap-3`}>
    <div className="flex items-start gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-ink dark:text-white">{draft.kind === 'translation' ? 'ترجمهٔ این بخش از متن' : draft.note ? 'ویرایش یادداشت' : 'یادداشت روی این بخش از متن'}</p>
        <p dir="ltr" lang="en" className="font-read text-[15px] text-ink-muted dark:text-slate-400 line-clamp-3 text-left">{quote}</p>
      </div>
      <button type="button" onClick={onCancel} aria-label="بستن" className="w-9 h-9 -m-1.5 shrink-0 rounded-xl flex items-center justify-center text-ink-muted hover:bg-slate-100 dark:hover:bg-slate-700"><Icon.Close size={18} /></button>
    </div>
    <textarea dir="auto" value={draft.text} autoFocus rows={4} onChange={e => onText(e.target.value)}
      placeholder="هر چه می‌خواهی بنویس: معنی، نکته، سؤال، ارتباط با جای دیگر کتاب…"
      className="w-full rounded-2xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-ink dark:text-slate-100 focus:outline-none focus:border-brand-500" />
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={onSave} disabled={!draft.text.trim()} className="min-h-[44px] px-5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold disabled:opacity-50">ذخیره</button>
      <button type="button" onClick={onCancel} className="min-h-[44px] px-4 rounded-xl text-sm border border-slate-200 dark:border-slate-600">لغو</button>
      <span className="flex-1" />
      {onRemove && <button type="button" onClick={onRemove} className="min-h-[44px] px-3 rounded-xl text-sm text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30">حذف</button>}
    </div>
  </section>
);

export const NoteViewer: React.FC<{
  notes: TextNote[]; // the notes on the tapped word
  rangeOf: (noteId: string) => Range | undefined; // where each is in this section's text, if found
  floating: boolean;
  onClose: () => void;
  onEdit: (note: TextNote, range: Range) => void;
  onRemove: (note: TextNote) => void;
  onMeaning: () => void; // the tapped word's meaning
  onPick: () => void; // start a pick from the tapped word
}> = ({ notes, rangeOf, floating, onClose, onEdit, onRemove, onMeaning, onPick }) => (
  <section aria-label="یادداشت‌های این واژه" className={`${sheetClass(floating)} gap-3`}>
    <div className="flex items-center gap-2">
      <p className="flex-1 font-bold text-ink dark:text-white">{notes.length > 1 ? `${fa(notes.length)} یادداشت روی این واژه` : notes[0]?.kind === 'translation' ? 'ترجمهٔ ذخیره‌شده' : 'یادداشت تو'}</p>
      <button type="button" onClick={onClose} aria-label="بستن" className="w-9 h-9 -m-1.5 shrink-0 rounded-xl flex items-center justify-center text-ink-muted hover:bg-slate-100 dark:hover:bg-slate-700"><Icon.Close size={18} /></button>
    </div>
    {notes.map(n => {
      const range = rangeOf(n.id);
      return (
        <div key={n.id} className={`rounded-2xl px-3 py-2.5 flex flex-col gap-1.5 ${n.kind === 'translation' ? 'bg-sky-50 dark:bg-sky-900/30' : 'bg-lime-50 dark:bg-lime-900/30'}`}>
          <p dir="ltr" lang="en" className="font-read text-sm text-ink-muted dark:text-slate-400 line-clamp-2 text-left">{n.quote}</p>
          <p dir="auto" className="text-ink dark:text-slate-100 whitespace-pre-line">{n.text}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-ink-muted dark:text-slate-400">{n.kind === 'translation' ? `ترجمه${n.by ? ` (${ltr(n.by)})` : ''}` : 'یادداشت'} · {new Date(n.updatedAt).toLocaleDateString('fa-IR')}</span>
            <span className="flex-1" />
            {range && <button type="button" onClick={() => onEdit(n, range)} className="text-brand-700 dark:text-brand-300 hover:underline">ویرایش</button>}
            <button type="button" onClick={() => onRemove(n)} className="text-red-700 dark:text-red-300 hover:underline">حذف</button>
          </div>
        </div>
      );
    })}
    <div className="flex flex-wrap gap-1.5">
      <button type="button" onClick={onMeaning} className="min-h-[40px] px-3 rounded-xl text-sm font-bold bg-brand-500 hover:bg-brand-600 text-white">معنی این واژه</button>
      <button type="button" onClick={onPick} className="min-h-[40px] px-3 rounded-xl text-sm bg-slate-100 dark:bg-slate-700">انتخاب برای عبارت یا جمله</button>
    </div>
  </section>
);
