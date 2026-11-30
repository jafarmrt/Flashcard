import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyStageCue,
  cleanProseForExtraction,
  parseScriptSpans,
  voiceForSpeaker,
} from '../services/scriptText';
import { readerSection, sentenceOf } from '../services/readerText';
import { sectionPiecesForVoice } from '../services/readAloud';
import { candidateWords } from '../services/freeCandidates';
import { extractFromLongText } from '../services/extractionPipeline';
import { bookmarkCandidateWords } from '../services/drivingMode';
import { masteryMarks } from '../services/readerMarks';
import { indexCards } from '../services/cardLookup';
import { cleanDirectedSpeech, generateDirectedSpeech } from '../server/speech';
import type { Flashcard } from '../types';

const SAMPLE_PASSAGE =
  "The process is violently painful and his core body temperature is lagging; Victor and the techs administer a thermal flush to stabilize him.[ DANIEL / TROY]: [BREATHING HEAVILY] [VICTOR]: [SPEAKING INDISTINCTLY] [TECH]: Where are you?[ DANIEL / TROY]: [LAUGHS] [GASPS] [VICTOR]: Troy?[ DANIEL / TROY]: [PANTING] [VICTOR]: [MUFFLED] Troy? Keep breathing, buddy. Keep breathing. Look up at me. Keep breathing. You're okay. Keep breathing, Troy. There you go. [NORMAL AUDIO] Try to breathe. Try to breathe. Okay. Okay.[ DANIEL / TROY]: [CHOKES] [VICTOR]: Easy. Can you hear me? Okay. We had to rapid-sequence you, I'm sorry.[ TECH]: Sir.[ VICTOR]: Oh, fuck. Yes. Listen, your core temperature is lagging.";

test('parseScriptSpans classifies speakers, human vocal bursts, acoustic delivery styles, and technical cues', () => {
  const spans = parseScriptSpans(SAMPLE_PASSAGE);
  const speakers = spans.filter(s => s.kind === 'speaker').map(s => s.label);
  assert.deepEqual(speakers, [
    'DANIEL / TROY',
    'VICTOR',
    'TECH',
    'DANIEL / TROY',
    'VICTOR',
    'DANIEL / TROY',
    'VICTOR',
    'DANIEL / TROY',
    'VICTOR',
    'TECH',
    'VICTOR',
  ]);

  assert.equal(classifyStageCue('BREATHING HEAVILY').kind, 'vocal');
  assert.equal(classifyStageCue('BREATHING HEAVILY').burst, '<breath> <breath>');
  assert.equal(classifyStageCue('LAUGHS').burst, '<laugh>');
  assert.equal(classifyStageCue('GASPS').burst, '<gasp>');
  assert.equal(classifyStageCue('PANTING').burst, '<breath> <breath>');
  assert.equal(classifyStageCue('CHOKES').burst, '<gasp> <breath>');
  assert.equal(classifyStageCue('SPEAKING INDISTINCTLY').kind, 'technical');
  assert.equal(classifyStageCue('MUFFLED').kind, 'delivery');
  assert.match(classifyStageCue('MUFFLED').style || '', /Muffled/i);
  assert.equal(classifyStageCue('NORMAL AUDIO').reset, true);
});

test('voiceForSpeaker reserves primary voice for Narrator and assigns stable distinct character voices', () => {
  const narrator = voiceForSpeaker('NARRATOR', 'Kore');
  const daniel = voiceForSpeaker('DANIEL / TROY', 'Kore');
  const victor = voiceForSpeaker('VICTOR', 'Kore');
  const tech = voiceForSpeaker('TECH', 'Kore');

  assert.equal(narrator, 'Kore');
  assert.notEqual(daniel, 'Kore');
  assert.notEqual(victor, 'Kore');
  assert.notEqual(tech, 'Kore');
  assert.equal(voiceForSpeaker('[ VICTOR ]'.slice(1, -1), 'Kore'), victor, 'whitespace variations normalize to exact same character voice');
});

