import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  inMemoryPersistence,
  User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Keep auth strictly in memory so browser storage never holds long-lived session state
let authInstance;
try {
  authInstance = initializeAuth(app, {
    persistence: [inMemoryPersistence],
  });
} catch {
  authInstance = getAuth(app);
}

export const auth = authInstance;

export const LEAST_PRIVILEGE_GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.compose',
] as const;

const provider = new GoogleAuthProvider();
for (const scope of LEAST_PRIVILEGE_GMAIL_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

function clearCachedToken() {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
}

function isTokenValid(): boolean {
  return Boolean(cachedAccessToken && Date.now() < cachedTokenExpiresAt);
}

export const initAuth = (
  onAuthSuccess?: (user: User | null, token: string, expiresAt: number) => void,
  onAuthFailure?: () => void
) => {
  try {
    return onAuthStateChanged(auth, async (user: User | null) => {
      if (user && isTokenValid() && cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken, cachedTokenExpiresAt);
      } else if (!isSigningIn) {
        if (!user || !isTokenValid()) {
          clearCachedToken();
        }
        if (onAuthFailure) onAuthFailure();
      }
    });
  } catch (err) {
    console.warn('onAuthStateChanged init warning:', err);
    return () => {};
  }
};

export const googleSignIn = async (): Promise<{
  user?: User | null;
  accessToken: string;
  expiresAt: number;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain a valid Google access token.');
    }

    cachedAccessToken = credential.accessToken;
    // Standard Google OAuth access tokens expire after ~3600s; enforce a conservative 55m window
    cachedTokenExpiresAt = Date.now() + 55 * 60 * 1000;
    return { user: result.user, accessToken: cachedAccessToken, expiresAt: cachedTokenExpiresAt };
  } catch (error: unknown) {
    console.warn('Firebase signInWithPopup unavailable, checking Google Identity Services fallback.');

    if (typeof window !== 'undefined' && (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient: Function } } } }).google?.accounts?.oauth2) {
      const clientId = process.env.NEXT_PUBLIC_OAUTH_CLIENT_ID;
      if (clientId) {
        return new Promise((resolve, reject) => {
          try {
            const gAccounts = (window as unknown as { google: { accounts: { oauth2: { initTokenClient: Function } } } }).google.accounts.oauth2;
            const client = gAccounts.initTokenClient({
              client_id: clientId,
              scope: `email profile ${LEAST_PRIVILEGE_GMAIL_SCOPES.join(' ')}`,
              callback: (response: { error?: string; error_description?: string; access_token?: string; expires_in?: number }) => {
                if (response.error !== undefined || !response.access_token) {
                  reject(new Error(response.error_description || response.error || 'Google authentication failed'));
                  return;
                }
                const ttlMs = Math.max(60, Number(response.expires_in || 3500) - 60) * 1000;
                cachedAccessToken = response.access_token;
                cachedTokenExpiresAt = Date.now() + ttlMs;
                resolve({ user: null, accessToken: response.access_token, expiresAt: cachedTokenExpiresAt });
              },
            });
            client.requestAccessToken({ prompt: 'consent' });
          } catch {
            reject(error);
          }
        });
      }
    }

    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  if (!isTokenValid()) {
    clearCachedToken();
    return null;
  }
  return cachedAccessToken;
};

export const logout = async () => {
  clearCachedToken();
  try {
    await auth.signOut();
  } catch (e) {
    console.warn('Sign out warning:', e);
  }
};
