import React, { useEffect, useRef, useState } from 'react';
import type { ReaderSection } from '../../services/readerText';

export type Range = { from: number; to: number };

interface ReaderTextProps {
  section: ReaderSection;
  selection: Range | null;
  classFor: (index: number) => string; // highlight of a word outside the selection
  onTap: (index: number) => void;
  onSelect: (range: Range) => void;
  paragraphFooter?: (paragraph: number) => React.ReactNode; // shown under each paragraph (reading aloud, translation)
  // Book pages: the type the reader chose, paragraphs indented as in print.
  fontSize?: number; // px, from the reader's type size
  glosses?: (string | undefined)[]; // a meaning written small above a word (services/gloss)
}

// A touch must rest this long on a word before dragging selects instead of
// scrolling; moving further than this before that is a scroll.
const LONG_PRESS_MS = 400;
const SCROLL_SLOP_PX = 8;

const ordered = (a: number, b: number): Range => (a <= b ? { from: a, to: b } : { from: b, to: a });

const wordAt = (x: number, y: number): number | null => {
  const el = document.elementFromPoint(x, y)?.closest('[data-wi]') as HTMLElement | null;
  return el ? Number(el.dataset.wi) : null;
};

// The section's text, each word a button. A tap looks a word up; dragging
// over several words (with a mouse at once, with a finger after resting on
// the first word), or shift-clicking, picks a phrase or a sentence.
export const ReaderText: React.FC<ReaderTextProps> = ({ section, selection, classFor, onTap, onSelect, paragraphFooter, fontSize, glosses }) => {
  const glossed = !!glosses?.some(Boolean);
  const [drag, setDrag] = useState<Range | null>(null);
  // `last`: the last word the pointer was over, for a release on a space or
  // a full stop.
  const gesture = useRef<{ id: number; start: number; last: number; x: number; y: number; touch: boolean; active: boolean; moved: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const suppressClick = useRef(false);
  const anchor = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // While a finger selects, the page must not scroll: only a non-passive
  // touchmove listener can stop it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = (e: TouchEvent) => { if (gesture.current?.active) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  const end = () => {
    const g = gesture.current;
    if (g?.timer) clearTimeout(g.timer);
    gesture.current = null;
    setDrag(null);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    suppressClick.current = false;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = (e.target as HTMLElement).closest('[data-wi]') as HTMLElement | null;
    if (!target) return;
    const start = Number(target.dataset.wi);
    const touch = e.pointerType !== 'mouse';
    const g = { id: e.pointerId, start, last: start, x: e.clientX, y: e.clientY, touch, active: !touch, moved: false } as NonNullable<typeof gesture.current>;
    if (touch) {
      g.timer = setTimeout(() => {
        if (gesture.current !== g) return;
        g.active = true;
        setDrag({ from: start, to: start });
        navigator.vibrate?.(10);
      }, LONG_PRESS_MS);
    }
    gesture.current = g;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    // The button was let go outside the text, where no pointerup reached us.
    if (!g.touch && e.buttons === 0) { end(); return; }
    if (!g.active) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > SCROLL_SLOP_PX) end(); // a scroll
      return;
    }
    const at = wordAt(e.clientX, e.clientY);
    if (at === null) return;
    g.last = at;
    if (at !== g.start && !g.moved) {
      g.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    if (g.moved || g.touch) setDrag(ordered(g.start, at));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    if (g.active && (g.moved || g.touch)) {
      // A finger that rested on one word and lifted picks that word, so it
      // can be widened from the bar.
      const at = g.moved ? wordAt(e.clientX, e.clientY) ?? g.last : g.start;
      suppressClick.current = true;
      onSelect(ordered(g.start, at));
      anchor.current = g.start;
    }
    end();
  };

  const onClick = (e: React.MouseEvent, index: number) => {
    if (suppressClick.current) { suppressClick.current = false; e.preventDefault(); return; }
    if (e.shiftKey && anchor.current !== null) {
      onSelect(ordered(anchor.current, index));
      return;
    }
    anchor.current = index;
    onTap(index);
  };

  const shown = drag || selection;
  const inShown = (i: number) => !!shown && i >= shown.from && i <= shown.to;

  const renderWordRun = (
    runStart: number,
    runEnd: number,
    words: typeof section.paragraphs[number]['words'],
    keyPrefix: string,
    stripSpeakerBrackets = false,
  ): React.ReactNode[] => {
    const cleanBracketText = (s: string, trimLeft = false) => {
      const stripped = stripSpeakerBrackets ? s.replace(/[\[\]]/g, '') : s;
      return trimLeft ? stripped.replace(/^\s+/, '') : stripped;
    };
    const out: React.ReactNode[] = [];
    let cursor = runStart;
    words.forEach((w, k) => {
      let lead = cleanBracketText(section.text.slice(cursor, w.start), k === 0 && stripSpeakerBrackets);
      const prefix = /\S+$/.exec(lead)?.[0] || '';
      if (prefix) lead = lead.slice(0, -prefix.length);
      if (lead) out.push(lead);
      const rawTail = section.text.slice(w.end, k + 1 < words.length ? words[k + 1].start : runEnd);
      const cleanedTail = cleanBracketText(rawTail);
      const suffix = /^\S+/.exec(cleanedTail)?.[0] || '';
      // Advance cursor over the matching raw characters consumed by `suffix`.
      const rawSuffixLen = stripSpeakerBrackets ? (/^[\[\]\S]+/.exec(rawTail)?.[0].length || 0) : suffix.length;
      const picked = inShown(w.i);
      out.push(
        <span key={`${keyPrefix}-${w.i}`} className="whitespace-nowrap">
          {prefix}
          <button type="button" data-wi={w.i} onClick={e => onClick(e, w.i)} title={glosses?.[w.i]}
            className={`inline rounded px-0.5 -mx-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${glosses?.[w.i] ? 'relative' : ''} ${picked ? 'bg-brand-500 text-white dark:bg-brand-500' : `hover:bg-brand-100 dark:hover:bg-slate-700 ${classFor(w.i)}`}`}>
            {w.text}
            {glosses?.[w.i] && (
              <span aria-hidden="true" dir="rtl" lang="fa"
                className="absolute left-1/2 -translate-x-1/2 top-[0.05em] whitespace-nowrap font-fa font-normal not-italic text-[0.6em] leading-none text-brand-700/90 dark:text-brand-300/90 pointer-events-none select-none">
                {glosses[w.i]}
              </span>
            )}
          </button>
          {suffix}
        </span>,
      );
      cursor = w.end + rawSuffixLen;
      const next = words[k + 1];
      if (picked && next && inShown(next.i) && next.start > cursor) {
        out.push(<span key={`${keyPrefix}-g${w.i}`} className="bg-brand-500/25">{cleanBracketText(section.text.slice(cursor, next.start))}</span>);
        cursor = next.start;
      }
    });
    if (cursor < runEnd) {
      const tailText = cleanBracketText(section.text.slice(cursor, runEnd), words.length === 0 && stripSpeakerBrackets);
      if (tailText) out.push(tailText);
    }
    return out;
  };

  return (
    <div ref={box} dir="ltr" lang="en"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={end}
      onContextMenu={e => { if ((e.target as HTMLElement).closest('[data-wi]')) e.preventDefault(); }}
      style={fontSize ? { fontSize } : undefined}
      className={`font-read ${fontSize ? '' : 'text-[17px] md:text-[19px]'} ${glossed ? 'leading-[2.1]' : 'leading-[1.8]'} text-slate-800 dark:text-slate-100 max-w-[68ch] select-none [-webkit-touch-callout:none]`}>
      {section.paragraphs.map((p, pi) => {
        const pSpans = section.scriptSpans?.filter(s => s.end > p.start && s.start < p.end);
        let parts: React.ReactNode[];

        if (!pSpans || pSpans.length === 0) {
          parts = renderWordRun(p.start, p.end, p.words, `p${pi}`);
        } else {
          parts = [];
          let segCursor = p.start;
          let afterSpeaker = false;
          pSpans.forEach((sp, si) => {
            const spStart = Math.max(p.start, sp.start);
            const spEnd = Math.min(p.end, sp.end);
            if (spStart > segCursor) {
              const proseStart = afterSpeaker
                ? segCursor + (/^[ \t]+/.exec(section.text.slice(segCursor, spStart))?.[0].length || 0)
                : segCursor;
              if (proseStart < spStart) {
                const segWords = p.words.filter(w => w.start >= proseStart && w.end <= spStart);
                parts.push(...renderWordRun(proseStart, spStart, segWords, `p${pi}-r${si}`));
              }
              afterSpeaker = false;
            }
            const spanWords = p.words.filter(w => w.start >= spStart && w.end <= spEnd);
            if (sp.kind === 'speaker') {
              if (spStart > p.start) {
                parts.push(<span key={`p${pi}-br${si}`} aria-hidden="true" className="block h-2.5" />);
              }
              parts.push(
                <span
                  key={`p${pi}-spk${si}`}
                  data-script-role="speaker"
                  className="inline-block font-sans text-[0.76em] font-bold uppercase tracking-[0.06em] text-brand-700 dark:text-brand-300 mr-2 align-baseline"
                >
                  {renderWordRun(spStart, spEnd, spanWords, `p${pi}-sw${si}`, true)}
                </span>,
              );
              afterSpeaker = true;
            } else {
              parts.push(
                <span
                  key={`p${pi}-cue${si}`}
                  data-script-role="cue"
                  className="font-sans text-[0.8em] italic font-normal text-slate-400 dark:text-slate-500 mx-0.5 align-baseline"
                >
                  {renderWordRun(spStart, spEnd, spanWords, `p${pi}-cw${si}`)}
                </span>,
              );
              afterSpeaker = false;
            }
            segCursor = spEnd;
          });
          if (segCursor < p.end) {
            const proseStart = afterSpeaker
              ? segCursor + (/^[ \t]+/.exec(section.text.slice(segCursor, p.end))?.[0].length || 0)
              : segCursor;
            if (proseStart < p.end) {
              const tailWords = p.words.filter(w => w.start >= proseStart && w.end <= p.end);
              parts.push(...renderWordRun(proseStart, p.end, tailWords, `p${pi}-tail`));
            }
          }
        }

        if (!paragraphFooter) return <p key={pi} className="mb-3 md:mb-4 last:mb-0">{parts}</p>;
        return (
          <div key={pi} className="mb-3 md:mb-4 last:mb-0">
            <p>{parts}</p>
            {paragraphFooter(pi)}
          </div>
        );
      })}
    </div>
  );
};