test('sectionPiecesForVoice builds multi-speaker Gemini pieces, skips technical-only turns, and shifts style at [NORMAL AUDIO]', () => {
  const section = readerSection(SAMPLE_PASSAGE);
  const aiPieces = sectionPiecesForVoice(section, 'ai', 'Kore');

  assert.ok(aiPieces.length >= 3, 'groups turns into multi-speaker pieces');
  for (const piece of aiPieces) {
    assert.ok(piece.directed, 'every annotated piece carries directed Gemini metadata');
    assert.ok(piece.directed!.speakers.length >= 1 && piece.directed!.speakers.length <= 2, 'at most 2 speakers per multiSpeakerVoiceConfig piece');
    for (const turn of piece.directed!.turns) {
      assert.doesNotMatch(turn.text, /\[|\]|INDISTINCTLY|MUFFLED|NORMAL AUDIO|VICTOR:|TECH:|TROY:/);
    }
    assert.doesNotMatch(piece.directed!.fallbackText, /\[|\]|<laugh>|<gasp>|<breath>|INDISTINCTLY|MUFFLED|NORMAL AUDIO/);
  }

  const allTurns = aiPieces.flatMap(p => p.directed!.turns);
  assert.equal(allTurns[0].speakerKey, 'NARRATOR');
  assert.equal(allTurns[0].voice, 'Kore');
  assert.match(allTurns[0].text, /^The process is violently painful/);

  // [ DANIEL / TROY]: [BREATHING HEAVILY] is performed as vocal burst, whereas [VICTOR]: [SPEAKING INDISTINCTLY] is omitted.
  assert.equal(allTurns[1].speakerKey, 'DANIEL / TROY');
  assert.equal(allTurns[1].text, '<breath> <breath>');
  assert.equal(allTurns[2].speakerKey, 'TECH');
  assert.equal(allTurns[2].text, 'Where are you?');

  // Find VICTOR's muffled -> normal audio transition inside the emergency exchange.
  const muffledIdx = allTurns.findIndex(
    t => t.speakerKey === 'VICTOR' && /Keep breathing, buddy/.test(t.text),
  );
  assert.ok(muffledIdx >= 0, 'found VICTOR muffled dialogue turn');
  assert.match(allTurns[muffledIdx].style || '', /Muffled/i);
  assert.equal(allTurns[muffledIdx + 1].speakerKey, 'VICTOR');
  assert.match(allTurns[muffledIdx + 1].text, /^Try to breathe\./);
  assert.match(allTurns[muffledIdx + 1].style || '', /Clear, natural voice/i);

  // Device voice mode strips all brackets, speaker tags, and vocal XML tags.
  const devicePieces = sectionPiecesForVoice(section, 'device', 'Kore');
  assert.ok(devicePieces.length >= 6);
  for (const dp of devicePieces) {
    assert.doesNotMatch(dp.text, /\[|\]|<laugh>|<gasp>|<breath>|INDISTINCTLY|MUFFLED|NORMAL AUDIO|PANTING|CHOKES/);
  }
  assert.ok(devicePieces.some(dp => dp.text === 'Where are you?'));
  assert.ok(devicePieces.some(dp => dp.text === 'Sir.'));
});

test('plain prose and editorial lowercase brackets stay untouched with no directed metadata', () => {
  const prose = 'He whispered that [they] had already left NASA (USA) before dawn.';
  const section = readerSection(prose);
  assert.equal(section.scriptSpans, undefined);
  const pieces = sectionPiecesForVoice(section, 'ai', 'Kore');
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].directed, undefined);
  assert.equal(pieces[0].text, prose);
});

test('readerSection splits inline speaker tags cleanly and suppresses mastery underlines on stage cues', () => {
  const section = readerSection(SAMPLE_PASSAGE);
  const stabilizeIdx = section.words.findIndex(w => w.text === 'stabilize');
  const whereIdx = section.words.findIndex(w => w.text === 'Where');
  const muffledIdx = section.words.findIndex(w => w.text === 'MUFFLED');

  assert.ok(stabilizeIdx >= 0 && whereIdx >= 0 && muffledIdx >= 0);
  assert.equal(
    sentenceOf(section, stabilizeIdx)?.text,
    'The process is violently painful and his core body temperature is lagging; Victor and the techs administer a thermal flush to stabilize him.',
  );
  assert.equal(sentenceOf(section, whereIdx)?.text, 'Where are you?');
  assert.ok(section.nonProseWords?.has(muffledIdx), 'stage cue word marked nonProse');

  const fakeMuffledCard = {
    id: 'c-muffled',
    deckId: 'd1',
    front: 'muffled',
    back: 'خفه',
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
  } as Flashcard;
  const marks = masteryMarks(section, [fakeMuffledCard], indexCards([fakeMuffledCard]), new Set());
  assert.equal(marks[muffledIdx], undefined, 'stage cue word never gets mastery underline');
});

