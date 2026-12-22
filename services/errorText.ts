// File: /services/errorText.ts
// A short, readable reason for an error, e.g. "VersionError: ..." from the
// browser database or the server's own message.
export const describeError = (e: unknown): string => {
  const err = e as { name?: string; message?: string; inner?: { name?: string; message?: string } };
  const inner = err?.inner?.message ? ` (${err.inner.name || 'Error'}: ${err.inner.message})` : '';
  const text = `${err?.name && err.name !== 'Error' ? `${err.name}: ` : ''}${err?.message || String(e)}${inner}`;
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
};
