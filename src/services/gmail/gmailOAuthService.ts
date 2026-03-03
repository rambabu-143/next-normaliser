// Gmail OAuth Service - Direct Google OAuth for Gmail API access
// This works alongside Supabase auth for user management

import { supabase } from './supabaseClient';

const GMAIL_CLIENT_ID = process.env.NEXT_PUBLIC_GMAIL_CLIENT_ID || '';
const GMAIL_CLIENT_SECRET = process.env.NEXT_PUBLIC_GMAIL_CLIENT_SECRET || '';
// Use gmail.readonly scope - read-only access (no modification permissions)
const GMAIL_SCOPES = 'https://www.googleapis.com/auth/gmail.readonly';

// Get redirect URI dynamically - use env var if set, otherwise use current origin
const getRedirectUri = (): string => {
  if (typeof window === 'undefined') return '';
  // Use environment variable if set (for production), otherwise use current origin
  return process.env.NEXT_PUBLIC_GMAIL_REDIRECT_URI || (window.location.origin + '/gmail-callback');
};

interface GmailTokenData {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

export class GmailOAuthService {
  private static instance: GmailOAuthService;
  private tokenData: GmailTokenData | null = null;
  private tokenLoadPromise: Promise<void> | null = null; // Cache the load promise
  private lastLoadTime: number = 0;
  private readonly TOKEN_CACHE_MS = 5000; // Cache token loads for 5 seconds

  static getInstance(): GmailOAuthService {
    if (!GmailOAuthService.instance) {
      GmailOAuthService.instance = new GmailOAuthService();
    }
    return GmailOAuthService.instance;
  }

  constructor() {
    // Load token from Supabase on initialization
    if (typeof window !== 'undefined') {
      this.loadTokenFromStorage();
    }
  }

  public async loadTokenFromStorage(force: boolean = false): Promise<void> {
    // If we have a cached token and it's recent, return early (unless forced)
    if (!force && this.tokenData && !this.isTokenExpired() && (Date.now() - this.lastLoadTime) < this.TOKEN_CACHE_MS) {
      return; // Use cached token
    }

    // If a load is already in progress, wait for it
    if (this.tokenLoadPromise && !force) {
      return this.tokenLoadPromise;
    }

    // Start new load
    this.tokenLoadPromise = this._doLoadToken();
    try {
      await this.tokenLoadPromise;
    } finally {
      this.tokenLoadPromise = null;
    }
  }

