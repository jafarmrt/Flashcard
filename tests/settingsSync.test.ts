import { geminiAudioOptions, usableModel } from '../services/aiSettings';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyIncomingSettings, newerSettings, stampChanges, toSyncedSettings } from '../services/settingsSync';

test('the AI key never leaves the device', () => {
  const synced = toSyncedSettings({ bulkAddConcurrency: 40, customApiKey: 'secret' });
  assert.deepEqual(synced, { bulkAddConcurrency: 40 });
});

test('the most recently changed settings win on the server', () => {
  const phone = { bulkAddConcurrency: 30, updatedAt: '2026-10-08T10:00:00Z' };
  const laptop = { bulkAddConcurrency: 50, updatedAt: '2026-10-08T12:00:00Z', customApiKey: 'k' };
  assert.deepEqual(newerSettings(phone, laptop), { bulkAddConcurrency: 50, updatedAt: '2026-10-08T12:00:00Z' });
  assert.deepEqual(newerSettings(laptop, phone), { bulkAddConcurrency: 50, updatedAt: '2026-10-08T12:00:00Z' });
  assert.deepEqual(newerSettings(undefined, phone), phone);
  assert.equal(newerSettings(undefined, undefined), undefined);
});

test('newer settings from the cloud are adopted but keep the local AI key', () => {
  const local = { bulkAddConcurrency: 20, customApiKey: 'mine', updatedAt: '2026-10-08T09:00:00Z' };
  const cloud = { bulkAddConcurrency: 60, theme: 'dark' as const, updatedAt: '2026-10-08T11:00:00Z' };
  assert.deepEqual(applyIncomingSettings(local, cloud), {
    bulkAddConcurrency: 60, theme: 'dark', customApiKey: 'mine', updatedAt: '2026-10-08T11:00:00Z',
  });
});

test('older or unstamped cloud settings leave the device alone', () => {
  const local = { bulkAddConcurrency: 20, updatedAt: '2026-10-08T11:00:00Z' };
  assert.equal(applyIncomingSettings(local, { bulkAddConcurrency: 60, updatedAt: '2026-10-08T09:00:00Z' }), null);
  assert.equal(applyIncomingSettings(local, { bulkAddConcurrency: 60 }), null);
  assert.equal(applyIncomingSettings(local, undefined), null);
});

test('a device that never saved settings takes the cloud ones', () => {
  assert.deepEqual(applyIncomingSettings({}, { bulkAddConcurrency: 60, updatedAt: '2026-10-08T09:00:00Z' }),
    { bulkAddConcurrency: 60, updatedAt: '2026-10-08T09:00:00Z' });
});

test('two devices that changed different settings both keep their change', () => {
  const start = { theme: 'light' as const, driveFlaggedCardIds: [] as string[], updatedAt: '2026-11-01T00:00:00Z' };
  // The phone marks a word while driving; the laptop, not yet synced, changes the theme later.
  const phone = { ...start, ...stampChanges(start, { driveFlaggedCardIds: ['c1'] }, '2026-11-29T08:00:00Z') };
  const laptop = { ...start, ...stampChanges(start, { theme: 'dark' }, '2026-11-29T09:00:00Z') };
  const server = newerSettings(phone, undefined);
  const merged = newerSettings(laptop, server)!;
  assert.equal(merged.theme, 'dark');
  assert.deepEqual(merged.driveFlaggedCardIds, ['c1'], 'the marked word is not lost to the theme');
  assert.equal(merged.updatedAt, '2026-11-29T09:00:00.000Z');
  assert.deepEqual(newerSettings(server, laptop), merged, 'the same either way round');

  // The phone takes the merged settings; the laptop's own record is already them.
  const onPhone = applyIncomingSettings(phone, merged)!;
  assert.equal(onPhone.theme, 'dark');
  assert.deepEqual(onPhone.driveFlaggedCardIds, ['c1']);
  assert.equal(applyIncomingSettings(merged, merged), null);
});

test('a removed setting stays removed, and the type size stays on each device', () => {
  const start = { podcastPersian: true, readerFontSize: 3, updatedAt: '2026-11-01T00:00:00Z' };
  const off = { ...start, ...stampChanges(start, { podcastPersian: undefined }, '2026-11-29T08:00:00Z') };
  const merged = newerSettings(JSON.parse(JSON.stringify(off)), start)!;
  assert.equal(merged.podcastPersian, undefined);
  assert.equal(merged.readerFontSize, undefined, 'not sent');
  const other = applyIncomingSettings({ readerFontSize: 1, podcastPersian: true, updatedAt: '2026-11-01T00:00:00Z' }, merged)!;
  assert.equal(other.readerFontSize, 1, 'kept on the device');
  assert.equal(other.podcastPersian, undefined);
});

test('usableModel keeps a model only with the provider it belongs to', () => {
  assert.equal(usableModel({ aiProvider: 'gemini', aiModel: 'gemini-2.5-pro' }), 'gemini-2.5-pro');
  assert.equal(usableModel({ aiProvider: 'gemini', aiModel: 'llama-3.3-70b-versatile' }), 'gemini-2.5-flash');
  assert.equal(usableModel({ aiProvider: 'openai-compatible', aiModel: 'gemini-2.5-flash' }), 'llama-3.3-70b-versatile');
  assert.equal(usableModel({ aiProvider: 'openai-compatible', aiModel: 'google/gemini-2.5-flash' }), 'google/gemini-2.5-flash');
  assert.equal(usableModel({ aiProvider: 'gemini', aiModel: 'gemini-1.5-flash' }), 'gemini-2.5-flash');
  assert.equal(usableModel({ aiProvider: 'openai-compatible', aiModel: 'mixtral-8x7b-32768' }), 'llama-3.3-70b-versatile');
  assert.equal(usableModel({ aiProvider: 'openai-compatible' }), 'llama-3.3-70b-versatile');
});

test('geminiAudioOptions never sends another provider\'s key to Google', () => {
  const groq = geminiAudioOptions({ aiProvider: 'openai-compatible', customApiKey: 'gsk_secret', aiModel: 'llama-3.3-70b-versatile' } as any);
  assert.equal(groq.aiProvider, 'gemini');
  assert.equal(groq.customApiKey, undefined);
  assert.equal(groq.model, 'gemini-2.5-flash');
});
