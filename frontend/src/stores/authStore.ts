import { create } from 'zustand';
import { api, getAccessToken, setTokens } from '../lib/api';
import { gateway } from '../lib/ws';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, displayName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (patch: Partial<User>) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,
  error: null,

  bootstrap: async () => {
    if (!getAccessToken()) {
      set({ user: null, loading: false });
      return;
    }
    try {
      const user = await api.getMe();
      set({ user, loading: false, error: null });
      gateway.connect();
    } catch {
      setTokens(null, null);
      set({ user: null, loading: false });
    }
  },

  login: async (email, password) => {
    set({ error: null });
    try {
      const res = await api.login({ email, password });
      setTokens(res.access_token, res.refresh_token);
      set({ user: res.user, loading: false });
      gateway.connect();
    } catch (e: any) {
      set({ error: e.message || 'Login failed' });
      throw e;
    }
  },

  register: async (username, displayName, email, password) => {
    set({ error: null });
    try {
      const res = await api.register({ username, display_name: displayName, email, password });
      setTokens(res.access_token, res.refresh_token);
      set({ user: res.user, loading: false });
      gateway.connect();
    } catch (e: any) {
      set({ error: e.message || 'Registration failed' });
      throw e;
    }
  },

  logout: async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    gateway.disconnect();
    setTokens(null, null);
    set({ user: null });
  },

  updateProfile: async (patch) => {
    const updated = await api.updateMe(patch);
    set({ user: updated });
    if (patch.status || patch.custom_status !== undefined) {
      gateway.updatePresence(updated.status, updated.custom_status);
    }
  },
}));
