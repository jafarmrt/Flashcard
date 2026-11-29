// File: /services/podcastStore.ts
// The word podcast's episodes on this device (IndexedDB table
// `podcastEpisodes`), newest first. They are not synced: an episode is
// listened to where its sound was made, and a new one costs one request.

import { db } from './localDBService';
import type { PodcastEpisode } from './podcast';

export const MAX_EPISODES = 30; // older ones go, with nothing to lose but a re-make

export const listEpisodes = async (): Promise<PodcastEpisode[]> =>
  (await db.podcastEpisodes.orderBy('createdAt').reverse().toArray()) as PodcastEpisode[];

export const saveEpisode = async (episode: PodcastEpisode): Promise<void> => {
  await db.podcastEpisodes.put(episode);
  const all = await listEpisodes();
  if (all.length > MAX_EPISODES) await db.podcastEpisodes.bulkDelete(all.slice(MAX_EPISODES).map(e => e.id));
};

export const deleteEpisode = (id: string): Promise<void> => db.podcastEpisodes.delete(id);

// Where listening stopped (local only, so saved as often as it moves on).
export const savePosition = (id: string, position: number): Promise<number> =>
  db.podcastEpisodes.update(id, { position, playedAt: new Date().toISOString() });
