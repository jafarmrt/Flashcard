// File: /services/scriptText.ts
// Parses screenplay and audio-annotated book passages (speaker tags such as
// `[VICTOR]:` or `[ DANIEL / TROY]:`, human vocal cues such as `[LAUGHS]` or
// `[BREATHING HEAVILY]`, delivery cues such as `[MUFFLED]` -> `[NORMAL AUDIO]`,
// and technical cues such as `[SPEAKING INDISTINCTLY]`).
//
// Stored chapter text is never mutated; instead this module gives:
//   1. character/cue spans for clean visual formatting in ReaderText;
//   2. clean prose without speaker labels or stage brackets for extraction;
//   3. multi-speaker + acting-style speech pieces for Gemini 3.8 Flash TTS,
//      plus clean tag-free fallback text for device voices and OpenRouter.

export const DEFAULT_NARRATOR_VOICE = 'Kore';

export const GEMINI_VOICE_POOL = [
  'Kore',
  'Charon',
  'Iapetus',
  'Erinome',
  'Achernar',
  'Sulafat',
  'Puck',
  'Zephyr',
  'Aoede',
  'Orus',
] as const;

export type CueKind = 'vocal' | 'delivery' | 'technical';

export interface CueClassification {
  kind: CueKind;
  burst?: string; // Gemini TTS vocal burst tag(s): <laugh>, <gasp>, <breath>
  style?: string; // English acting/acoustic instruction for speechMetadata.style
  reset?: boolean; // [NORMAL AUDIO] / [CLEAR AUDIO] resets delivery back to clear speech
}

export interface ScriptSpan {
  kind: 'speaker' | 'cue';
  start: number; // start offset in section/paragraph text
  end: number;   // end offset in section/paragraph text
  label: string; // normalized speaker key ("DANIEL / TROY", "VICTOR") or cue text ("MUFFLED")
  cue?: CueClassification;
}

export interface DirectedSpeechTurn {
  speaker: string; // API-safe speaker alias ("Narrator", "Victor", "Daniel", "Tech")
  speakerKey: string; // canonical normalized speaker ("NARRATOR", "DANIEL / TROY", "VICTOR")
  voice: string; // Gemini prebuilt voice name
  text: string; // spoken text (may include <laugh>, <gasp>, <breath> vocal bursts)
  style?: string; // speechMetadata.style
}

export interface DirectedSpeakerConfig {
  speaker: string;
  voice: string;
}

export interface DirectedPiecePayload {
  speakers: DirectedSpeakerConfig[]; // 1 or 2 speakers max per Gemini TTS request
  turns: DirectedSpeechTurn[];
  fallbackText: string; // pure spoken English prose with zero tags/brackets
}

const NON_SPEAKER_LINE_HEADERS = new Set([
  'NOTE', 'NOTES', 'WARNING', 'CAUTION', 'IMPORTANT', 'TIP', 'TIPS',
  'EXAMPLE', 'EXAMPLES', 'SUMMARY', 'TLDR', 'DATE', 'TIME', 'SUBJECT',
  'FROM', 'TO', 'RE', 'PS', 'NB', 'TODO', 'HTTP', 'HTTPS', 'URL', 'SOURCE',
]);

const NON_SPEAKER_PREFIX_RE = /^(?:CHAPTER|PART|SECTION|BOOK|ACT|SCENE|STEP|RULE|PHASE|ITEM|FIGURE|TABLE|APPENDIX|PAGE|LINE|VERSE|EPISODE|TRACK)\b/;

