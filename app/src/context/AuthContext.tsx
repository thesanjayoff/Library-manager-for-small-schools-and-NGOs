import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useDb } from './DbContext';
import { canPerform, verifyPin } from '../domain/auth';
import type { StaffRole, StaffUser } from '../db/types';

interface AuthState {
  currentStaff: StaffUser | null;
  login: (staffId: string, pin: string) => Promise<boolean>;
  logout: () => void;
  can: (action: Parameters<typeof canPerform>[1]) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

const SESSION_KEY = 'noolagam.currentStaffId';

export function AuthProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(null);

  useEffect(() => {
    const savedId = sessionStorage.getItem(SESSION_KEY);
    if (savedId) {
      db.staff.get(savedId).then((u) => setCurrentStaff(u ?? null));
    }
  }, [db]);

  const login = useCallback(
    async (staffId: string, pin: string) => {
      const ok = await verifyPin(db, staffId, pin);
      if (ok) {
        const user = await db.staff.get(staffId);
        setCurrentStaff(user ?? null);
        sessionStorage.setItem(SESSION_KEY, staffId);
      }
      return ok;
    },
    [db],
  );

  const logout = useCallback(() => {
    setCurrentStaff(null);
    sessionStorage.removeItem(SESSION_KEY);
  }, []);

  const can = useCallback(
    (action: Parameters<typeof canPerform>[1]) => (currentStaff ? canPerform(currentStaff.role, action) : false),
    [currentStaff],
  );

  return <AuthContext.Provider value={{ currentStaff, login, logout, can }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth() called outside <AuthProvider>');
  return ctx;
}

export function roleLabel(role: StaffRole): string {
  return role;
}
