// File: /services/podcastStore.ts
// Keeping the word podcast's episodes (a synced table, `podcastEpisodes`):
// how many stay, and what a removed one leaves behind.

import type { PodcastEpisode } from '../types';

// The newest are kept: every episode is in the account's record on the
// server, and a script is some 15 kB.
export const MAX_EPISODES = 20;

// Live episodes beyond the newest `keep`, oldest last.
export const olderThanKept = (episodes: PodcastEpisode[], keep: number): PodcastEpisode[] =>
  episodes
    .filter(e => !e.isDeleted)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(keep);

// A removed episode: the mark that removes it on the other devices, without
// its script and words.
export const removedEpisode = (episode: PodcastEpisode, nowIso: string): PodcastEpisode => ({
  ...episode,
  words: [],
  segments: [],
  position: undefined,
  isDeleted: true,
  updatedAt: nowIso,
});

// Newest first, removed ones left out: the list the podcast screen shows.
export const liveEpisodes = (episodes: PodcastEpisode[]): PodcastEpisode[] =>
  episodes.filter(e => !e.isDeleted).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
