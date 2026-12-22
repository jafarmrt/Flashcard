// File: /services/aiSpeech.ts
// Reading aloud with an AI voice: one piece of text becomes audio on the
// server (server/speech.ts), the browser plays it. Gemini (its key, or the
// server's) or a speech model on OpenRouter (the OpenRouter key).

import type { Settings } from '../types';
import { callProxy, ProxyError } from './apiService';
import { geminiAudioOptions, providerKey } from './aiSettings';
import { logUsage } from './usageLog';
import {
  cachedSpeech,
  countCachedSpeechPieces,
  normalizeSpeechText,
  saveSpeech,
  speechKey,
} from './speechCache';
import type { Piece } from './readAloud';
import { directedSignature, type DirectedPiecePayload } from './scriptText';

export const DEFAULT_SPEECH_MODEL = 'gemini-3.8-flash-tts';
export const DEFAULT_SPEECH_VOICE = 'Kore';
// Gemini's prebuilt voices, with how Google describes them.
export const AI_VOICES: { id: string; label: string }[] = [
  { id: 'Kore', label: 'محکم' },
  { id: 'Charon', label: 'آموزشی' },
  { id: 'Iapetus', label: 'شفاف' },
  { id: 'Erinome', label: 'شفاف، آرام' },
  { id: 'Achernar', label: 'نرم' },
  { id: 'Sulafat', label: 'گرم' },
  { id: 'Puck', label: 'سرزنده' },
  { id: 'Zephyr', label: 'روشن' },
  { id: 'Aoede', label: 'سبک' },
  { id: 'Orus', label: 'محکم، بم' },
];

export const DEFAULT_OPENROUTER_SPEECH_MODEL = 'hexgrad/kokoro-82m';

export type SpeechProvider = 'gemini' | 'openrouter';
export const speechProvider = (settings: Partial<Settings>): SpeechProvider =>
  settings.aiSpeechProvider === 'openrouter' ? 'openrouter' : 'gemini';
export const speechModel = (settings: Partial<Settings>) =>
  speechProvider(settings) === 'openrouter'
    ? settings.orSpeechModel?.trim() || DEFAULT_OPENROUTER_SPEECH_MODEL
    : settings.aiSpeechModel?.trim() || DEFAULT_SPEECH_MODEL;
// OpenRouter: '' is the model's own default voice.
export const speechVoice = (settings: Partial<Settings>) =>
  speechProvider(settings) === 'openrouter'
    ? settings.orSpeechVoice?.trim() || ''
    : settings.aiSpeechVoice?.trim() || DEFAULT_SPEECH_VOICE;
export const speechServiceName = (settings: Partial<Settings>) =>
  speechProvider(settings) === 'openrouter' ? 'OpenRouter' : 'Gemini';

export interface SpeechModel {
  id: string;
  name?: string;
  price?: number; // dollars per million, as OpenRouter lists it
  free?: boolean;
  voices?: string[];
}

export const listSpeechModels = async (settings: Partial<Settings>): Promise<SpeechModel[]> =>
  (await callProxy('list-speech-models', { customApiKey: providerKey(settings, 'openrouter') }))?.models || [];

export const base64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const isWav = (b: Uint8Array) =>
  b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46; // "RIFF"

// Raw 16-bit mono PCM with a WAV header in front, so an <audio> can play it.
export const wavFromPcm = (pcm: Uint8Array, sampleRate = 24000): Uint8Array => {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
};

// The audio the server sent, ready to play.
export const audioBytes = (
  data: string,
  mimeType = '',
  sampleRate?: number,
): { bytes: Uint8Array; type: string } => {
  const raw = base64ToBytes(data);
  if (isWav(raw)) return { bytes: raw, type: 'audio/wav' };
  // Raw PCM, or "WAV" without its header: given one.
  if (/^audio\/(l16|pcm|x-pcm|raw|wav|x-wav|wave)/i.test(mimeType) || !mimeType) {
    return { bytes: wavFromPcm(raw, sampleRate || 24000), type: 'audio/wav' };
  }
  return { bytes: raw, type: mimeType };
};

// Deduplicates concurrent synthesis calls for the exact same piece (e.g. when
// prefetching piece N+1 overlaps with advancing to piece N+1) so the user is
// never billed twice for the same sentence.
const inFlight = new Map<string, Promise<Blob>>();

export interface AiSpeechResult {
  blob: Blob;
  fromCache: boolean;
}

