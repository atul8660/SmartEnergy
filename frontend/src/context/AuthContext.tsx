'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, getStoredTokens, setStoredTokens } from '@/lib/api';

export type UserRole =
  | 'SYSTEM_ADMIN'
  | 'BUILDING_ADMIN'
  | 'FACILITY_MANAGER'
  | 'ENERGY_MANAGER';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: string;
}

export interface PermittedBuilding {
  id: string;
  buildingCode: string;
  name: string;
  type: string;
  timezone: string;
  status: string;
  settings: {
    working_hours_start: string;
    working_hours_end: string;
    base_load_kw: number;
    spike_threshold_kw: number;
    comfort_temp_min_c: number;
    comfort_temp_max_c: number;
    inactivity_delay_minutes: number;
    default_dashboard_period: 'today' | '7d' | '30d';
    notifications_in_app: boolean;
  };
}

interface AuthContextValue {
  user: AuthUser | null;
  buildings: PermittedBuilding[];
  selectedBuildingCode: string;
  selectedBuilding: PermittedBuilding | null;
  loading: boolean;
  setSelectedBuildingCode: (code: string) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [buildings, setBuildings] = useState<PermittedBuilding[]>([]);
  const [selectedBuildingCode, setSelectedBuildingCodeState] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const applyProfile = useCallback(
    (u: AuthUser, bList: PermittedBuilding[]) => {
      setUser(u);
      setBuildings(bList);
      setSelectedBuildingCodeState((prev) => {
        if (prev && bList.some((b) => b.buildingCode === prev)) return prev;
        if (typeof window !== 'undefined') {
          const saved = window.localStorage.getItem('smartenergy_building');
          if (saved && bList.some((b) => b.buildingCode === saved)) return saved;
        }
        return bList[0]?.buildingCode ?? '';
      });
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    const tokens = getStoredTokens();
    if (!tokens) {
      setUser(null);
      setBuildings([]);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: AuthUser; buildings: PermittedBuilding[] }>(
        '/api/auth/profile'
      );
      applyProfile(data.user, data.buildings);
    } catch {
      setStoredTokens(null);
      setUser(null);
      setBuildings([]);
    } finally {
      setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const setSelectedBuildingCode = useCallback((code: string) => {
    setSelectedBuildingCodeState(code);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('smartenergy_building', code);
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
        buildings: PermittedBuilding[];
      }>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email, password }),
      });
      setStoredTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      applyProfile(data.user, data.buildings);
      router.push('/dashboard');
    },
    [applyProfile, router]
  );

  const logout = useCallback(async () => {
    const tokens = getStoredTokens();
    if (tokens?.refreshToken) {
      await apiFetch('/api/auth/logout', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      }).catch(() => {});
    }
    setStoredTokens(null);
    setUser(null);
    setBuildings([]);
    setSelectedBuildingCodeState('');
    router.push('/login');
  }, [router]);

  const selectedBuilding =
    buildings.find((b) => b.buildingCode === selectedBuildingCode) ?? buildings[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        buildings,
        selectedBuildingCode: selectedBuilding?.buildingCode ?? '',
        selectedBuilding,
        loading,
        setSelectedBuildingCode,
        login,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