  private async _doLoadToken(): Promise<void> {
    // 1) Try Supabase (preferred)
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: tokenRecord, error } = await supabase
          .from('gmail_tokens')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!error && tokenRecord) {
          const expiresAt = new Date(tokenRecord.expires_at).getTime();
          const now = Date.now();
          const expiresInSeconds = Math.max(0, Math.floor((expiresAt - now) / 1000));
          
          console.log('📥 Loading token from Supabase:', {
            expiresAt: new Date(expiresAt).toISOString(),
            now: new Date(now).toISOString(),
            expiresInSeconds: expiresInSeconds,
            hasRefreshToken: !!tokenRecord.refresh_token
          });
          
          this.tokenData = {
            access_token: tokenRecord.access_token,
            refresh_token: tokenRecord.refresh_token ?? undefined,
            // convert absolute expiry to seconds-from-now for in-memory checks
            expires_in: expiresInSeconds,
            token_type: 'Bearer',
            scope: tokenRecord.scope,
          };
          // cache for quicker subsequent loads
          if (typeof window !== 'undefined') {
            localStorage.setItem('gmail_token', JSON.stringify(this.tokenData));
          }
          this.lastLoadTime = Date.now();

          if (this.isTokenExpired()) {
            console.log('⚠️ Token from Supabase is expired, attempting automatic refresh...');
            // Try to refresh if we have a refresh token
            if (this.tokenData.refresh_token) {
              const refreshed = await this.refreshTokenIfNeeded(true);
              if (refreshed) {
                console.log('✅ Expired token refreshed successfully');
                return; // successfully refreshed
              } else {
                console.log('⚠️ Failed to refresh expired token, but keeping in database for manual retry');
                // Don't clear - token stays in database, just not loaded in memory
                this.tokenData = null;
                return;
              }
            } else {
              console.log('⚠️ Token expired and no refresh token available');
              // No refresh token - token is invalid, but don't delete from database
              // User might reconnect later
              this.tokenData = null;
              return;
            }
          } else {
            console.log('✅ Token loaded successfully from Supabase');
            return; // successfully loaded
          }
        }
      }
    } catch (e) {
      console.warn('Supabase token load failed; falling back to localStorage:', e);
    }

    // 2) Fallback to localStorage
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('gmail_token');
        if (stored) {
          this.tokenData = JSON.parse(stored);
          this.lastLoadTime = Date.now();
          if (this.isTokenExpired()) {
            console.log('⚠️ Local token expired, will attempt refresh if refresh_token available');
            // Don't clear - let refreshTokenIfNeeded handle it
            // If refresh fails, it will clear appropriately
          }
        } else {
          // No token in localStorage - just clear in-memory, don't delete from database
          // Database might still have a valid token
          this.tokenData = null;
        }
      } catch (error) {
        console.error('Error loading Gmail token from localStorage:', error);
        // Just clear in-memory on error, don't delete from database
        this.tokenData = null;
      }
    }
  }

  private async saveTokenToStorage(): Promise<void> {
    if (!this.tokenData) {
      console.log('No token data to save');
      return;
    }

    console.log('Saving Gmail token to storage...', {
      hasAccessToken: !!this.tokenData.access_token,
      hasRefreshToken: !!this.tokenData.refresh_token,
      expiresIn: this.tokenData.expires_in
    });

    // Persist to Supabase (authoritative)
    try {
      // Wait for Supabase session to be ready (in case of race condition)
      let retries = 4;
      let user = null;

      while (retries > 0 && !user) {
        const [{ data: sessionData }, { data: userData, error: userError }] = await Promise.all([
          supabase.auth.getSession(),
          supabase.auth.getUser(),
        ]);

        if (userError) {
          console.warn('Error getting user, retrying...', userError);
        } else if (userData.user) {
          user = userData.user;
          break;
        } else if (sessionData.session) {
          // Session exists but user still null - very short delay to allow rehydration
          console.log('Supabase session detected but user not ready yet, waiting...');
        } else {
          console.log('Supabase session not ready, waiting...');
        }

        retries--;
        if (!user && retries > 0) {
          await new Promise(resolve => setTimeout(resolve, 600));
        }
      }

      if (!user) {
        console.log('User still not available, attempting session refresh...');
        const { data, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError) {
          console.warn('Session refresh failed:', refreshError);
        } else if (data.session?.user) {
          user = data.session.user;
        }
      }

      if (user) {
        console.log('Saving token for user:', user.id);
        const expiresAtIso = new Date(Date.now() + (this.tokenData.expires_in * 1000)).toISOString();
        
        const tokenRecord = {
          user_id: user.id,
          access_token: this.tokenData.access_token,
          refresh_token: this.tokenData.refresh_token ?? null,
          expires_at: expiresAtIso,
          scope: this.tokenData.scope || 'https://www.googleapis.com/auth/gmail.readonly',
          updated_at: new Date().toISOString(),
        };
        
        console.log('📝 Attempting to save token to Supabase...');
        const { data, error } = await supabase
          .from('gmail_tokens')
          .upsert(tokenRecord, { onConflict: 'user_id' })
          .select();
          
        if (error) {
          console.error('❌ Supabase upsert error:', error);
          console.error('Error details:', JSON.stringify(error, null, 2));
          throw error;
        }
        
        if (data && data.length > 0) {
          console.log('✅ Token saved to Supabase successfully!');
          console.log('📊 Token record:', {
            id: data[0].id,
            user_id: data[0].user_id,
            expires_at: data[0].expires_at,
            updated_at: data[0].updated_at,
            has_refresh_token: !!data[0].refresh_token
          });
          
          // Verify the token was actually saved by querying it back
          const { data: verifyData, error: verifyError } = await supabase
            .from('gmail_tokens')
            .select('*')
            .eq('user_id', user.id)
            .maybeSingle();
            
          if (verifyError) {
            console.warn('⚠️ Verification query error:', verifyError);
          } else if (verifyData) {
            console.log('✅ Token verified in database:', {
              id: verifyData.id,
              updated_at: verifyData.updated_at,
              expires_at: verifyData.expires_at
            });
          } else {
            console.warn('⚠️ Token not found in database after save - may need to check Supabase permissions');
          }
        } else {
          console.warn('⚠️ Upsert completed but no data returned');
        }
      } else {
        console.warn('⚠️ No authenticated user after retries; token will only be saved to localStorage');
        console.warn('Token will be saved to Supabase on next login');
      }
    } catch (e) {
      console.error('Supabase save failed:', e);
      // Don't throw - we still want to save to localStorage as fallback
    }

    // Always cache to localStorage for fast reads (even if Supabase save failed)
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('gmail_token', JSON.stringify(this.tokenData));
        console.log('✅ Token cached to localStorage');
      } catch (e) {
        console.error('Failed to cache token to localStorage:', e);
      }
    }
  }

  /**
   * Clear token from memory and localStorage
   * Only deletes from database if deleteFromDatabase is true (for explicit disconnects)
   */
  private async clearToken(deleteFromDatabase: boolean = false): Promise<void> {
    this.tokenData = null;

    // Only remove from Supabase if explicitly requested (user disconnected)
    if (deleteFromDatabase) {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          console.log('🗑️ Deleting token from database (user disconnected)');
          await supabase.from('gmail_tokens').delete().eq('user_id', user.id);
        }
      } catch (e) {
        console.warn('Supabase clear failed:', e);
      }
    }

    // Always clear localStorage (local cache only)
    if (typeof window !== 'undefined') {
      try { localStorage.removeItem('gmail_token'); } catch {}
    }
  }

  private isTokenExpired(): boolean {
    if (!this.tokenData) return true;
    
    const now = Date.now();
    const expiresAt = now + (this.tokenData.expires_in * 1000);
    const isExpired = now >= (expiresAt - 5 * 60 * 1000);
    
    return isExpired;
  }

  isConnected(): boolean {
    const hasToken = this.tokenData !== null;
    const isExpired = this.isTokenExpired();
    return hasToken && !isExpired;
  }

  getAccessToken(): string | null {
    if (this.isConnected()) {
      return this.tokenData!.access_token;
    }
    return null;
  }

  getTokenData(): GmailTokenData | null {
    return this.tokenData;
  }

  async connectGmail(): Promise<void> {
    if (typeof window === 'undefined') return;
    
    const redirectUri = getRedirectUri();
    console.log('=== Gmail OAuth Debug ===');
    console.log('Client ID:', GMAIL_CLIENT_ID);
    console.log('Redirect URI:', redirectUri);
    console.log('Scopes:', GMAIL_SCOPES);
    console.log('Current URL:', window.location.href);
    
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', GMAIL_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', GMAIL_SCOPES);
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('state', 'gmail_oauth');

    console.log('OAuth URL:', authUrl.toString());
    sessionStorage.setItem('gmail_oauth_return_url', window.location.href);
    window.location.href = authUrl.toString();
  }

  async handleCallback(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const state = urlParams.get('state');
    const error = urlParams.get('error');

    if (error) {
      console.error('Gmail OAuth error:', error);
      return false;
    }

    if (state !== 'gmail_oauth' || !code) {
      console.log('Invalid state or missing code:', { state, hasCode: !!code });
      return false;
    }

    try {
      console.log('=== GMAIL OAUTH CALLBACK START ===');
      console.log('Exchanging code for token...');
      
      const redirectUri = getRedirectUri();
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: GMAIL_CLIENT_ID,
          client_secret: GMAIL_CLIENT_SECRET,
          code: code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }),
      });

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        console.error('Token exchange failed:', errorText);
        throw new Error(`Failed to exchange code for token: ${errorText}`);
      }

      const tokenData: GmailTokenData = await tokenResponse.json();
      console.log('Token received:', {
        hasAccessToken: !!tokenData.access_token,
        hasRefreshToken: !!tokenData.refresh_token,
        expiresIn: tokenData.expires_in
      });
      
      this.tokenData = tokenData;
      
      // CRITICAL: Wait for token to be saved to Supabase before redirecting
      console.log('Saving token to storage...');
      await this.saveTokenToStorage();
      console.log('Token saved successfully');

      // Verify save was successful
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: verifyRecord } = await supabase
          .from('gmail_tokens')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        
        if (verifyRecord) {
          console.log('✅ Token verified in Supabase');
        } else {
          console.warn('⚠️ Token not found in Supabase after save - may need to retry');
        }
      }

      const returnUrl = sessionStorage.getItem('gmail_oauth_return_url') || '/';
      sessionStorage.removeItem('gmail_oauth_return_url');
      
      console.log('Redirecting to:', returnUrl);
      setTimeout(() => {
        window.location.href = returnUrl;
      }, 1500); // Increased delay to ensure save completes

      return true;
    } catch (error) {
      console.error('Error handling Gmail OAuth callback:', error);
      const returnUrl = sessionStorage.getItem('gmail_oauth_return_url') || '/';
      sessionStorage.removeItem('gmail_oauth_return_url');
      setTimeout(() => {
        window.location.href = returnUrl;
      }, 1000);
      return false;
    }
  }

  async disconnectGmail(): Promise<void> {
    // Explicit disconnect - delete from database
    await this.clearToken(true);
  }

  async refreshTokenIfNeeded(forceRefresh: boolean = false): Promise<boolean> {
    // Ensure token is loaded first
    if (!this.tokenData) {
      console.log('⚠️ No token data loaded, attempting to load from storage...');
      await this.loadTokenFromStorage();
    }
    
    if (!this.tokenData) {
      console.log('⚠️ No token data available after load attempt');
      return false;
    }
    
    if (!this.tokenData.refresh_token) {
      console.log('⚠️ No refresh token available');
      return false;
    }

    // If forceRefresh is true, skip expiration check (for 401 errors)
    if (!forceRefresh && !this.isTokenExpired()) {
      console.log('✅ Token is still valid, no refresh needed');
      return true;
    }
    
    if (forceRefresh) {
      console.log('🔄 Force refresh requested (token may be revoked)');
    }

    console.log('🔄 Token expired, refreshing...');
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: GMAIL_CLIENT_ID,
          client_secret: GMAIL_CLIENT_SECRET,
          refresh_token: this.tokenData.refresh_token,
          grant_type: 'refresh_token',
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('❌ Token refresh failed:', response.status, errorText);
        throw new Error(`Failed to refresh token: ${response.status} ${errorText}`);
      }

      const newTokenData: GmailTokenData = await response.json();
      console.log('✅ Token refreshed successfully');
      this.tokenData = { ...this.tokenData, ...newTokenData };
      
      // Save updated token to database
      console.log('💾 Saving refreshed token to database...');
      await this.saveTokenToStorage();

      return true;
    } catch (error: any) {
      console.error('❌ Error refreshing Gmail token:', error);
      
      // Only delete from database if refresh token is invalid (not just network errors)
      const errorMessage = error?.message || '';
      const isInvalidGrant = errorMessage.includes('invalid_grant') || 
                            errorMessage.includes('invalid_token') ||
                            errorMessage.includes('token has been revoked');
      
      if (isInvalidGrant) {
        console.log('🚫 Refresh token is invalid/revoked, clearing from database');
        await this.clearToken(true); // Delete from database - token is permanently invalid
      } else {
        // Network error or temporary issue - just clear in-memory, keep database token
        console.log('⚠️ Temporary refresh error, keeping token in database for retry');
        this.tokenData = null;
        if (typeof window !== 'undefined') {
          try { localStorage.removeItem('gmail_token'); } catch {}
        }
      }
      return false;
    }
  }
  
  /**
   * Verify token exists in Supabase database
   */
  async verifyTokenInDatabase(): Promise<boolean> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        console.log('⚠️ No authenticated user to verify token');
        return false;
      }

      const { data: tokenRecord, error } = await supabase
        .from('gmail_tokens')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        console.error('❌ Error querying token from database:', error);
        return false;
      }

      if (tokenRecord) {
        console.log('✅ Token found in database:', {
          id: tokenRecord.id,
          user_id: tokenRecord.user_id,
          expires_at: tokenRecord.expires_at,
          updated_at: tokenRecord.updated_at,
          has_refresh_token: !!tokenRecord.refresh_token
        });
        return true;
      } else {
        console.warn('⚠️ No token found in database for user:', user.id);
        return false;
      }
    } catch (error) {
      console.error('❌ Error verifying token in database:', error);
      return false;
    }
  }
}

export const gmailOAuth = GmailOAuthService.getInstance();

export const debugGmailOAuth = () => {
  if (typeof window === 'undefined') return;
  const redirectUri = getRedirectUri();
  console.log('=== Gmail OAuth Debug ===');
  console.log('Client ID:', GMAIL_CLIENT_ID);
  console.log('Redirect URI:', redirectUri);
  console.log('Scopes:', GMAIL_SCOPES);
  console.log('Is Connected:', gmailOAuth.isConnected());
  console.log('Access Token:', gmailOAuth.getAccessToken() ? 'present' : 'missing');
  console.log('========================');
};

