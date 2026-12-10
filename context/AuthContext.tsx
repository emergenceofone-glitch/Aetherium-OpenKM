'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { googleSignIn, logout as firebaseLogout, initAuth } from '@/lib/firebase';

export interface UserProfile {
  email?: string;
  name?: string;
  picture?: string;
}

export interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  tokenExpiresAt: number | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Least-privilege scopes: identity + send + draft creation only (no mailbox read/modify)
const GMAIL_SCOPES = [
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.compose',
].join(' ');

interface GoogleTokenResponse {
  error?: string;
  error_description?: string;
  access_token?: string;
  expires_in?: number;
}

interface GoogleOAuth2Client {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

interface GoogleWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (response: GoogleTokenResponse) => void;
          error_callback?: (err: { message?: string }) => void;
        }) => GoogleOAuth2Client;
        revoke?: (token: string, done: () => void) => void;
      };
    };
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchUserInfo = async (accessToken: string) => {
    try {
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUser({
          email: data.email,
          name: data.name || data.given_name || data.email,
          picture: data.picture,
        });
      }
    } catch {
      console.warn('Failed to fetch user profile from Google userinfo API');
    }
  };

  useEffect(() => {
    const unsubscribe = initAuth(
      async (firebaseUser, accessToken, expiresAt) => {
        if (accessToken && Date.now() < expiresAt) {
          setToken(accessToken);
          setTokenExpiresAt(expiresAt);
          if (firebaseUser) {
            setUser({
              email: firebaseUser.email || undefined,
              name: firebaseUser.displayName || undefined,
              picture: firebaseUser.photoURL || undefined,
            });
          } else {
            await fetchUserInfo(accessToken);
          }
        }
        setIsLoading(false);
      },
      () => {
        setToken(null);
        setTokenExpiresAt(null);
        setUser(null);
        setIsLoading(false);
      }
    );

    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 1200);

    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  // Automatically clear expired in-memory access tokens
  useEffect(() => {
    if (!token || !tokenExpiresAt) return;
    const remainingMs = tokenExpiresAt - Date.now();
    if (remainingMs <= 0) {
      setToken(null);
      setTokenExpiresAt(null);
      setUser(null);
      return;
    }

    const expiryTimer = setTimeout(() => {
      setToken(null);
      setTokenExpiresAt(null);
      setError('Google session expired. Please sign in again when ready to send.');
    }, remainingMs);

    return () => clearTimeout(expiryTimer);
  }, [token, tokenExpiresAt]);

  const signIn = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    const clientId = process.env.NEXT_PUBLIC_OAUTH_CLIENT_ID;
    const gWindow = typeof window !== 'undefined' ? (window as unknown as GoogleWindow) : null;

    if (gWindow?.google?.accounts?.oauth2 && clientId) {
      return new Promise<void>((resolve, reject) => {
        try {
          const client = gWindow.google!.accounts!.oauth2!.initTokenClient({
            client_id: clientId,
            scope: GMAIL_SCOPES,
            callback: async (response: GoogleTokenResponse) => {
              if (response.error !== undefined || !response.access_token) {
                const errMsg = response.error_description || response.error || 'Authentication canceled or failed';
                setError(errMsg);
                setIsLoading(false);
                reject(new Error(errMsg));
                return;
              }

              const ttlMs = Math.max(60, Number(response.expires_in || 3500) - 60) * 1000;
              setToken(response.access_token);
              setTokenExpiresAt(Date.now() + ttlMs);
              await fetchUserInfo(response.access_token);
              setIsLoading(false);
              resolve();
            },
            error_callback: (err) => {
              const errMsg = err?.message || 'Google Identity Services prompt failed';
              setError(errMsg);
              setIsLoading(false);
              reject(new Error(errMsg));
            },
          });

          client.requestAccessToken({ prompt: 'consent' });
        } catch {
          googleSignIn()
            .then(async (res) => {
              if (res?.accessToken) {
                setToken(res.accessToken);
                setTokenExpiresAt(res.expiresAt);
                if (res.user) {
                  setUser({
                    email: res.user.email || undefined,
                    name: res.user.displayName || undefined,
                    picture: res.user.photoURL || undefined,
                  });
                } else {
                  await fetchUserInfo(res.accessToken);
                }
              }
              setIsLoading(false);
              resolve();
            })
            .catch((err: unknown) => {
              const message = err instanceof Error ? err.message : 'Sign in failed';
              setError(message);
              setIsLoading(false);
              reject(err);
            });
        }
      });
    }

    try {
      const result = await googleSignIn();
      if (result?.accessToken) {
        setToken(result.accessToken);
        setTokenExpiresAt(result.expiresAt);
        if (result.user) {
          setUser({
            email: result.user.email || undefined,
            name: result.user.displayName || undefined,
            picture: result.user.photoURL || undefined,
          });
        } else {
          await fetchUserInfo(result.accessToken);
        }
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Sign in encountered an error. Please try again.';
      setError(message);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const activeToken = token;
    setToken(null);
    setTokenExpiresAt(null);
    setUser(null);

    try {
      await firebaseLogout();
      const gWindow = typeof window !== 'undefined' ? (window as unknown as GoogleWindow) : null;
      if (activeToken && gWindow?.google?.accounts?.oauth2?.revoke) {
        try {
          gWindow.google.accounts.oauth2.revoke(activeToken, () => {});
        } catch {
          // Ignore revoke failures on already-expired tokens
        }
      }
    } catch {
      console.warn('Sign out cleanup warning');
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const hasValidToken = Boolean(token && (!tokenExpiresAt || Date.now() < tokenExpiresAt));

  return (
    <AuthContext.Provider
      value={{
        user,
        token: hasValidToken ? token : null,
        tokenExpiresAt,
        isLoading,
        isAuthenticated: hasValidToken,
        error,
        signIn,
        signOut,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