// Known stage/audio cue terms so lowercase `[laughs]` or `(whispers)` are caught
// without ever mistaking editorial prose brackets like `[they]` or `[his brother]`
// or acronyms like `(NASA)` for stage directions.
const KNOWN_CUE_RE = /\b(?:LAUGH\w*|CHUCKL\w*|GIGGL\w*|SNICKER\w*|GASP\w*|CHOK\w*|COUGH\w*|WHEEZ\w*|SPLUTTER\w*|BREATH\w*|PANT\w*|HYPERVENTILAT\w*|SIGH\w*|EXHAL\w*|INHAL\w*|GROAN\w*|MOAN\w*|GRUNT\w*|SOB|SOBS|SOBBING|CRYING|SNIFFL\w*|SHUDDER\w*|CLEARS?\s+THROAT|MUFFLED|UNMUFFLED|NORMAL\s+AUDIO|CLEAR\s+AUDIO|NORMAL\s+VOICE|SPEAKING\s+NORMALLY|SPEAKING\s+INDISTINCT\w*|INDISTINCT\w*|INAUDIBLE|UNINTELLIGIBLE|WHISPER\w*|SOTTO\s+VOCE|SHOUT\w*|YELL\w*|SCREAM\w*|MURMUR\w*|MUTTER\w*|OVER\s+RADIO|ON\s+RADIO|THROUGH\s+COMMS|OVER\s+INTERCOM|DISTANT\w*|MUSIC\s+PLAYING|APPLAUSE|FOOTSTEPS|GUNSHOT\w*|SIREN\w*|ALARM\w*|STATIC|NO\s+AUDIO)\b/i;

