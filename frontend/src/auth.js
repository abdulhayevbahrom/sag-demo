import { createSlice } from '@reduxjs/toolkit';
import { useSelector } from 'react-redux';

const storageKey = 'sag-session';

function restoreSession() {
  try {
    const persisted = localStorage.getItem(storageKey);
    const saved = JSON.parse(persisted || sessionStorage.getItem(storageKey));
    if (saved?.token && saved?.user?._id) {
      const payload = JSON.parse(atob(saved.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.exp * 1000 > Date.now()) {
        if (!persisted) localStorage.setItem(storageKey, JSON.stringify(saved));
        sessionStorage.removeItem(storageKey);
        return saved;
      }
    }
    localStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey);
  } catch {
    // A blocked storage provider still allows an in-memory session.
  }
  return { user: null, token: null };
}

const auth = createSlice({
  name: 'auth',
  initialState: restoreSession(),
  reducers: {
    setSession: (_, action) => action.payload,
    clearSession: () => ({ user: null, token: null }),
  },
});

export const { setSession, clearSession } = auth.actions;
export default auth.reducer;

export function storeSession({ user, token }) {
  try {
    if (token) localStorage.setItem(storageKey, JSON.stringify({ user, token }));
    else localStorage.removeItem(storageKey);
    sessionStorage.removeItem(storageKey);
  } catch {
    // Authentication also works when browser storage is disabled.
  }
}

export function useAuth() {
  return useSelector(state => state.auth);
}