const SILENT_WAV_BYTES = wavFromPcm(new Uint8Array(480), 24000);

const cachePayloadFor = (
  cleanText: string,
  provider: SpeechProvider,
  directed?: DirectedPiecePayload,
): string => {
  if (provider === 'gemini' && directed && directed.turns.length > 0) {
    return directedSignature(directed);
  }
  return cleanText;
};

// --- Pacing ---
//
// Requests to a voice service go out spaced, not as fast as the last one
// came back: OpenRouter and Gemini limit requests per minute, and saving a
// chapter sent dozens in a row until one was refused (2026-12-01). Each
// service starts at SPEECH_MIN_GAP_MS between requests; a refusal (429)
// doubles the gap, and each answer brings it down a little again, so the
// pace settles just under what the service allows. Played-from-cache
// pieces are not requests and do not wait.
export const SPEECH_MIN_GAP_MS = 1_500;
export const SPEECH_MAX_GAP_MS = 20_000;

export class SpeechPacer {
  gapMs = SPEECH_MIN_GAP_MS;
  private nextAt = 0;
  constructor(
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
  ) {}

  // Waits for this request's turn; requests made together go one gap apart.
  async turn(): Promise<void> {
    const now = this.now();
    const at = Math.max(now, this.nextAt);
    this.nextAt = at + this.gapMs;
    if (at > now) await this.sleep(at - now);
  }

  refused(): void {
    this.gapMs = Math.min(SPEECH_MAX_GAP_MS, this.gapMs * 2);
    this.nextAt = Math.max(this.nextAt, this.now() + this.gapMs);
  }

  answered(): void {
    this.gapMs = Math.max(SPEECH_MIN_GAP_MS, Math.round(this.gapMs * 0.85));
  }
}

const pacers = new Map<string, SpeechPacer>();
const pacerFor = (provider: string): SpeechPacer => {
  let pacer = pacers.get(provider);
  if (!pacer) pacers.set(provider, (pacer = new SpeechPacer()));
  return pacer;
};

// What `aiSpeechWithMeta` would play from this device, without asking the
// service; null when it is not kept here.
export async function keptAiSpeech(text: string, settings: Partial<Settings>, directed?: DirectedPiecePayload): Promise<Blob | null> {
  const { silent, cacheInput, provider } = pieceOf(text, settings, directed);
  if (silent) return new Blob([SILENT_WAV_BYTES as BlobPart], { type: 'audio/wav' });
  const key = await speechKey(provider, speechModel(settings), speechVoice(settings), cacheInput).catch(() => null);
  return (key && (await cachedSpeech(key))) || null;
}

// A piece as it is sent and kept.
const pieceOf = (text: string, settings: Partial<Settings>, directed?: DirectedPiecePayload) => {
  const provider = speechProvider(settings);
  const useDirected = provider === 'gemini' && directed && directed.turns.length > 0 ? directed : undefined;
  const rawText = useDirected ? (useDirected.fallbackText || text) : (directed ? directed.fallbackText : text);
  const cleanText = normalizeSpeechText(rawText);
  return { provider, useDirected, cleanText, silent: !useDirected && (!cleanText || cleanText === '…'), cacheInput: cachePayloadFor(cleanText, provider, useDirected) };
};

export async function aiSpeechWithMeta(
  text: string,
  settings: Partial<Settings>,
  fresh = false,
  directed?: DirectedPiecePayload,
): Promise<AiSpeechResult> {
  const { provider, useDirected, cleanText, silent, cacheInput } = pieceOf(text, settings, directed);
  if (silent) {
    return {
      blob: new Blob([SILENT_WAV_BYTES as BlobPart], { type: 'audio/wav' }),
      fromCache: true,
    };
  }
  const service = speechServiceName(settings);
  const model = speechModel(settings);
  const voice = speechVoice(settings);
  const key = fresh ? null : await speechKey(provider, model, voice, cacheInput).catch(() => null);

  if (key) {
    const kept = await cachedSpeech(key);
    if (kept) return { blob: kept, fromCache: true };
    const running = inFlight.get(key);
    if (running) {
      const blob = await running;
      return { blob, fromCache: true };
    }
  }

  const task = (async (): Promise<Blob> => {
    const pacer = pacerFor(provider);
    try {
      await pacer.turn();
      const res = await callProxy('ai-speech', {
        text: cleanText || '…',
        provider,
        model,
        voice,
        ...(useDirected ? { directed: useDirected } : {}),
        customApiKey:
          provider === 'openrouter'
            ? providerKey(settings, 'openrouter')
            : geminiAudioOptions(settings as Settings).customApiKey,
      });
      if (!res?.data) throw new ProxyError(`${service} voice: no audio came back`, 502);
      pacer.answered();
      const { bytes, type } = audioBytes(res.data, res.mimeType, res.sampleRate);
      logUsage({ service, task: 'speech', ok: true, model });
      if (key) await saveSpeech(key, bytes, type);
      return new Blob([bytes as BlobPart], { type });
    } catch (error) {
      if (error instanceof ProxyError && error.status === 429) pacer.refused();
      logUsage({
        service,
        task: 'speech',
        ok: false,
        model,
        status: error instanceof ProxyError ? error.status : undefined,
        error: (error as Error)?.message,
      });
      throw error;
    } finally {
      if (key) inFlight.delete(key);
    }
  })();

  if (key) inFlight.set(key, task);
  const blob = await task;
  return { blob, fromCache: false };
}

