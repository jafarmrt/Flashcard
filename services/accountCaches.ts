// What this browser keeps of an account outside its database: the AI voice
// made for its books, its podcast files, "what happened so far", book word
// profiles, the error log and a few reminders. The database is cleared when
// another account signs in here (localDBService clearAccountData); these go
// with it, or the next account would hear the last one's books and see its
// errors.

const KEYS = ['lc_error_log', 'lc_last_backup', 'lc_autofix_tried', 'lc_heard'];
const PREFIXES = ['lc_recap:', 'bookProfile:v1:'];

export const accountStorageKeys = (keys: (string | null)[]): string[] =>
  keys.filter((k): k is string => !!k && (KEYS.includes(k) || PREFIXES.some(p => k.startsWith(p))));

export async function clearAccountCaches(storage: Storage = localStorage): Promise<void> {
  const all = Array.from({ length: storage.length }, (_, i) => storage.key(i));
  for (const key of accountStorageKeys(all)) storage.removeItem(key);
  // Loaded only now: neither cache is needed to start the app.
  const jobs = [
    import('./speechCache').then(m => m.clearSpeechCache()),
    import('./podcastAudio').then(m => m.clearEpisodeAudio()),
  ];
  for (const result of await Promise.allSettled(jobs)) {
    if (result.status === 'rejected') console.warn('Clearing a cache of the previous account failed:', result.reason);
  }
}
