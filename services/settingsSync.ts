import type { Settings } from '../types';

// Settings travel with the account so every device shows the same daily goal,
// theme and AI choices. The keys go apart from them, encrypted on the server
// (services/keySync), never in the settings record. The reader's type size
// stays with each device: a phone and a laptop want different sizes.
const DEVICE_ONLY: (keyof Settings)[] = ['customApiKey', 'aiKeys', 'dictKeys', 'keysChanged', 'readerFontSize'];
const META = new Set(['updatedAt', 'fieldsAt', '_rev']);
const EPOCH = new Date(0).toISOString();

export function toSyncedSettings(settings: Partial<Settings> | null | undefined): Partial<Settings> | undefined {
  if (!settings || typeof settings !== 'object') return undefined;
  const copy: Record<string, unknown> = { ...settings };
  for (const key of DEVICE_ONLY) delete copy[key];
  if (settings.fieldsAt) {
    const fieldsAt = { ...settings.fieldsAt };
    for (const key of DEVICE_ONLY) delete fieldsAt[key];
    copy.fieldsAt = fieldsAt;
  }
  return copy as Partial<Settings>;
}

const changedAt = (s?: Partial<Settings>) => new Date(s?.updatedAt || 0).getTime() || 0;

// A change to the settings, with the time of each field it changes
// (`fieldsAt`). The fields already there count from when the settings last
// changed, the first time. Two devices that changed different settings then
// both keep their change: a word marked while driving on the phone is not
// lost to a theme changed on the laptop meanwhile.
export function stampChanges(prev: Partial<Settings>, changes: Partial<Settings>, nowIso: string): Partial<Settings> {
  const fieldsAt: Record<string, string> = { ...(prev.fieldsAt || Object.fromEntries(
    Object.keys(prev).filter(k => !META.has(k) && !DEVICE_ONLY.includes(k as keyof Settings)).map(k => [k, prev.updatedAt || EPOCH]),
  )) };
  for (const key of Object.keys(changes)) if (!META.has(key) && !DEVICE_ONLY.includes(key as keyof Settings)) fieldsAt[key] = nowIso;
  return { ...changes, fieldsAt, updatedAt: nowIso };
}

// When a field last changed: its own time, or the settings' time for
// settings written before fields had one.
const stampOf = (s: Partial<Settings>, key: string): number => {
  const at = s.fieldsAt ? s.fieldsAt[key] : s.updatedAt;
  return (at && Date.parse(at)) || 0;
};

// Two devices' settings: each field from the one that changed it last
// (`a` wins a tie). Without field times on either side, the settings
// changed most recently win as a whole, as before.
export function newerSettings(a?: Partial<Settings> | null, b?: Partial<Settings> | null): Partial<Settings> | undefined {
  const sa = toSyncedSettings(a);
  const sb = toSyncedSettings(b);
  if (!sa || !sb) return sa || sb;
  if (!sa.fieldsAt && !sb.fieldsAt) return changedAt(sa) >= changedAt(sb) ? sa : sb;
  const out: Record<string, unknown> = {};
  const fieldsAt: Record<string, string> = {};
  const keys = new Set([...Object.keys(sa), ...Object.keys(sb), ...Object.keys(sa.fieldsAt || {}), ...Object.keys(sb.fieldsAt || {})]);
  for (const key of keys) {
    if (META.has(key)) continue;
    const ta = stampOf(sa, key);
    const tb = stampOf(sb, key);
    const value = (ta >= tb ? sa : sb)[key as keyof Settings];
    if (value !== undefined) out[key] = value;
    const t = Math.max(ta, tb);
    if (t) fieldsAt[key] = new Date(t).toISOString();
  }
  out.fieldsAt = fieldsAt;
  const updatedAt = Math.max(changedAt(sa), changedAt(sb));
  if (updatedAt) out.updatedAt = new Date(updatedAt).toISOString();
  return out as Partial<Settings>;
}

const canonical = (s?: Partial<Settings>) => JSON.stringify(s ? Object.keys(s).sort().map(k => [k, (s as Record<string, unknown>)[k]]) : null);

// Settings from the server, merged field by field into this device's; null
// when nothing changes. The device keeps its own secrets and type size.
export function applyIncomingSettings(local: Partial<Settings>, incoming?: Partial<Settings> | null): Partial<Settings> | null {
  if (!incoming || !incoming.updatedAt) return null;
  const merged = newerSettings(local, incoming);
  if (!merged || canonical(merged) === canonical(toSyncedSettings(local))) return null;
  const out: Partial<Settings> = { ...merged };
  for (const key of DEVICE_ONLY) {
    if (local[key] !== undefined) (out as Record<string, unknown>)[key] = local[key];
  }
  return out;
}
