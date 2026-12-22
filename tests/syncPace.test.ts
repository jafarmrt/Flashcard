import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_SYNC_GAP_MS, SITTING_SYNC_GAP_MS, autoSyncWait, isSitting } from '../services/syncPace';

const NOW = 1_800_000_000_000;

test('an hour of driving with a change every 30 seconds syncs about every five minutes', () => {
  let last = 0, syncs = 0;
  for (let t = NOW; t < NOW + 3_600_000; t += 30_000) {
    if (autoSyncWait(t, last, true) < 30_000) { last = t + autoSyncWait(t, last, true); syncs++; }
  }
  assert.ok(syncs >= 10 && syncs <= 13, `${syncs} syncs`);
});

test('a sitting starts with a sync, and leaving it sends what waited', () => {
  assert.equal(autoSyncWait(NOW, 0, true), 2_000);
  assert.equal(autoSyncWait(NOW, NOW - 60_000, true), SITTING_SYNC_GAP_MS - 60_000);
  assert.equal(autoSyncWait(NOW, NOW - 60_000, false), 2_000);
  assert.equal(autoSyncWait(NOW, NOW - 5_000, false), AUTO_SYNC_GAP_MS - 5_000);
});

test('the screens where one sits for a while are told from the others', () => {
  assert.ok(['READER', 'STUDY', 'LESSON', 'DRIVING'].every(isSitting));
  assert.ok(!['TODAY', 'LIST', 'SETTINGS', 'PODCAST'].some(isSitting));
});
