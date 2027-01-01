import React from 'react';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { User } from '../types';
import { setProfilePrivacy, initializePrivateMockUser, isProfilePrivate, hydratePrivacyStorage } from '../api/privacy';
import { hydrateFollowsStorage, syncFollowsFromServer, clearUserState, getState } from '../api/posts';
import { clearFollowStatusCache, setFollowStatusViewer } from '../hooks/useFollowState';
import { connectSocket, disconnectSocket } from '../services/socketio';
import { db } from '../utils/db';
import { normalizeCountryFlagInput } from '../utils/countryFlag';
import { normalizeStoredAccountType } from '../utils/verifiedBadge';
import {
    clearAuthToken,
    getAuthTokenAsync,
    hydrateAuthTokenFromStorage,
} from '../utils/authTokenBridge';
import { onUnauthorized } from '../utils/authSessionEvents';
import { bindStoryViewedUser } from '../utils/storyViewedStore';
import {
    avatarFromProfileRecord,
    readCachedUserProfile,
    userFromProfileCache,
    writeCachedUserProfile,
} from '../utils/userProfileCache';

const AVATAR_KEY = (id: string) => `clips_app_avatar_${id}`;
const USER_STORAGE_KEY = 'user';

/** Legacy auto-login guest — must never restore a session after logout. */
function isSyntheticGuestUser(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  const row = parsed as { id?: unknown; handle?: unknown; email?: unknown };
  const id = String(row.id || '');
  const handle = String(row.handle || '');
  const email = String(row.email || '');
  return id === 'test-user' || handle === 'TestUser@Dublin' || email === 'test@example.com';
}

async function hydrateUserFromNativeStorage(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(USER_STORAGE_KEY)) return;
    const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
    const raw = await AsyncStorage.getItem(USER_STORAGE_KEY);
    if (raw) localStorage.setItem(USER_STORAGE_KEY, raw);
  } catch {
    // web / unavailable
  }
}

async function persistUserToNativeStorage(userJson: string | null): Promise<void> {
  try {
    const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
    if (userJson == null) {
      await AsyncStorage.removeItem(USER_STORAGE_KEY);
      return;
    }
    await AsyncStorage.setItem(USER_STORAGE_KEY, userJson);
  } catch {
    // web / unavailable
  }
}

function withCachedAvatar(user: User, cache: Record<string, unknown> | null): User {
  if (user.avatarUrl || !cache) return user;
  if (cache.id != null && String(cache.id) !== user.id) return user;
  const avatarUrl = avatarFromProfileRecord(cache);
  return avatarUrl ? { ...user, avatarUrl } : user;
}

/**
 * Merge `/auth/me` into the signed-in user. After a DB restore the server may have
 * no avatar — do not keep a stale photo from a previous account/session.
 */
function mergeFetchedUser(base: User, fromApi: Record<string, unknown>): User {
  const updated: User = { ...base };
  const apiHasAvatarKey = Object.prototype.hasOwnProperty.call(fromApi, 'avatarUrl');
  for (const [key, val] of Object.entries(fromApi)) {
    if (val === undefined || val === null) continue;
    if (key === 'avatarUrl' && (typeof val !== 'string' || val.trim() === '')) continue;
    if (key === 'placesTraveled' && Array.isArray(val)) {
      updated.placesTraveled = val.length > 0 ? val : undefined;
      continue;
    }
    (updated as Record<string, unknown>)[key] = val;
  }
  const sameAccount =
    (fromApi.id == null || String(fromApi.id) === String(base.id)) &&
    (fromApi.handle == null || String(fromApi.handle) === String(base.handle));
  const apiAvatar = fromApi.avatarUrl;
  if (apiHasAvatarKey && sameAccount) {
    if (typeof apiAvatar === 'string' && apiAvatar.trim()) {
      updated.avatarUrl = apiAvatar.trim();
    } else {
      // Server explicitly has no photo (null/empty) — drop cached stand-in.
      updated.avatarUrl = undefined;
      void db.del(AVATAR_KEY(String(updated.id))).catch(() => {});
    }
  } else if (!updated.avatarUrl && base.avatarUrl) {
    updated.avatarUrl = base.avatarUrl;
  }
  return updated;
}

