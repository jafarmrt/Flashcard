// Plays an episode's steps one after another with the driving audio engine
// (an AI voice or the device's), for the driving player and for listening
// when the episode has no single sound file. A step starts from its
// beginning: the device's voice cannot start in the middle of a sentence.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../../types';
import type { PodcastStep } from '../../services/podcast';
import type { ReadAloudVoice } from '../../services/readAloud';
import { useDriveAudio } from '../driving/useDriveAudio';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function useStepPlayer(opts: {
  steps: PodcastStep[];
  initialIndex: number;
  rate: number;
  voice: ReadAloudVoice;
  settings: Settings;
  guestVoice?: string; // the second speaker's AI voice, when there is one
  onEnd: () => void;
}) {
  const latest = useRef(opts);
  latest.current = opts;
  const getConfig = useCallback(() => ({ rate: latest.current.rate, voice: latest.current.voice, settings: latest.current.settings }), []);
  const noCacheNote = useCallback(() => undefined, []);
  const { runIdRef, haltAudio, unlockAudio, playUtterance } = useDriveAudio(getConfig, noCacheNote);

  const [index, setIndex] = useState(opts.initialIndex);
  const [paused, setPaused] = useState(false);
  const stepStartedAt = useRef(Date.now()); // for the clock while a step plays
  const { steps } = opts;

  useEffect(() => {
    if (paused) return;
    if (index >= steps.length) {
      latest.current.onEnd();
      return;
    }
    const run = ++runIdRef.current;
    const step = steps[index];
    const next = steps[index + 1];
    stepStartedAt.current = Date.now();
    void (async () => {
      if (step.kind === 'pause') await sleep((step.ms || 0) / Math.max(0.5, latest.current.rate));
      else await playUtterance(step.text!, {
        lang: step.lang || 'en-US',
        slow: step.slow,
        aiVoice: step.speaker === 'B' ? latest.current.guestVoice : undefined,
        // Made while this piece plays, only when the next has the same voice.
        prefetchNext: next?.kind === 'speak' && next.lang === 'en-US' && next.speaker === step.speaker ? next.text : undefined,
      }, run);
      // Still this run (no pause, jump or stop meanwhile): on to the next.
      if (runIdRef.current === run) setIndex(i => i + 1);
    })();
  }, [paused, index, steps, playUtterance, runIdRef]);

  const pause = useCallback(() => { haltAudio(); setPaused(true); }, [haltAudio]);
  const play = useCallback(() => { unlockAudio(); setPaused(false); }, [unlockAudio]);
  const jumpTo = useCallback((step: number) => {
    haltAudio();
    setIndex(Math.max(0, Math.min(step, steps.length)));
  }, [haltAudio, steps.length]);

  return { index, paused, play, pause, jumpTo, stepStartedAt, unlockAudio, haltAudio };
}