const QUICK_SCRIPT_CHECK_RE = /[\[(]|[A-Z]{2,}[A-Z0-9 /&.'-]*:\s/;

export const normalizeSpeakerKey = (raw: string): string => {
  const cleaned = raw
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!cleaned || cleaned === 'NARRATOR' || cleaned === 'VOICEOVER' || cleaned === 'V.O.' || cleaned === 'VO') {
    return 'NARRATOR';
  }
  return cleaned;
};

// Deterministic FNV-1a hash so every character keeps the exact same voice across
// all sections and chapters of a book, while never colliding with the narrator's voice.
const hashString = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const voiceForSpeaker = (
  speakerKey: string,
  narratorVoice: string = DEFAULT_NARRATOR_VOICE,
): string => {
  const primary = GEMINI_VOICE_POOL.includes(narratorVoice as any)
    ? narratorVoice
    : DEFAULT_NARRATOR_VOICE;
  const norm = normalizeSpeakerKey(speakerKey);
  if (norm === 'NARRATOR') return primary;
  const pool = GEMINI_VOICE_POOL.filter(v => v !== primary);
  if (pool.length === 0) return primary;
  // Salt slightly so short names spread evenly across the 9 character voices.
  const idx = hashString(`lingua-cast:${norm}`) % pool.length;
  return pool[idx];
};

// Clean alphabetic speaker alias for Gemini's `speechMetadata.speaker` and
// `multiSpeakerVoiceConfig` ("DANIEL / TROY" -> "Daniel", "GUARD 2" -> "GuardTwo").
const DIGIT_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export const apiSpeakerAlias = (speakerKey: string, usedAliases?: Map<string, string>): string => {
  const norm = normalizeSpeakerKey(speakerKey);
  if (usedAliases?.has(norm)) return usedAliases.get(norm)!;
  if (norm === 'NARRATOR') {
    usedAliases?.set(norm, 'Narrator');
    return 'Narrator';
  }
  const words = norm
    .replace(/\d/g, d => ` ${DIGIT_WORDS[Number(d)] || ''} `)
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  let candidate = words[0] || 'Speaker';
  if (usedAliases) {
    const taken = new Set(usedAliases.values());
    if (taken.has(candidate) && words.length > 1) {
      candidate = words.slice(0, 2).join('');
    }
    let suffix = 2;
    while (taken.has(candidate)) {
      candidate = `${words[0] || 'Speaker'}${DIGIT_WORDS[suffix] || 'Alt'}`;
      suffix++;
    }
    usedAliases.set(norm, candidate);
  }
  return candidate;
};

export const classifyStageCue = (rawCue: string): CueClassification => {
  const cue = rawCue.replace(/\s+/g, ' ').trim();
  const upper = cue.toUpperCase();

  // 1. Explicit technical / unintelligible / ambient SFX cues -> silent in TTS.
  if (
    /\b(?:INDISTINCT\w*|INAUDIBLE|UNINTELLIGIBLE|CHATTER\w*|OVERLAPPING|CROSS\s*TALK|FOREIGN\s+LANGUAGE|SPEAKING\s+(?:SPANISH|FRENCH|GERMAN|RUSSIAN|ARABIC|CHINESE|JAPANESE)|MUSIC|SONG|SINGING|INSTRUMENTAL|STATIC|FEEDBACK|BEEP\w*|TONE|ALARM\w*|SIREN\w*|RINGING|BUZZ\w*|CLICK\w*|DOOR\w*|FOOTSTEPS|THUD\w*|CRASH\w*|BANG\w*|EXPLOSION|GUNSHOT\w*|THUNDER|APPLAUSE|CHEERING|SILENCE|PAUSE|BEAT|NO\s+AUDIO|AUDIO\s+CUTS)\b/.test(
      upper,
    )
  ) {
    return { kind: 'technical' };
  }

  // 2. Acoustic / delivery reset cues ([NORMAL AUDIO], [CLEAR AUDIO]).
  if (/\b(?:NORMAL\s+AUDIO|CLEAR\s+AUDIO|NORMAL\s+VOICE|SPEAKING\s+NORMALLY|UNMUFFLED|REGULAR\s+VOICE)\b/.test(upper)) {
    return {
      kind: 'delivery',
      style: 'Clear, natural voice',
      reset: true,
    };
  }

  // 3. Human vocal bursts (<laugh>, <gasp>, <breath>) performed by the speaker.
  if (/\b(?:LAUGH\w*|CHUCKL\w*|GIGGL\w*|SNICKER\w*)\b/.test(upper)) {
    return { kind: 'vocal', burst: '<laugh>', style: 'Laughing naturally' };
  }
  if (/\b(?:CHOK\w*|COUGH\w*|SPLUTTER\w*|WHEEZ\w*)\b/.test(upper)) {
    return { kind: 'vocal', burst: '<gasp> <breath>', style: 'Choking, strained, gasping for air' };
  }
  if (/\bGASP\w*\b/.test(upper)) {
    return { kind: 'vocal', burst: '<gasp>', style: 'Sharp, startled gasp' };
  }
  if (/\b(?:BREATHING\s+HEAVILY|HEAVY\s+BREATHING|PANT\w*|OUT\s+OF\s+BREATH|HYPERVENTILAT\w*)\b/.test(upper)) {
    return {
      kind: 'vocal',
      burst: '<breath> <breath>',
      style: /\bPANT\w*\b/.test(upper)
        ? 'Rapid panting, out of breath'
        : 'Heavy, labored breathing, out of breath',
    };
  }
  if (/\b(?:GROAN\w*|MOAN\w*|GRUNT\w*)\b/.test(upper)) {
    return { kind: 'vocal', burst: '<breath>', style: 'Pained, strained vocalization' };
  }
  if (/\b(?:SOB|SOBS|SOBBING|CRYING|SNIFFL\w*|SHUDDER\w*)\b/.test(upper)) {
    return { kind: 'vocal', burst: '<breath>', style: 'Emotional, trembling voice' };
  }
  if (/\b(?:SIGH\w*|EXHAL\w*|INHAL\w*|BREATH|BREATHES|BREATHING|CLEARS?\s+THROAT)\b/.test(upper)) {
    return { kind: 'vocal', burst: '<breath>', style: 'Deep, audible sigh' };
  }

  // 4. Delivery / acting / acoustic modifiers applied to following dialogue.
  if (/\b(?:MUFFLED|THROUGH\s+DOOR|UNDERWATER)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Muffled, distant voice' };
  }
  if (/\b(?:OVER\s+RADIO|ON\s+RADIO|THROUGH\s+COMMS|OVER\s+INTERCOM|ON\s+PHONE|ON\s+SPEAKER)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Crisp, tense voice over comms' };
  }
  if (/\b(?:DISTANT\w*|FAR\s+AWAY|FAINTLY|ECHOING)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Distant, faint voice' };
  }
  if (/\b(?:WHISPER\w*|SOTTO\s+VOCE|HUSHED|QUIETLY|MURMUR\w*|MUTTER\w*|UNDER\s+\w+\s+BREATH)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Soft, urgent whisper' };
  }
  if (/\b(?:SHOUT\w*|YELL\w*|SCREAM\w*|ROAR\w*|BARK\w*)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Loud, urgent, shouting' };
  }
  if (/\b(?:WEAKLY|STRAINED|IN\s+PAIN|PAINFULLY|HOARSE\w*|RASP\w*|TREMBLING|SHAKING|SHAKILY|STAMMER\w*|STUTTER\w*|DAZED|GROGG\w*)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Weak, strained, trembling voice' };
  }
  if (/\b(?:CALMLY|GENTLY|SOFTLY|SOOTHING\w*|REASSURING\w*)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Calm, gentle, reassuring' };
  }
  if (/\b(?:URGENTLY|FRANTIC\w*|PANICKED|BREATHLESSLY|HURRIEDLY)\b/.test(upper)) {
    return { kind: 'delivery', style: 'Urgent, tense, hurried' };
  }
  if (/\b(?:ANGRILY|FURIOUSLY|STERNLY|SHARPLY|COLDLY|SARCASTIC\w*|DRILY|SADLY|TEARFULLY)\b/.test(upper)) {
    return { kind: 'delivery', style: `${cue.charAt(0).toUpperCase()}${cue.slice(1).toLowerCase()} tone` };
  }

  // Any other all-caps stage bracket (e.g. [THERMAL FLUSH HISSES]) is treated
  // as non-spoken stage direction so it is never read aloud.
  return { kind: 'technical' };
};

const isValidSpeakerLabel = (raw: string, bracketed: boolean): boolean => {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length > 34) return false;
  if (/[a-z]/.test(trimmed)) return false;
  if (!/[A-Z]{2}/.test(trimmed)) return false;
  if (!bracketed) {
    if (NON_SPEAKER_LINE_HEADERS.has(trimmed)) return false;
    if (NON_SPEAKER_PREFIX_RE.test(trimmed)) return false;
  }
  return true;
};

const isStageCueContent = (raw: string, bracketed: boolean): boolean => {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length > 65) return false;
  if (KNOWN_CUE_RE.test(trimmed)) return true;
  if (bracketed && /[A-Z]{2}/.test(trimmed) && !/[a-z]/.test(trimmed)) return true;
  return false;
};

