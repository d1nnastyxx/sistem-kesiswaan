import * as React from 'react';
import type { AppConfig, AuthUser, UserRole } from '@shared/auth';
import { apiClient, getStoredToken, registerUnauthorizedHandler } from '@/lib/api-client';
import { hasRoleAccess, STORAGE_KEYS } from '@/lib/constants';
import { clearOfflineQueue, initOfflineListeners, syncOfflineQueue } from '@/lib/offline-queue';
import { queryClient } from '@/lib/query-client';
import type { AuthSessionResponse, LoginResponse } from '@/types/api-responses';

interface AuthContextValue {
  user: AuthUser | null;
  token: string;
  config: AppConfig | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isRoot: boolean;
  isAdmin: boolean;
  login: (identifier: string, secret: string) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  hasRole: (allowed: readonly UserRole[]) => boolean;
  refreshSession: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

function readStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'id' in parsed && 'role' in parsed) {
      return parsed as AuthUser;
    }
    return null;
  } catch {
    return null;
  }
}

function persistAuth(token: string, user: AuthUser): void {
  try {
    localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  } catch {
    // ignore storage errors
  }
}

function clearStoredAuth(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = React.useState<string>(() => getStoredToken());
  const [user, setUser] = React.useState<AuthUser | null>(() => readStoredUser());
  const [config, setConfig] = React.useState<AppConfig | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(() => Boolean(getStoredToken()));

  const clearLocalSession = React.useCallback(() => {
    clearStoredAuth();
    setToken('');
    setUser(null);
    setConfig(null);
    queryClient.clear();
  }, []);

  const refreshSession = React.useCallback(async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      setIsLoading(false);
      return;
    }
    try {
      const res = await apiClient.get<AuthSessionResponse>('/auth', {
        skipUnauthorizedRedirect: true
      });
      const authUser: AuthUser = {
        id: res.user.id,
        fullName: res.user.fullName,
        role: res.user.role,
        kelas: res.user.kelas,
        type: res.user.type
      };
      persistAuth(currentToken, authUser);
      setToken(currentToken);
      setUser(authUser);
      setConfig(res.config);
    } catch (err: unknown) {
      const status =
        err && typeof err === 'object' && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      if (status === 401) {
        clearLocalSession();
      }
      // On offline/network error, retain locally stored user so offline queue stays usable
    } finally {
      setIsLoading(false);
    }
  }, [clearLocalSession]);

  React.useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearLocalSession();
    });
    initOfflineListeners(getStoredToken);
    void refreshSession().then(() => {
      if (getStoredToken()) {
        void syncOfflineQueue(getStoredToken);
      }
    });
    return () => {
      registerUnauthorizedHandler(null);
    };
  }, [clearLocalSession, refreshSession]);

  const login = React.useCallback(async (identifier: string, secret: string): Promise<LoginResponse> => {
    const res = await apiClient.post<LoginResponse>(
      '/auth',
      { action: 'login', identifier, secret },
      { skipAuth: true, skipUnauthorizedRedirect: true, allowOfflineQueue: false }
    );
    persistAuth(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    queryClient.clear();
    void syncOfflineQueue(getStoredToken);
    return res;
  }, []);

  const logout = React.useCallback(async () => {
    try {
      if (getStoredToken()) {
        await apiClient.post(
          '/auth',
          { action: 'logout' },
          { skipUnauthorizedRedirect: true, allowOfflineQueue: false }
        );
      }
    } catch {
      // ignore network error on logout
    } finally {
      clearOfflineQueue();
      clearLocalSession();
    }
  }, [clearLocalSession]);

  const hasRole = React.useCallback(
    (allowed: readonly UserRole[]) => hasRoleAccess(user?.role, allowed),
    [user?.role]
  );

  const isRoot = user?.role === 'root_admin';
  const isAdmin = isRoot || user?.role === 'super_admin';

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        config,
        isLoading,
        isAuthenticated: Boolean(token && user),
        isRoot,
        isAdmin,
        login,
        logout,
        hasRole,
        refreshSession
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
