// File: /services/podcastAudio.ts
// An episode's sound as one file: every AI piece decoded, put end to end
// with its silences, and written as one WAV. With it the listener can go to
// any second, change the speed, and keep or share the file; without it the
// player can only start a piece from its beginning. Only an AI voice can be
// made into a file: the device's voice plays but cannot be recorded.
// Kept on this device (IndexedDB `LinguaPodcastAudio`), a few at a time.

import Dexie, { type Table } from 'dexie';
import { wavFromPcm } from './aiSpeech';
import type { PodcastStep } from './podcast';

export const FILE_SAMPLE_RATE = 24_000; // Gemini's voices; others are resampled to it
export const GAP_MS = 200; // between two pieces, as when they play one by one
export const MAX_FILES = 3; // about 55 MB each for 20 minutes

// Float samples (and silences in ms) one after another as 16-bit PCM.
export const joinPcm = (parts: (Float32Array | number)[], sampleRate = FILE_SAMPLE_RATE): Uint8Array => {
  const lengths = parts.map(p => (typeof p === 'number' ? Math.round((p / 1000) * sampleRate) : p.length));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out = new Int16Array(total);
  let at = 0;
  parts.forEach((p, i) => {
    if (typeof p !== 'number') {
      for (let j = 0; j < p.length; j++) {
        const v = Math.max(-1, Math.min(1, p[j]));
        out[at + j] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
      }
    }
    at += lengths[i];
  });
  return new Uint8Array(out.buffer);
};

export interface EpisodeAudio {
  key: string; // the episode, its Persian switch and its voices
  episodeId: string;
  bytes: ArrayBuffer; // WAV
  durations: number[]; // ms per step, for the transcript and seeking
  at: number;
}

// Makes the file. `pieceOf` gives a speak step's sound, or null when it has
// none that can be recorded (it is then left out, its time 0).
export const renderEpisodeAudio = async (
  steps: PodcastStep[],
  pieceOf: (step: PodcastStep) => Promise<Blob | null>,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ wav: Uint8Array; durations: number[] }> => {
  // decodeAudioData resamples to the context's rate, whatever the piece's.
  // Each piece becomes 16-bit at once: 20 minutes as floats were twice the
  // memory, too much for some phones.
  const context = new OfflineAudioContext(1, 1, FILE_SAMPLE_RATE);
  const parts: Uint8Array[] = [];
  const durations: number[] = [];
  for (let i = 0; i < steps.length; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const step = steps[i];
    if (step.kind === 'pause') {
      parts.push(joinPcm([step.ms || 0]));
      durations.push(step.ms || 0);
    } else {
      const blob = await pieceOf(step);
      if (!blob) {
        durations.push(0);
      } else {
        const buffer = await context.decodeAudioData(await blob.arrayBuffer());
        const samples = new Float32Array(buffer.length);
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const channel = buffer.getChannelData(c);
          for (let j = 0; j < channel.length; j++) samples[j] += channel[j] / buffer.numberOfChannels;
        }
        parts.push(joinPcm([samples, GAP_MS]));
        durations.push(Math.round((samples.length / FILE_SAMPLE_RATE) * 1000) + GAP_MS);
      }
    }
    onProgress?.(i + 1, steps.length);
  }
  const pcm = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { pcm.set(p, at); at += p.length; }
  return { wav: wavFromPcm(pcm, FILE_SAMPLE_RATE), durations };
};

class PodcastAudioDB extends Dexie {
  files!: Table<EpisodeAudio, string>;
  constructor() {
    super('LinguaPodcastAudio');
    this.version(1).stores({ files: 'key, episodeId, at' });
  }
}
let audioDb: PodcastAudioDB | null = null;
const store = () => (typeof indexedDB === 'undefined' ? null : (audioDb ||= new PodcastAudioDB()));

export const readEpisodeAudio = async (key: string): Promise<EpisodeAudio | null> => {
  try { return (await store()?.files.get(key)) || null; } catch { return null; }
};

export const saveEpisodeAudio = async (file: Omit<EpisodeAudio, 'at'>): Promise<void> => {
  const db = store();
  if (!db) return;
  await db.files.put({ ...file, at: Date.now() });
  const all = await db.files.orderBy('at').reverse().toArray();
  if (all.length > MAX_FILES) await db.files.bulkDelete(all.slice(MAX_FILES).map(f => f.key));
};

// Whether the file is kept, without reading its sound.
export const hasEpisodeAudio = async (key: string): Promise<boolean> => {
  try { return ((await store()?.files.where('key').equals(key).count()) || 0) > 0; } catch { return false; }
};

export const deleteEpisodeAudio = async (episodeId: string): Promise<void> => {
  try { await store()?.files.where('episodeId').equals(episodeId).delete(); } catch { /* nothing kept */ }
};

// Every episode's file, when another account signs in on this browser.
export const clearEpisodeAudio = async (): Promise<void> => {
  await store()?.files.clear();
};
