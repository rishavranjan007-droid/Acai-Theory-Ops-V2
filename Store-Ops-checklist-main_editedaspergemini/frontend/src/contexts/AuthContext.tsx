import React, { createContext, useContext, useEffect, useState, ReactNode } from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const TOKEN_KEY = "qsr_auth_token";
const USER_KEY = "qsr_auth_user";
const SHIFT_KEY = "qsr_active_shift";
const TESTMODE_KEY = "qsr_test_mode";

const API_BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export type Role = "owner" | "manager" | "staff";

export interface AuthUser {
  user_id: string;
  name: string;
  phone: string;
  role: Role;
  store_ids: string[];
  designation?: string | null;
}

export interface ActiveShift {
  id: string;
  user_id: string;
  store_id: string;
  store_name?: string;
  started_at: string;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  shift: ActiveShift | null;
  testMode: boolean;
  isLoading: boolean;
  login: (phone: string, pin: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  setShift: (s: ActiveShift | null) => Promise<void>;
  refreshShift: () => Promise<void>;
  setTestMode: (v: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function sGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return typeof window !== "undefined" ? window.localStorage.getItem(key) : null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}
async function sSet(key: string, v: string) {
  if (Platform.OS === "web") { try { window.localStorage.setItem(key, v); } catch {} return; }
  return SecureStore.setItemAsync(key, v);
}
async function sDel(key: string) {
  if (Platform.OS === "web") { try { window.localStorage.removeItem(key); } catch {} return; }
  return SecureStore.deleteItemAsync(key);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [shift, setShiftState] = useState<ActiveShift | null>(null);
  const [testMode, setTestModeState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const t = await sGet(TOKEN_KEY);
        const u = await sGet(USER_KEY);
        const sh = await sGet(SHIFT_KEY);
        const tm = await sGet(TESTMODE_KEY);
        if (t && u) { setToken(t); setUser(JSON.parse(u)); }
        if (sh) setShiftState(JSON.parse(sh));
        if (tm === "1") setTestModeState(true);
      } catch (e) { console.warn("Auth restore error", e); }
      finally { setIsLoading(false); }
    })();
  }, []);

  const login = async (phone: string, pin: string): Promise<AuthUser> => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: phone.trim(), pin: pin.trim() }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "Login failed");
    }
    const data = await res.json();
    const u: AuthUser = {
      user_id: data.user_id, name: data.name, phone: data.phone,
      role: data.role, store_ids: data.store_ids || [], designation: data.designation || null,
    };
    setToken(data.access_token); setUser(u); setShiftState(null);
    await sSet(TOKEN_KEY, data.access_token);
    await sSet(USER_KEY, JSON.stringify(u));
    await sDel(SHIFT_KEY);
    return u;
  };

  const logout = async () => {
    setToken(null); setUser(null); setShiftState(null); setTestModeState(false);
    await sDel(TOKEN_KEY); await sDel(USER_KEY); await sDel(SHIFT_KEY); await sDel(TESTMODE_KEY);
  };

  const setShift = async (s: ActiveShift | null) => {
    setShiftState(s);
    if (s) await sSet(SHIFT_KEY, JSON.stringify(s));
    else await sDel(SHIFT_KEY);
  };

  const refreshShift = async () => {
    if (!token || user?.role !== "staff") return;
    try {
      const r = await fetch(`${API_BASE}/staff/shifts/current`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const d = await r.json();
      if (d.shift) {
        await setShift({
          id: d.shift.id, user_id: d.shift.user_id, store_id: d.shift.store_id,
          store_name: d.store?.name, started_at: d.shift.started_at,
        });
      } else { await setShift(null); }
    } catch (e) { console.warn(e); }
  };

  const setTestMode = async (v: boolean) => {
    setTestModeState(v);
    if (v) await sSet(TESTMODE_KEY, "1");
    else await sDel(TESTMODE_KEY);
  };

  return (
    <AuthContext.Provider value={{ token, user, shift, testMode, isLoading, login, logout, setShift, refreshShift, setTestMode }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}

export function apiFetch(path: string, token: string | null, init: RequestInit = {}) {
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
}