// Scans `text` for speaker headers (`[VICTOR]:`, `[ DANIEL / TROY]:`, or
// line-start `VICTOR:`) and stage/audio cues (`[MUFFLED]`, `[LAUGHS]`, etc.).
export const parseScriptSpans = (text: string): ScriptSpan[] => {
  if (!text || !QUICK_SCRIPT_CHECK_RE.test(text)) return [];
  const spans: ScriptSpan[] = [];

  // 1. Bracketed speaker tags `[ SPEAKER ]:` and bracketed stage cues `[ CUE ]`.
  const bracketRe = /\[\s*([^\[\]\n]{1,65}?)\s*\](\s*:)?/g;
  for (const m of text.matchAll(bracketRe)) {
    const start = m.index!;
    const end = start + m[0].length;
    const inner = m[1];
    const hasColon = Boolean(m[2]);
    if (hasColon) {
      if (isValidSpeakerLabel(inner, true)) {
        spans.push({
          kind: 'speaker',
          start,
          end,
          label: normalizeSpeakerKey(inner),
        });
      }
    } else if (isStageCueContent(inner, true)) {
      spans.push({
        kind: 'cue',
        start,
        end,
        label: inner.replace(/\s+/g, ' ').trim(),
        cue: classifyStageCue(inner),
      });
    }
  }

  const overlaps = (a: number, b: number) => spans.some(s => a < s.end && b > s.start);

  // 2. Unbracketed line-start uppercase speaker headers (`VICTOR: Keep breathing.`).
  const lineSpeakerRe = /(?:^|\n)([ \t]*)([A-Z][A-Z0-9 /&.'-]{1,27}?):(?=[ \t]+\S)/g;
  for (const m of text.matchAll(lineSpeakerRe)) {
    const leadLen = (m[0].startsWith('\n') ? 1 : 0) + m[1].length;
    const start = m.index! + leadLen;
    const end = m.index! + m[0].length;
    const inner = m[2];
    if (!overlaps(start, end) && isValidSpeakerLabel(inner, false)) {
      spans.push({
        kind: 'speaker',
        start,
        end,
        label: normalizeSpeakerKey(inner),
      });
    }
  }

  // 3. Parenthetical known vocal/delivery cues such as `(laughs)` or `(WHISPERS)`.
  const parenRe = /\(\s*([^()\n]{2,45}?)\s*\)/g;
  for (const m of text.matchAll(parenRe)) {
    const start = m.index!;
    const end = start + m[0].length;
    const inner = m[1];
    if (!overlaps(start, end) && isStageCueContent(inner, false)) {
      spans.push({
        kind: 'cue',
        start,
        end,
        label: inner.replace(/\s+/g, ' ').trim(),
        cue: classifyStageCue(inner),
      });
    }
  }

  spans.sort((a, b) => a.start - b.start);
  return spans;
};

// Strips speaker tags and stage cues from a single sentence (used by reader
// word lookup so `sourceSentence` never contains `[VICTOR]: [MUFFLED]`).
export const cleanProseSentence = (sentence: string): string => {
  const spans = parseScriptSpans(sentence);
  if (spans.length === 0) return sentence.replace(/\s+/g, ' ').trim();
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += sentence.slice(cursor, span.start);
    out += ' ';
    cursor = span.end;
  }
  out += sentence.slice(cursor);
  return out.replace(/\s+/g, ' ').trim();
};

// Strips speaker headers and stage cues from a whole passage before vocabulary
// extraction, candidate scanning, or sentence matching, turning inline speaker
// switches into clean sentence breaks so two characters' lines never merge.
export const cleanProseForExtraction = (text: string): string => {
  const spans = parseScriptSpans(text);
  if (spans.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += text.slice(cursor, span.start);
    out += span.kind === 'speaker' ? '\n' : ' ';
    cursor = span.end;
  }
  out += text.slice(cursor);
  return out
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export const directedSignature = (directed?: DirectedPiecePayload): string => {
  if (!directed) return '';
  const speakers = directed.speakers.map(s => `${s.speaker}=${s.voice}`).join(',');
  const turns = directed.turns
    .map(t => `${t.speaker}|${t.voice}|${t.style || ''}|${t.text.replace(/\s+/g, ' ').trim()}`)
    .join('\n');
  return `DIRECTED:v1\n${speakers}\n${turns}`;
};

// Minimal structural shape of ReaderSection needed to build pieces without
// introducing a circular runtime import on readerText.ts.
interface SectionLike {
  text: string;
  paragraphs: { start: number; end: number; words: { i: number; text: string; start: number; end: number; sentence: number }[] }[];
  words: { i: number; text: string; start: number; end: number; sentence: number }[];
  sentences: { start: number; end: number; first: number; last: number }[];
  scriptSpans?: ScriptSpan[];
}

export interface ScriptBuiltPiece {
  text: string;
  displayText?: string;
  from: number;
  to: number;
  paragraph: number;
  directed?: DirectedPiecePayload;
}

interface AtomicUnit {
  speakerKey: string;
  aiText: string;
  plainText: string;
  cueSummary?: string;
  style?: string;
  wordCount: number;
  from: number;
  to: number;
}

const countSpokenWords = (text: string): number =>
  (text.replace(/<(?:laugh|gasp|breath)>/g, ' ').match(/\S+/g) || []).length;

const combineStyles = (deliveryStyle?: string, vocalStyles?: string[]): string | undefined => {
  const parts = [deliveryStyle, ...(vocalStyles || [])].filter((s): s is string => Boolean(s));
  if (parts.length === 0) return undefined;
  return Array.from(new Set(parts)).join('; ');
};

const wordBoundsInParagraph = (
  pWords: { i: number; start: number; end: number }[],
  charStart: number,
  charEnd: number,
): { from: number; to: number } => {
  if (pWords.length === 0) return { from: 0, to: 0 };
  let first = -1;
  let last = -1;
  for (const w of pWords) {
    if (w.end > charStart && w.start < charEnd) {
      if (first < 0) first = w.i;
      last = w.i;
    }
  }
  if (first >= 0) return { from: first, to: last };
  const after = pWords.find(w => w.start >= charStart) || pWords[pWords.length - 1];
  return { from: after.i, to: after.i };
};

// Splits a clean prose run inside a single speaker's turn into sentence/word
// slices no longer than `cut` words so long monologues still obey piece limits.
const sliceProseRun = (
  sectionText: string,
  runStart: number,
  runEnd: number,
  pWords: { i: number; start: number; end: number; sentence: number }[],
  cut: number,
): { text: string; charStart: number; charEnd: number }[] => {
  const raw = sectionText.slice(runStart, runEnd);
  if (!raw.trim()) return [];
  const runWords = pWords.filter(w => w.start >= runStart && w.end <= runEnd);
  if (runWords.length === 0) {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    return /[A-Za-z0-9]/.test(trimmed) ? [{ text: trimmed, charStart: runStart, charEnd: runEnd }] : [];
  }

  // Group words by `sentence` index from ReaderSection, then slice > `cut`.
  const groups: typeof runWords[] = [];
  for (const w of runWords) {
    const last = groups[groups.length - 1];
    if (!last || last[0].sentence !== w.sentence) groups.push([w]);
    else last.push(w);
  }

  const out: { text: string; charStart: number; charEnd: number }[] = [];
  groups.forEach((g, gi) => {
    const nextGroupStart = gi + 1 < groups.length ? groups[gi + 1][0].start : runEnd;
    const groupCharStart = gi === 0 ? runStart : g[0].start;
    for (let a = 0; a < g.length; a += cut) {
      const b = Math.min(a + cut - 1, g.length - 1);
      const cStart = a === 0 ? groupCharStart : g[a].start;
      const cEnd = b === g.length - 1 ? nextGroupStart : g[b + 1].start;
      const sliceText = sectionText.slice(cStart, cEnd).replace(/\s+/g, ' ').trim();
      if (sliceText) out.push({ text: sliceText, charStart: cStart, charEnd: cEnd });
    }
  });
  return out;
};

const paragraphUnits = (
  section: SectionLike,
  pIndex: number,
  spans: ScriptSpan[],
  cut: number,
): AtomicUnit[] => {
  const p = section.paragraphs[pIndex];
  const units: AtomicUnit[] = [];

  let speakerKey = 'NARRATOR';
  let deliveryStyle: string | undefined;
  let pendingBursts: string[] = [];
  let pendingVocalStyles: string[] = [];
  let pendingCueLabels: string[] = [];
  let turnAnchorStart = p.start;
  let pendingEnd = p.start;

  const flushPendingVocalOnly = () => {
    if (pendingBursts.length === 0) return;
    const bounds = wordBoundsInParagraph(p.words, turnAnchorStart, pendingEnd);
    units.push({
      speakerKey,
      aiText: pendingBursts.join(' '),
      plainText: '',
      cueSummary: pendingCueLabels.join(', ').toLowerCase(),
      style: combineStyles(deliveryStyle, pendingVocalStyles),
      wordCount: Math.max(1, pendingBursts.length),
      from: bounds.from,
      to: bounds.to,
    });
    pendingBursts = [];
    pendingVocalStyles = [];
    pendingCueLabels = [];
  };

  const emitProseRange = (cStart: number, cEnd: number) => {
    const slices = sliceProseRun(section.text, cStart, cEnd, p.words, cut);
    for (const sl of slices) {
      const hasBursts = pendingBursts.length > 0;
      const aiText = hasBursts ? `${pendingBursts.join(' ')} ${sl.text}`.trim() : sl.text;
      const style = combineStyles(deliveryStyle, hasBursts ? pendingVocalStyles : undefined);
      const startForBounds = hasBursts || units.length === 0 || units[units.length - 1].speakerKey !== speakerKey
        ? Math.min(turnAnchorStart, sl.charStart)
        : sl.charStart;
      const bounds = wordBoundsInParagraph(p.words, startForBounds, sl.charEnd);
      units.push({
        speakerKey,
        aiText,
        plainText: sl.text,
        style,
        wordCount: Math.max(1, countSpokenWords(sl.text)),
        from: bounds.from,
        to: bounds.to,
      });
      pendingBursts = [];
      pendingVocalStyles = [];
      pendingCueLabels = [];
      turnAnchorStart = sl.charEnd;
    }
  };

  let cursor = p.start;
  for (const span of spans) {
    if (span.start > cursor) {
      emitProseRange(cursor, span.start);
    }
    if (span.kind === 'speaker') {
      flushPendingVocalOnly();
      speakerKey = span.label;
      deliveryStyle = undefined;
      turnAnchorStart = span.start;
      pendingEnd = span.end;
    } else if (span.kind === 'cue' && span.cue) {
      if (span.cue.kind === 'vocal' && span.cue.burst) {
        if (pendingBursts.length === 0 && turnAnchorStart < cursor) {
          turnAnchorStart = span.start;
        }
        pendingBursts.push(span.cue.burst);
        if (span.cue.style) pendingVocalStyles.push(span.cue.style);
        pendingCueLabels.push(span.label);
        pendingEnd = span.end;
      } else if (span.cue.kind === 'delivery' && span.cue.style) {
        flushPendingVocalOnly();
        deliveryStyle = span.cue.style;
        pendingEnd = span.end;
      }
      // `technical` cues produce nothing: if the whole turn only has a technical
      // cue (e.g. `[VICTOR]: [SPEAKING INDISTINCTLY]`), nothing is emitted.
    }
    cursor = span.end;
  }

  if (cursor < p.end) {
    emitProseRange(cursor, p.end);
  }
  flushPendingVocalOnly();

  return units;
};

// Builds speech pieces for one paragraph that contains screenplay/cue spans.
// - In AI mode (`maxWords > 0`), groups consecutive turns up to `maxWords` while
//   keeping at most 2 distinct speakers per piece (Gemini's `multiSpeakerVoiceConfig`
//   accepts 1 or 2 speakers), assigning each character a consistent distinct voice.
// - In device mode (`maxWords === 0`), emits clean tag-free sentences one by one
//   and skips non-verbal cue-only turns so brackets/tags are never read aloud.
export const buildAnnotatedParagraphPieces = (
  section: SectionLike,
  pIndex: number,
  spans: ScriptSpan[],
  maxWords: number,
  firstMaxWords: number,
  existingPiecesCount: number,
  narratorVoice: string = DEFAULT_NARRATOR_VOICE,
  longestSentence = 40,
): ScriptBuiltPiece[] => {
  const aiMode = maxWords > 0;
  const cut = aiMode ? maxWords : longestSentence;
  const units = paragraphUnits(section, pIndex, spans, cut);
  if (units.length === 0) return [];

  if (!aiMode) {
    return units
      .filter(u => u.plainText.trim().length > 0)
      .map(u => ({
        text: u.plainText,
        displayText: u.speakerKey === 'NARRATOR' ? u.plainText : `${u.speakerKey}: ${u.plainText}`,
        from: u.from,
        to: u.to,
        paragraph: pIndex,
      }));
  }

  const out: ScriptBuiltPiece[] = [];
  let bucket: AtomicUnit[] = [];
  let bucketSpeakers = new Set<string>();
  let bucketWords = 0;

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const aliases = new Map<string, string>();
    const speakerOrder: string[] = [];
    for (const u of bucket) {
      if (!speakerOrder.includes(u.speakerKey)) speakerOrder.push(u.speakerKey);
      apiSpeakerAlias(u.speakerKey, aliases);
    }

    // Assign voices: Narrator gets `narratorVoice`, characters get their hashed
    // voice; if 2 characters in the same piece ever hash to the same voice,
    // step the second speaker to the next distinct voice in GEMINI_VOICE_POOL.
    const voicesBySpeakerKey = new Map<string, string>();
    const usedVoices = new Set<string>();
    for (const sk of speakerOrder) {
      let chosen = voiceForSpeaker(sk, narratorVoice);
      if (usedVoices.has(chosen)) {
        const alt = GEMINI_VOICE_POOL.find(v => !usedVoices.has(v) && v !== narratorVoice)
          || GEMINI_VOICE_POOL.find(v => !usedVoices.has(v))
          || chosen;
        chosen = alt;
      }
      voicesBySpeakerKey.set(sk, chosen);
      usedVoices.add(chosen);
    }

    const speakers: DirectedSpeakerConfig[] = speakerOrder.map(sk => ({
      speaker: aliases.get(sk)!,
      voice: voicesBySpeakerKey.get(sk)!,
    }));

    const turns: DirectedSpeechTurn[] = [];
    for (const u of bucket) {
      const alias = aliases.get(u.speakerKey)!;
      const voice = voicesBySpeakerKey.get(u.speakerKey)!;
      const prev = turns[turns.length - 1];
      if (prev && prev.speakerKey === u.speakerKey && (prev.style || '') === (u.style || '')) {
        prev.text = `${prev.text} ${u.aiText}`.replace(/\s+/g, ' ').trim();
      } else {
        turns.push({
          speaker: alias,
          speakerKey: u.speakerKey,
          voice,
          text: u.aiText,
          ...(u.style ? { style: u.style } : {}),
        });
      }
    }

    const fallbackText = bucket
      .map(u => u.plainText)
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const displayLines: string[] = [];
    let lastShownSpeaker = '';
    for (const u of bucket) {
      const lineBody = u.plainText || (u.cueSummary ? `(${u.cueSummary})` : '');
      if (!lineBody) continue;
      if (u.speakerKey === 'NARRATOR') {
        displayLines.push(lineBody);
        lastShownSpeaker = 'NARRATOR';
      } else if (u.speakerKey === lastShownSpeaker && displayLines.length > 0) {
        displayLines[displayLines.length - 1] = `${displayLines[displayLines.length - 1]} ${lineBody}`;
      } else {
        displayLines.push(`${u.speakerKey}: ${lineBody}`);
        lastShownSpeaker = u.speakerKey;
      }
    }
    const displayText = displayLines.join(' · ') || fallbackText;

    out.push({
      // Non-empty text keeps piece filtering and driving checks happy even on
      // rare standalone vocal-burst paragraphs; fallbackText holds pure prose.
      text: fallbackText || '…',
      displayText,
      from: bucket[0].from,
      to: bucket[bucket.length - 1].to,
      paragraph: pIndex,
      directed: {
        speakers,
        turns,
        fallbackText,
      },
    });

    bucket = [];
    bucketSpeakers = new Set<string>();
    bucketWords = 0;
  };

  for (const unit of units) {
    const limit = existingPiecesCount + out.length === 0 ? firstMaxWords : maxWords;
    const wouldAddThirdSpeaker = !bucketSpeakers.has(unit.speakerKey) && bucketSpeakers.size >= 2;
    const wouldExceedWords = bucket.length > 0 && bucketWords + unit.wordCount > limit;
    if (wouldAddThirdSpeaker || wouldExceedWords) {
      flushBucket();
    }
    bucket.push(unit);
    bucketSpeakers.add(unit.speakerKey);
    bucketWords += unit.wordCount;
  }
  flushBucket();

  return out;
};