function setSentryUser(user: { id: string; username?: string } | null) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require('@sentry/react');
    if (user) Sentry.setUser(user);
    else Sentry.setUser(null);
  } catch {
    /* Sentry optional on native */
  }
}
type AuthCtx = { user: User | null; ready: boolean; login: (userData: any) => void; logout: () => void };
const Ctx = React.createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    bindStoryViewedUser(user?.id ?? null);
  }, [user?.id]);
  const authRefreshGenRef = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    const refreshGen = authRefreshGenRef.current;

    void (async () => {
      try {
      await hydrateAuthTokenFromStorage();
      const cachedProfile = await readCachedUserProfile();
      const earlyUser = userFromProfileCache(cachedProfile);
      if (!cancelled && earlyUser) {
        setUser(earlyUser);
      }
      await Promise.all([hydratePrivacyStorage(), hydrateUserFromNativeStorage()]);
      if (cancelled) return;

      // Prefetch common follow keys so getState() sees persisted follows on RN.
      await Promise.all([
        hydrateFollowsStorage('test-user'),
        hydrateFollowsStorage('anon'),
      ]);
      if (cancelled) return;

      try {
        const s = localStorage.getItem(USER_STORAGE_KEY);
        if (!s) {
          return;
        }

        const parsed = JSON.parse(s);
        if (isSyntheticGuestUser(parsed)) {
          localStorage.removeItem(USER_STORAGE_KEY);
          void persistUserToNativeStorage(null);
          return;
        }
        const previewId =
          parsed?.id != null && String(parsed.id).trim() !== ''
            ? String(parsed.id)
            : null;
        if (previewId) {
          await hydrateFollowsStorage(previewId);
          if (cancelled) return;
        }
        // Handle backward compatibility for old user format (no handle field).
        // Do NOT treat empty `local` as legacy — CA users briefly had blank place
        // fields after restore and that wrongly rewrote them to Name@Unknown.
        let userToSet: User;
        const looksLegacy = parsed && typeof parsed === 'object' && !parsed.handle && !parsed.local && !parsed.regional;
        if (looksLegacy) {
          // Old format - create new format with defaults; keep bio/socialLinks/placesTraveled if present
          const migratedHandle = `${parsed.name || 'User'}@Unknown`;
          const migratedPrivate =
            typeof parsed.is_private === 'boolean'
              ? parsed.is_private
              : isProfilePrivate(migratedHandle);
          userToSet = {
            id: parsed.id || parsed.name?.toLowerCase() || 'me',
            name: parsed.name || 'Me',
            email: parsed.email || '',
            password: '',
            age: parsed.age || 18,
            interests: parsed.interests || [],
            local: '',
            regional: '',
            national: '',
            handle: migratedHandle,
            countryFlag:
              normalizeCountryFlagInput(parsed.countryFlag || '', parsed.national || '') || undefined,
            avatarUrl: parsed.avatarUrl || undefined,
            profileBackgroundUrl: parsed.profileBackgroundUrl || undefined,
            bio: parsed.bio || undefined,
            socialLinks: parsed.socialLinks || undefined,
            placesTraveled: parsed.placesTraveled || undefined,
            accountType:
              normalizeStoredAccountType(parsed.accountType) ||
              normalizeStoredAccountType(parsed.account_type) ||
              (parsed.is_business === true ? 'business' : undefined),
            is_private: migratedPrivate,
          };
          if (cancelled) return;
          userToSet = withCachedAvatar(userToSet, cachedProfile);
          setUser(userToSet);
          if (userToSet.handle) {
            setProfilePrivacy(userToSet.handle, !!userToSet.is_private);
          }
        } else {
          const resolvedPrivate =
            typeof parsed.is_private === 'boolean'
              ? parsed.is_private
              : parsed.handle
                ? isProfilePrivate(parsed.handle)
                : false;
          const normalizedFlag = normalizeCountryFlagInput(
            parsed.countryFlag || '',
            parsed.national || '',
          );
          userToSet = {
            ...parsed,
            is_private: resolvedPrivate,
            countryFlag: normalizedFlag || undefined,
          };
          if (cancelled) return;
          userToSet = withCachedAvatar(userToSet, cachedProfile);
          setUser(userToSet);
          if (normalizedFlag && normalizedFlag !== parsed.countryFlag) {
            try {
              const stored = { ...userToSet };
              if (stored.avatarUrl && String(stored.avatarUrl).length > 2000) {
                delete (stored as { avatarUrl?: string }).avatarUrl;
              }
              const storedJson = JSON.stringify(stored);
              localStorage.setItem(USER_STORAGE_KEY, storedJson);
              persistUserToNativeStorage(storedJson);
            } catch {
              /* ignore */
            }
          }
          if (userToSet.handle) {
            setProfilePrivacy(userToSet.handle, !!userToSet.is_private);
          }
          if (parsed.handle) {
            try {
              connectSocket(parsed.handle);
            } catch (e) {
              console.warn('Socket connect skipped:', e);
            }
          }
          if (parsed.handle) {
            import('../services/notifications').then((mod) => {
              const init = mod.initializeNotifications;
              const register =
                'registerFcmTokenForCurrentUser' in mod
                  ? (mod as { registerFcmTokenForCurrentUser?: () => Promise<string | null> })
                      .registerFcmTokenForCurrentUser
                  : undefined;
              void init?.();
              void register?.();
            });
          }
          // If we have an auth token (Laravel), refresh user from API so handle and profile are correct (fixes Share/DM list after refresh)
          void getAuthTokenAsync().then((token) => {
            if (cancelled || refreshGen !== authRefreshGenRef.current || !token || !isLaravelApiEnabled())
              return;
            import('../api/client').then(({ getCurrentUser, mapLaravelUserToAppFields }) => {
              getCurrentUser()
                .then((apiUser: any) => {
                  if (cancelled || refreshGen !== authRefreshGenRef.current) return;
                  void getAuthTokenAsync().then((stillToken) => {
                    if (cancelled || refreshGen !== authRefreshGenRef.current || !stillToken) return;
                    const fromApi = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
                    const updated = mergeFetchedUser(userToSet, fromApi);
                    setUser(updated);
                    void writeCachedUserProfile(updated);
                    const updatedJson = JSON.stringify(updated);
                    localStorage.setItem(USER_STORAGE_KEY, updatedJson);
                    persistUserToNativeStorage(updatedJson);
                    if (updated.handle && typeof updated.is_private === 'boolean') {
                      setProfilePrivacy(updated.handle, updated.is_private);
                    }
                  });
                })
                .catch(() => {});
            });
          });
          // Live API: never rehydrate a local avatar blob after /me — that revived the
          // wrong face after the DB wipe. Mock mode still uses IndexedDB as backup.
          if (!userToSet.avatarUrl && !isLaravelApiEnabled()) {
            db.get(AVATAR_KEY(userToSet.id))
              .then((avatarUrl: string | undefined) => {
                if (avatarUrl) {
                  setUser((prev) => (prev && prev.id === userToSet.id ? { ...prev, avatarUrl } : prev));
                }
              })
              .catch(() => {});
          }
          // Initialize mock private user for testing (Sarah@Artane)
          initializePrivateMockUser();
          return;
        }
        // Mock / offline only: restore profile pic from IndexedDB if missing
        if (!userToSet.avatarUrl && !isLaravelApiEnabled()) {
          db.get(AVATAR_KEY(userToSet.id))
            .then((avatarUrl: string | undefined) => {
              if (avatarUrl) {
                setUser((prev) => (prev && prev.id === userToSet.id ? { ...prev, avatarUrl } : prev));
              }
            })
            .catch(() => {});
        }
      } catch (error) {
        console.error('Error loading user from localStorage:', error);
      }

      // Initialize mock private user for testing (Sarah@Artane)
      initializePrivateMockUser();
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const persistAuthUser = React.useCallback((next: User) => {
    void writeCachedUserProfile(next);
    const toStore = { ...next };
    if (typeof toStore.avatarUrl === 'string' && toStore.avatarUrl.length > 2000) {
      void db.set(AVATAR_KEY(next.id), toStore.avatarUrl).catch(() => {});
      toStore.avatarUrl = undefined;
    }
    try {
      const json = JSON.stringify(toStore);
      localStorage.setItem(USER_STORAGE_KEY, json);
      void persistUserToNativeStorage(json);
    } catch {
      /* quota / unavailable */
    }
  }, []);

  /** Pull `/auth/me` so Passport avatar + handle match the server after login / account switch. */
  const refreshAuthUserFromApi = React.useCallback(
    (base: User, refreshGen: number) => {
      if (!isLaravelApiEnabled()) return;
      void getAuthTokenAsync().then((token) => {
        if (!token || refreshGen !== authRefreshGenRef.current) return;
        import('../api/client')
          .then(({ getCurrentUser, mapLaravelUserToAppFields }) =>
            getCurrentUser().then((apiUser: any) => {
              if (refreshGen !== authRefreshGenRef.current) return;
              const fromApi = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
              const updated = mergeFetchedUser(base, fromApi);
              setUser(updated);
              persistAuthUser(updated);
              if (updated.handle && typeof updated.is_private === 'boolean') {
                setProfilePrivacy(updated.handle, updated.is_private);
              }
            }),
          )
          .catch(() => {});
      });
    },
    [persistAuthUser],
  );

  const login = (userData: any) => {
    authRefreshGenRef.current += 1;
    const refreshGen = authRefreshGenRef.current;
    const resolvedAccountType =
      normalizeStoredAccountType(userData.accountType) ||
      normalizeStoredAccountType(userData.account_type) ||
      (userData.isBusiness === true || userData.is_business === true ? 'business' : undefined);
    const u: User = {
      id:
        userData.id != null && String(userData.id).trim() !== ''
          ? String(userData.id)
          : (userData.name || '').trim().toLowerCase() || 'me',
      name: userData.name.trim() || 'Me',
      email: userData.email || '',
      password: userData.password || '',
      age: userData.age || 18,
      interests: userData.interests || [],
      local: userData.local || '',
      regional: userData.regional || '',
      national: userData.national || '',
      handle: userData.handle || `${(userData.name || '').trim().split(/\s+/)[0] || userData.name || 'User'}@Unknown`,
      countryFlag:
        normalizeCountryFlagInput(userData.countryFlag || '', userData.national || '') || undefined,
      avatarUrl: userData.avatarUrl || userData.avatar_url || undefined,
      profileBackgroundUrl: userData.profileBackgroundUrl || userData.profile_background_url || undefined,
      bio: userData.bio || undefined,
      socialLinks: userData.socialLinks || undefined,
      placesTraveled: userData.placesTraveled || undefined,
      accountType: resolvedAccountType,
      is_private:
        typeof userData.is_private === 'boolean'
          ? userData.is_private
          : userData.handle
            ? isProfilePrivate(String(userData.handle))
            : false,
      termsAcceptedAt: userData.termsAcceptedAt,
      guidelinesAcceptedAt: userData.guidelinesAcceptedAt,
    };
    // Drop stale in-memory follows before AsyncStorage hydrate so getState() reloads cleanly.
    clearUserState(u.id);
    // Follow button labels use a global handle cache — clear it on account switch
    // or Gazetteer's "Following uSguy" sticks on jojo's New York feed.
    setFollowStatusViewer(u.id);
    clearFollowStatusCache();
    try {
      // Web mutual-DM probe cache must not survive account switches / re-follows.
      delete (window as any).__followsMeCache;
    } catch {
      /* ignore */
    }
    setUser(u);
    persistAuthUser(u);

    void (async () => {
      try {
        await Promise.all([hydrateFollowsStorage(u.id), hydratePrivacyStorage()]);
      } catch {
        // continue even if native storage hydrate fails
      }
      // Warm cache from hydrated storage (hydrateFollowsStorage also merges if cache already exists).
      getState(u.id);
      try {
        await syncFollowsFromServer(u.id, u.handle);
      } catch {
        // Keep local follows if the following list is unreachable.
      }
      // Live API trusts /auth/me for the photo. Restoring a local blob here brought
      // back another account's face after Gavin's avatar_url was wiped.
      if (!u.avatarUrl && !isLaravelApiEnabled()) {
        try {
          const storedAvatar = await db.get(AVATAR_KEY(u.id));
          if (storedAvatar && refreshGen === authRefreshGenRef.current) {
            setUser((prev) => {
              if (!prev || prev.id !== u.id || prev.avatarUrl) return prev;
              const next = { ...prev, avatarUrl: storedAvatar };
              persistAuthUser(next);
              return next;
            });
          }
        } catch {
          /* ignore */
        }
      }
      // Always re-sync from /auth/me after account switch so Passport gets avatar_url.
      refreshAuthUserFromApi(u, refreshGen);
      if (u.handle) {
        setProfilePrivacy(u.handle, !!u.is_private);
        try {
          connectSocket(u.handle);
        } catch (e) {
          console.warn('Socket connect skipped:', e);
        }
        import('../services/notifications').then((mod) => {
          const init = mod.initializeNotifications;
          const register =
            'registerFcmTokenForCurrentUser' in mod
              ? (mod as { registerFcmTokenForCurrentUser?: () => Promise<string | null> })
                  .registerFcmTokenForCurrentUser
              : undefined;
          void init?.();
          void register?.();
        });
      }
      setSentryUser({ id: u.id, username: u.name });
    })();
  };

  const logout = () => {
    authRefreshGenRef.current += 1;
    const prevId = user?.id;
    disconnectSocket();
    setUser(null);
    setFollowStatusViewer(null);
    clearFollowStatusCache();
    try {
      delete (window as any).__followsMeCache;
    } catch {
      /* ignore */
    }
    if (prevId) clearUserState(prevId);
    localStorage.removeItem(USER_STORAGE_KEY);
    try {
      localStorage.removeItem('clips_app_stable_uid');
    } catch (_) {}
    setSentryUser(null);
    void persistUserToNativeStorage(null);
    void writeCachedUserProfile(null);
    void clearAuthToken();
    void (async () => {
      try {
        const { clearNotificationSession } = await import('../services/notifications');
        await clearNotificationSession?.();
      } catch {
        // still drop local credentials
      }
    })();
  };

  const userRef = React.useRef(user);
  userRef.current = user;
  const logoutRef = React.useRef(logout);
  logoutRef.current = logout;

  React.useEffect(() => {
    return onUnauthorized(() => {
      if (!userRef.current) return;
      logoutRef.current();
    });
  }, []);

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Safe variant: returns null when outside AuthProvider instead of throwing */
export function useAuthOptional() {
  return React.useContext(Ctx);
}
