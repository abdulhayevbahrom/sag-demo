import { useEffect, useState } from 'react';

export function useSessionDraft(name, userId, initial) {
  const key = `sag-draft:${userId}:${name}`;
  const [draft, setDraft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key)) ?? initial; }
    catch { return initial; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(draft)); }
    catch { /* Continue with the in-memory draft when storage is unavailable. */ }
  }, [key, draft]);
  return [draft, setDraft];
}

export function readSessionDraft(name, userId) {
  try { return JSON.parse(sessionStorage.getItem(`sag-draft:${userId}:${name}`)) ?? {}; }
  catch { return {}; }
}

export function writeSessionDraft(name, userId, draft) {
  try { sessionStorage.setItem(`sag-draft:${userId}:${name}`, JSON.stringify(draft)); }
  catch { /* Continue with the in-memory draft when storage is unavailable. */ }
}
