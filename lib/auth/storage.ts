// Secure persistence for the auth session using expo-secure-store.
//
// Note: SecureStore values can be rejected above ~2KB on some iOS versions,
// so we persist only the JWT, the account type, and a *minimal* cached user
// (the small object returned by login) — never a full profile blob.

import * as SecureStore from 'expo-secure-store';
import { sessionInactiveSince } from './session-inactivity';

import type { AccountType, AuthUser } from './types';
import { supportIdentity } from '@/lib/support-context';

const TOKEN_KEY = 'taskhub.auth.token';
const REFRESH_TOKEN_KEY = 'taskhub.auth.refresh-token';
const TYPE_KEY = 'taskhub.auth.type';
const USER_KEY = 'taskhub.auth.user';
const ACTIVITY_KEY = 'taskhub.auth.last-active';
let sessionWrites: Promise<unknown> = Promise.resolve();

function persistSession<T>(write: () => Promise<T>): Promise<T> {
  const next = sessionWrites.catch(() => {}).then(write);
  sessionWrites = next;
  return next;
}

// Session credentials must remain readable for an explicitly enabled delivery while locked.
// Transaction biometric secrets use their own storage and are unaffected.
function setSessionItem(key: string, value: string): Promise<void> {
  return SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

/** Migrate an existing rider session while the phone is unlocked, without changing identity. */
export function prepareBackgroundSession(accountId: string): Promise<boolean> {
  return persistSession(async () => {
    const keys = [TOKEN_KEY, REFRESH_TOKEN_KEY, TYPE_KEY, USER_KEY, ACTIVITY_KEY];
    const values = await Promise.all(keys.map(key => SecureStore.getItemAsync(key)));
    let owner: { _id?: string } | null = null;
    try { owner = JSON.parse(values[3] || 'null'); } catch { return false; }
    if (!values[0] || values[2] !== 'tasker' || owner?._id !== accountId) return false;
    await Promise.all(keys.map((key, index) => values[index] === null
      ? Promise.resolve() : setSessionItem(key, values[index]!)));
    return true;
  });
}

export async function saveSessionActivity(): Promise<void> {
  await setSessionItem(ACTIVITY_KEY, String(Date.now()));
}

export interface StoredSession {
  token: string;
  refreshToken?: string | null;
  accountType: AccountType;
  user: AuthUser | null;
}

/** Keep only small, stable identity fields to stay well under SecureStore limits. */
function minimalUser(user: AuthUser): Partial<AuthUser> {
  const { name, email } = supportIdentity(user);
  return {
    _id: user._id,
    emailAddress: email,
    fullName: name,
    firstName: user.firstName,
    lastName: user.lastName,
    phoneNumber: user.phoneNumber,
    profilePicture: user.profilePicture,
    isEmailVerified: user.isEmailVerified,
    city: user.city,
    residentState: user.residentState,
    profileCompletion: user.profileCompletion,
  };
}

export async function saveSession(session: StoredSession): Promise<void> {
  await persistSession(() => Promise.all([
    setSessionItem(TOKEN_KEY, session.token),
    session.refreshToken
      ? setSessionItem(REFRESH_TOKEN_KEY, session.refreshToken)
      : SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    setSessionItem(TYPE_KEY, session.accountType),
    saveSessionActivity(),
    session.user
      ? setSessionItem(USER_KEY, JSON.stringify(minimalUser(session.user)))
      : SecureStore.deleteItemAsync(USER_KEY),
  ]).then(() => {}));
}

export async function saveUser(user: AuthUser): Promise<void> {
  await setSessionItem(USER_KEY, JSON.stringify(minimalUser(user)));
}

/** Persist just a renewed token, leaving account type and user untouched. */
export async function saveToken(token: string): Promise<void> {
  await persistSession(() => setSessionItem(TOKEN_KEY, token));
}

export async function saveTokens(token: string, refreshToken?: string, expectedToken?: string | null): Promise<boolean> {
  return persistSession(async () => {
    if (expectedToken !== undefined && await SecureStore.getItemAsync(TOKEN_KEY) !== expectedToken) return false;
    await Promise.all([
      setSessionItem(TOKEN_KEY, token),
      refreshToken
        ? setSessionItem(REFRESH_TOKEN_KEY, refreshToken)
        : Promise.resolve(),
    ]);
    return true;
  });
}

export async function loadRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function loadSession(): Promise<StoredSession | null> {
  await sessionWrites.catch(() => {});
  if (sessionInactiveSince(await SecureStore.getItemAsync(ACTIVITY_KEY))) {
    await clearSession();
    return null;
  }
  const [token, refreshToken, accountType, userJson] = await Promise.all([
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.getItemAsync(TYPE_KEY),
    SecureStore.getItemAsync(USER_KEY),
  ]);

  if (!token || (accountType !== 'user' && accountType !== 'tasker')) return null;

  let user: AuthUser | null = null;
  if (userJson) {
    try {
      user = JSON.parse(userJson) as AuthUser;
    } catch {
      user = null;
    }
  }

  return { token, refreshToken, accountType: accountType as AccountType, user };
}

export async function clearSession(): Promise<void> {
  await persistSession(() => Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.deleteItemAsync(TYPE_KEY),
    SecureStore.deleteItemAsync(USER_KEY),
    SecureStore.deleteItemAsync(ACTIVITY_KEY),
  ]).then(() => {}));
}