test('vocabulary extraction and bookmark candidates filter out speaker headers and stage cues', async () => {
  const clean = cleanProseForExtraction(SAMPLE_PASSAGE);
  assert.doesNotMatch(clean, /INDISTINCTLY|MUFFLED|NORMAL AUDIO|BREATHING HEAVILY|PANTING|CHOKES|\[|\]/);

  const cands = candidateWords(SAMPLE_PASSAGE).map(c => c.word);
  assert.ok(cands.includes('administer'));
  assert.ok(cands.includes('stabilize'));
  assert.ok(!cands.includes('indistinctly'));
  assert.ok(!cands.includes('muffled'));
  assert.ok(!cands.includes('panting'));

  let receivedAiSection = '';
  const res = await extractFromLongText({
    text: SAMPLE_PASSAGE,
    chunks: [{ index: 4, text: SAMPLE_PASSAGE }],
    level: 'B2',
    perSection: 3,
    source: 'ai',
    existingFronts: [],
    extractAi: async ({ text }) => {
      receivedAiSection = text;
      return [{ front: 'stabilize', back: 'پایدار کردن', kind: 'word' }];
    },
  });
  assert.doesNotMatch(receivedAiSection, /\[|\]|MUFFLED|INDISTINCTLY/);
  assert.equal(res.cards.length, 1);
  assert.equal(res.cards[0].chunkIndex, 4, 'preserves original library chunk index');
  assert.equal(
    res.cards[0].sourceSentence,
    'The process is violently painful and his core body temperature is lagging; Victor and the techs administer a thermal flush to stabilize him.',
  );

  const bmWords = bookmarkCandidateWords('[VICTOR]: [MUFFLED] Keep breathing, buddy.', []).map(w => w.normalized);
  assert.ok(bmWords.includes('breathing'));
  assert.ok(bmWords.includes('buddy'));
  assert.ok(!bmWords.includes('victor'));
  assert.ok(!bmWords.includes('muffled'));
});

test('server generateDirectedSpeech sends multiSpeakerVoiceConfig + speechMetadata and falls back cleanly on 400', async () => {
  const section = readerSection(SAMPLE_PASSAGE);
  const aiPieces = sectionPiecesForVoice(section, 'ai', 'Kore');
  const validated = cleanDirectedSpeech(aiPieces[2].directed, 'Kore');
  assert.ok(validated, 'cleanDirectedSpeech accepts dual-speaker payload');
  assert.equal(validated!.speakers.length, 2);

  let sentBody: any = null;
  const ok = await generateDirectedSpeech(
    'key',
    validated!,
    'gemini-3.8-flash-tts',
    'Kore',
    async (url: string, init: any) => {
      assert.match(url, /models\/gemini-3\.8-flash-tts:generateContent$/);
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: 'QUJD' } }] } }],
        }),
        text: async () => '',
      };
    },
  );
  assert.equal(ok.data, 'QUJD');
  assert.equal(
    sentBody.generationConfig.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.length,
    2,
  );
  assert.ok(
    sentBody.contents[0].parts.some((p: any) => /Muffled/i.test(p.speechMetadata?.style || '')),
    'includes Muffled speechMetadata.style on Victor turn',
  );

  // Legacy model rejects speechMetadata AND multiSpeakerVoiceConfig with 400 -> falls back to plain fallbackText without tags.
  const fallbackCalls: any[] = [];
  const fb = await generateDirectedSpeech(
    'key',
    validated!,
    'gemini-1.5-flash-tts',
    'Kore',
    async (_url: string, init: any) => {
      const body = JSON.parse(init.body);
      fallbackCalls.push(body);
      if (fallbackCalls.length <= 2) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ error: { message: 'unsupported field' } }),
          text: async () => JSON.stringify({ error: { message: 'unsupported field' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: 'RkFMTA==' } }] } }],
        }),
        text: async () => '',
      };
    },
  );
  assert.equal(fb.data, 'RkFMTA==');
  const plainSentText = fallbackCalls[2].contents[0].parts[0].text;
  assert.doesNotMatch(plainSentText, /\[|\]|<laugh>|<gasp>|<breath>|MUFFLED|NORMAL AUDIO/);
});