// Audio made before for the same text, service, model and voice is played
// from this device (services/speechCache); `fresh` always asks the service
// (the sample in Settings, which checks the key).
export async function aiSpeech(
  text: string,
  settings: Partial<Settings>,
  fresh = false,
  directed?: DirectedPiecePayload,
): Promise<Blob> {
  const { blob } = await aiSpeechWithMeta(text, settings, fresh, directed);
  return blob;
}

const pieceCacheInputs = (
  items: readonly (string | Piece)[],
  provider: SpeechProvider,
): { text: string; directed?: DirectedPiecePayload; cacheInput: string }[] => {
  const out: { text: string; directed?: DirectedPiecePayload; cacheInput: string }[] = [];
  for (const item of items) {
    if (typeof item === 'string') {
      const clean = normalizeSpeechText(item);
      if (clean) out.push({ text: clean, cacheInput: clean });
      continue;
    }
    const useDirected = provider === 'gemini' && item.directed && item.directed.turns.length > 0
      ? item.directed
      : undefined;
    const raw = useDirected ? (useDirected.fallbackText || item.text) : (item.directed ? item.directed.fallbackText : item.text);
    const clean = normalizeSpeechText(raw);
    if (!useDirected && (!clean || clean === '…')) continue;
    out.push({
      text: clean || '…',
      directed: useDirected,
      cacheInput: cachePayloadFor(clean, provider, useDirected),
    });
  }
  return out;
};

export async function countCachedSpeechForSettings(
  items: readonly (string | Piece)[],
  settings: Partial<Settings>,
): Promise<number> {
  const provider = speechProvider(settings);
  const prepared = pieceCacheInputs(items, provider);
  return countCachedSpeechPieces(
    provider,
    speechModel(settings),
    speechVoice(settings),
    prepared.map(p => p.cacheInput),
  );
}

// Pre-generates and saves AI audio for a list of pieces or texts (one section or an
// entire chapter) sequentially, skipping pieces already stored in speechCache.
// A failure that passes by itself: a rate limit, a busy or slow service, a
// dropped connection. A wrong key or a refused request does not.
export const isPassingSpeechError = (error: unknown): boolean =>
  error instanceof TypeError
  || (error instanceof ProxyError && (error.status === 429 || error.status === 408 || error.status >= 500));

// Waits before trying a piece again: a whole chapter is many requests in a
// row, and a voice service that limits requests per minute refused one
// after some pieces; the save stopped there.
export const SPEECH_RETRY_WAITS_MS = [5_000, 15_000, 30_000];

export async function prefetchSpeechTexts(
  items: readonly (string | Piece)[],
  settings: Partial<Settings>,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<{ saved: number; total: number }> {
  const provider = speechProvider(settings);
  const prepared = pieceCacheInputs(items, provider);
  let done = 0;
  onProgress?.(0, prepared.length);
  for (const piece of prepared) {
    if (signal?.aborted) break;
    for (let attempt = 0; ; attempt++) {
      try {
        await aiSpeechWithMeta(piece.text, settings, false, piece.directed);
        break;
      } catch (error) {
        if (signal?.aborted || attempt >= SPEECH_RETRY_WAITS_MS.length || !isPassingSpeechError(error)) throw error;
        await wait(SPEECH_RETRY_WAITS_MS[attempt]);
      }
    }
    done++;
    onProgress?.(done, prepared.length);
  }
  return { saved: done, total: prepared.length };
}
