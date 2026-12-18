import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api';

export interface User { id: number; name: string; email: string; role: string; roleLabel: string; permissions: string[] }
interface AuthCtx { user: User | null; loading: boolean; login(email: string, password: string): Promise<void>; logout(): void; can(p: string): boolean }
const Ctx = createContext<AuthCtx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => { try { return JSON.parse(localStorage.getItem('cmms_user') || 'null'); } catch { return null; } });
  const [loading, setLoading] = useState(!!getToken());
  const logout = useCallback(() => { setToken(null); localStorage.removeItem('cmms_user'); setUser(null); }, []);
  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) { setLoading(false); return; }
    api.get<User>('/auth/me').then((u) => { setUser(u); localStorage.setItem('cmms_user', JSON.stringify(u)); })
      .catch((e) => { if (e.status === 401) logout(); /* offline: mantém usuário em cache */ })
      .finally(() => setLoading(false));
  }, [logout]);
  const login = async (email: string, password: string) => {
    const r = await api.post<{ token: string; user: User }>('/auth/login', { email, password });
    setToken(r.token); localStorage.setItem('cmms_user', JSON.stringify(r.user)); setUser(r.user);
  };
  const can = (p: string) => !!user?.permissions.includes(p);
  return <Ctx.Provider value={{ user, loading, login, logout, can }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
