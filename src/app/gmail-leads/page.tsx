'use client'

import React, { useState, useEffect, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/services/gmail/supabaseClient';
import { gmailOAuth } from '@/services/gmail/gmailOAuthService';
import { fetchLatestEmails, markEmailAsRead } from '@/services/gmail/gmailService';
import { normalizeAttachmentData, NormalizedAttachmentResult } from '@/services/gmail/attachmentParser';
import { Email, Lead, ExtractionStatus } from '@/types/gmail';
import LeadsInbox from '@/components/gmail/LeadsInbox';
import EmailDetailSplitView from '@/components/gmail/EmailDetailSplitView';
import LeadMailSources from '@/components/gmail/LeadMailSources';
import { MailIcon, LinkIcon, CheckCircleIcon, AlertTriangleIcon } from '@/components/gmail/Icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export default function GmailLeadsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [emails, setEmails] = useState<Email[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isFetching, setIsFetching] = useState(false);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [activeView, setActiveView] = useState<'inbox' | 'sources'>('inbox');
  const hasInitialFetch = useRef(false);
  const fetchScheduledRef = useRef(false); // Track if fetch has been scheduled (not just completed)
  const fetchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const syncIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastFetchTimeRef = useRef<number>(0);
  const MIN_FETCH_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes minimum between fetches
  const isFirstTimeRef = useRef(true); // Track if this is the first fetch
  
  // Check if we have a stored last fetch date - if not, it's first time
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hasLastFetchedDate = localStorage.getItem('gmail_last_fetched_date');
      if (!hasLastFetchedDate) {
        isFirstTimeRef.current = true;
        console.log('📧 No previous fetch date found - will perform first-time full fetch');
      } else {
        isFirstTimeRef.current = false;
        console.log('📧 Previous fetch date found - will use incremental fetch');
      }
    }
  }, []);

  useEffect(() => {
    // Check authentication
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    // Check Gmail connection
    const checkGmailConnection = async () => {
      try {
        await gmailOAuth.loadTokenFromStorage();
        const isConnected = gmailOAuth.isConnected();
        
        // If Gmail was disconnected and now connected, reset first-time flag
        if (!gmailConnected && isConnected) {
          console.log('🔄 Gmail reconnected, resetting first-time fetch flag');
          isFirstTimeRef.current = true;
          hasInitialFetch.current = false;
          fetchScheduledRef.current = false; // Allow scheduling again
          // Clear last fetched date to fetch all emails again
          if (typeof window !== 'undefined') {
            localStorage.removeItem('gmail_last_fetched_date');
          }
        }
        
        setGmailConnected(isConnected);
        
        // Only fetch emails once on initial load if Gmail is connected
        if (isConnected && session?.user && !fetchScheduledRef.current) {
        console.log('📧 Gmail connected, scheduling initial email fetch...');
        fetchScheduledRef.current = true; // Mark as scheduled immediately
        
        // Clear any pending timeout
        if (fetchTimeoutRef.current) {
          clearTimeout(fetchTimeoutRef.current);
        }
        
        // Add delay to prevent rapid successive calls
        fetchTimeoutRef.current = setTimeout(() => {
          // Check rate limit before executing
          if (typeof window !== 'undefined') {
            const rateLimitUntil = localStorage.getItem('gmail_rate_limit_until');
            if (rateLimitUntil) {
              const retryTime = parseInt(rateLimitUntil, 10);
              if (Date.now() < retryTime) {
                const waitSeconds = Math.ceil((retryTime - Date.now()) / 1000);
                console.warn(`⏳ Initial fetch skipped - rate limit active. Wait ${waitSeconds} seconds`);
                // Reset flags so it can retry after rate limit expires
                hasInitialFetch.current = false;
                fetchScheduledRef.current = false;
                return;
              }
            }
          }
          
          console.log('📧 Executing initial email fetch...');
          console.log('ℹ️ Note: maxResults=50 is just a LIMIT - Gmail returns only emails that match your query');
          console.log('ℹ️ If you have 2 emails, Gmail will return only 2, not 50');
          // Mark as fetched when we actually start the fetch
          hasInitialFetch.current = true;
          
          if (!isFetching) {
            handleFetchEmails().catch(err => {
              console.error('Initial fetch failed:', err);
              // Reset flags on error so user can retry
              hasInitialFetch.current = false;
              fetchScheduledRef.current = false;
            });
          } else {
            console.log('⏳ Initial fetch delayed - another fetch in progress');
            // Retry after a short delay if fetch is in progress
            setTimeout(() => {
              if (!isFetching) {
                handleFetchEmails().catch(err => {
                  console.error('Initial fetch retry failed:', err);
                  hasInitialFetch.current = false;
                  fetchScheduledRef.current = false;
                });
              } else {
                // If still fetching, reset flags so it can be retried
                hasInitialFetch.current = false;
                fetchScheduledRef.current = false;
              }
            }, 3000);
          }
        }, 2000); // 2 second delay to avoid rate limits
        } else if (isConnected && session?.user && fetchScheduledRef.current) {
          console.log('📧 Gmail connected but initial fetch already scheduled');
        }
      } catch (error) {
        console.error('Error checking Gmail connection:', error);
        setGmailConnected(false);
      }
    };

    // Check Gmail connection on mount and when session changes
    if (session) {
      checkGmailConnection();
    } else {
      setGmailConnected(false);
    }

    // Also check periodically to catch token refresh/expiry
    const connectionCheckInterval = setInterval(() => {
      if (session) {
        checkGmailConnection();
      }
    }, 30000); // Check every 30 seconds

    return () => {
      subscription.unsubscribe();
      clearInterval(connectionCheckInterval);
      // Don't clear timeout on cleanup - let it execute even if component re-renders
      // The fetchScheduledRef will prevent duplicate scheduling
    };
  }, [session]); // Only depend on session, not gmailConnected to avoid infinite loops

  // Set up periodic sync every 2 minutes
  useEffect(() => {
    if (!gmailConnected || !session?.user) {
      // Clear interval if Gmail is disconnected
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current);
        syncIntervalRef.current = null;
      }
      return;
    }

    // Clear any existing interval
    if (syncIntervalRef.current) {
      clearInterval(syncIntervalRef.current);
    }

    // Set up 2-minute periodic sync
    syncIntervalRef.current = setInterval(() => {
      // Check if we're still rate limited
      if (typeof window !== 'undefined') {
        const rateLimitUntil = localStorage.getItem('gmail_rate_limit_until');
        if (rateLimitUntil) {
          const retryTime = parseInt(rateLimitUntil, 10);
          const now = Date.now();
          if (now < retryTime) {
            const waitSeconds = Math.ceil((retryTime - now) / 1000);
            console.log(`⏳ Rate limit active - skipping sync. Wait ${waitSeconds} more seconds`);
            return;
          } else {
            // Rate limit expired, clear it
            localStorage.removeItem('gmail_rate_limit_until');
            console.log('✅ Rate limit expired, sync will resume');
          }
        }
      }
      
      const timeSinceLastFetch = Date.now() - lastFetchTimeRef.current;
      
      // Only fetch if enough time has passed (respect rate limits)
      if (timeSinceLastFetch >= MIN_FETCH_INTERVAL_MS && !isFetching) {
        console.log('🔄 Periodic sync triggered (every 2 minutes)');
        handleFetchEmails();
      } else {
        const waitTime = Math.ceil((MIN_FETCH_INTERVAL_MS - timeSinceLastFetch) / 1000);
        console.log(`⏳ Skipping periodic sync - last fetch was ${waitTime} seconds ago`);
      }
    }, 2 * 60 * 1000); // Check every 2 minutes

    return () => {
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current);
        syncIntervalRef.current = null;
      }
    };
  }, [gmailConnected, session, isFetching]);

  // Set up Gmail Watch API for push notifications (when new mail arrives)
  useEffect(() => {
    if (!gmailConnected || !session?.user) {
      return;
    }

    const setupGmailWatch = async () => {
      try {
        console.log('📡 Setting up Gmail Watch API for push notifications...');
        const response = await fetch('/api/gmail/watch', {
          method: 'POST',
        });

        if (response.ok) {
          const data = await response.json();
          console.log('✅ Gmail Watch API configured:', data);
        } else {
          const error = await response.json();
          console.warn('⚠️ Gmail Watch API setup failed (will use polling):', error.error);
          // This is OK - we'll fall back to periodic polling
        }
      } catch (error) {
        console.warn('⚠️ Gmail Watch API setup error (will use polling):', error);
        // This is OK - we'll fall back to periodic polling
      }
    };

    // Set up watch after a short delay to avoid conflicts with initial fetch
    const watchTimeout = setTimeout(() => {
      setupGmailWatch();
    }, 3000);

    return () => {
      clearTimeout(watchTimeout);
    };
  }, [gmailConnected, session]);

  const handleGoogleSignIn = async () => {
    // Use current origin for redirect (works for both localhost and Vercel)
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : '';
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTo,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });
    if (error) {
      console.error('Google sign-in error:', error);
    }
  };

  const handleConnectGmail = async () => {
    setIsConnecting(true);
    try {
      await gmailOAuth.connectGmail();
    } catch (error) {
      console.error('Gmail connection error:', error);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleFetchEmails = async () => {
    // Check rate limit before attempting fetch
    if (typeof window !== 'undefined') {
      const rateLimitUntil = localStorage.getItem('gmail_rate_limit_until');
      if (rateLimitUntil) {
        const retryTime = parseInt(rateLimitUntil, 10);
        const now = Date.now();
        if (now < retryTime) {
          const waitSeconds = Math.ceil((retryTime - now) / 1000);
          const waitMinutes = Math.floor(waitSeconds / 60);
          const waitSecs = waitSeconds % 60;
          const waitMessage = waitMinutes > 0 
            ? `${waitMinutes} minute${waitMinutes > 1 ? 's' : ''} ${waitSecs} second${waitSecs !== 1 ? 's' : ''}`
            : `${waitSeconds} second${waitSeconds !== 1 ? 's' : ''}`;
          console.warn(`⏳ Rate limit active - please wait ${waitMessage} before fetching`);
          alert(`Gmail API rate limit active. Please wait ${waitMessage} before trying again.`);
          return;
        } else {
          // Rate limit expired, clear it
          localStorage.removeItem('gmail_rate_limit_until');
          console.log('✅ Rate limit expired, fetch can proceed');
        }
      }
    }

    // Rate limiting: prevent fetching too frequently (skip for first-time fetch)
    const isFirstTime = isFirstTimeRef.current;
    if (!isFirstTime) {
      const timeSinceLastFetch = Date.now() - lastFetchTimeRef.current;
      if (timeSinceLastFetch < MIN_FETCH_INTERVAL_MS && lastFetchTimeRef.current > 0) {
        const waitTime = Math.ceil((MIN_FETCH_INTERVAL_MS - timeSinceLastFetch) / 1000);
        console.log(`⏳ Rate limiting: Please wait ${waitTime} seconds before fetching again`);
        return;
      }
    }

    // Prevent concurrent fetches
    if (isFetching) {
      console.log('⏳ Fetch already in progress, skipping duplicate request');
      return;
    }

    setIsFetching(true);
    lastFetchTimeRef.current = Date.now();
    
    try {
      // First time: fetch all emails, subsequent: fetch only new emails
      const fetchedEmails = await fetchLatestEmails(isFirstTime);
      
      if (isFirstTime) {
        console.log(`✅ First-time fetch complete: ${fetchedEmails.length} emails loaded`);
        isFirstTimeRef.current = false;
        // Replace all emails on first fetch
        setEmails(fetchedEmails);
      } else {
        console.log(`✅ Incremental fetch complete: ${fetchedEmails.length} new emails`);
        // Merge new emails with existing (avoid duplicates)
        setEmails(prevEmails => {
          const existingIds = new Set(prevEmails.map(e => e.id));
          const newEmails = fetchedEmails.filter(e => !existingIds.has(e.id));
          return [...prevEmails, ...newEmails].sort((a, b) => 
            new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
          );
        });
      }

      // Create/update leads for emails
      setLeads(prevLeads => {
        const existingLeadIds = new Set(prevLeads.map(l => l.emailId));
        const newLeads = fetchedEmails
          .filter(email => !existingLeadIds.has(email.id))
          .map(email => ({
            id: `lead-${email.id}`,
            userId: session?.user?.id || 'unknown',
            emailId: email.id,
            status: ExtractionStatus.PENDING,
            data: null,
          }));
        return [...prevLeads, ...newLeads];
      });
      
      setLastSyncTime(new Date());

      // Refresh Gmail connection status (cached, won't cause multiple calls)
      await gmailOAuth.loadTokenFromStorage();
      setGmailConnected(gmailOAuth.isConnected());

      // Auto-normalize emails with attachments (process in background)
      autoNormalizeEmails(fetchedEmails);
    } catch (error) {
      console.error('Failed to fetch emails:', error);
      
      // Handle rate limit errors more gracefully
      const errorMessage = error instanceof Error ? error.message : 'Failed to fetch emails. Please try again.';
      
      if (errorMessage.includes('rate limit') || errorMessage.includes('429')) {
        // Don't show alert for rate limits - just log and let user know via UI
        console.warn('⚠️ Rate limit hit - emails will be fetched automatically when limit resets');
        // Reset flags so it can retry later
        if (isFirstTime) {
          fetchScheduledRef.current = false;
          hasInitialFetch.current = false;
        }
      } else if (errorMessage.includes('authentication expired') || errorMessage.includes('401') || errorMessage.includes('revoked')) {
        // For auth errors, update Gmail connection status and show user-friendly message
        console.error('❌ Gmail authentication error:', errorMessage);
        setGmailConnected(false);
        // Reset flags so user can reconnect
        if (isFirstTime) {
          fetchScheduledRef.current = false;
          hasInitialFetch.current = false;
        }
        alert('Gmail authentication expired. Please click "Connect Gmail" to reconnect.');
      } else {
        // Show alert for other errors
        alert(errorMessage);
      }
    } finally {
      setIsFetching(false);
    }
  };

  const handleSelectLead = (lead: Lead) => {
    setSelectedEmailId(lead.emailId);
  };

  const refreshGmailStatus = async () => {
    await gmailOAuth.loadTokenFromStorage();
    setGmailConnected(gmailOAuth.isConnected());
  };

  /**
   * Auto-normalize emails with attachments immediately after fetch
   * This runs in the background and marks emails as read after successful normalization
   */
  const autoNormalizeEmails = async (emailsToProcess: Email[]) => {
    console.log(`🔄 Starting auto-normalization for ${emailsToProcess.length} email(s)...`);
    
    // Process emails sequentially to avoid overwhelming the API
    for (const email of emailsToProcess) {
      // Skip if already read (normalized)
      if (email.isRead) {
        console.log(`⏭️ Skipping email ${email.id} - already normalized`);
        continue;
      }

      // Skip if no attachments
      if (!email.attachments || email.attachments.length === 0) {
        console.log(`⏭️ Skipping email ${email.id} - no attachments`);
        continue;
      }

      // Find ALL valid attachments (Excel/CSV)
      const validAttachments = email.attachments.filter(
        att => att.content && (
          att.name.endsWith('.xlsx') || 
          att.name.endsWith('.xls') || 
          att.name.endsWith('.csv') ||
          att.type.includes('spreadsheet') ||
          att.type.includes('csv')
        )
      );

      if (validAttachments.length === 0) {
        console.log(`⏭️ Skipping email ${email.id} - no valid Excel/CSV attachments`);
        continue;
      }

      console.log(`📧 Auto-normalizing email ${email.id} with ${validAttachments.length} attachment(s): ${validAttachments.map(a => a.name).join(', ')}`);

      try {
        // Process all attachments and combine results
        const allResults: NormalizedAttachmentResult[] = [];
        const allNormalizedData: any[] = [];
        let totalRows = 0;
        let totalMakeMatches = 0;
        let totalModelMatches = 0;
        let totalConfidence = 0;
        let processedCount = 0;

        for (const attachment of validAttachments) {
          try {
            console.log(`📎 Processing attachment: ${attachment.name}`);
            const result = await normalizeAttachmentData(attachment);
            
            if (result.success && result.data) {
              allResults.push(result);
              allNormalizedData.push(...(result.data.normalized_data || []));
              totalRows += result.data.comparison_stats?.total_rows || 0;
              totalMakeMatches += result.data.comparison_stats?.make_matches || 0;
              totalModelMatches += result.data.comparison_stats?.model_matches || 0;
              totalConfidence += result.data.comparison_stats?.average_confidence || 0;
              processedCount++;
              console.log(`✅ Processed ${attachment.name}: ${result.data.normalized_data?.length || 0} rows`);
            } else {
              console.warn(`⚠️ Failed to normalize ${attachment.name}: ${result.error}`);
            }
          } catch (error) {
            console.error(`❌ Error processing attachment ${attachment.name}:`, error);
          }
        }

        if (processedCount === 0) {
          throw new Error('No attachments could be normalized');
        }

        // Calculate no_matches from individual files
        let totalNoMatches = 0;
        allResults.forEach(r => {
          if (r.data?.comparison_stats?.no_matches) {
            totalNoMatches += r.data.comparison_stats.no_matches;
          }
        });

        // Combine all results into a single result
        const combinedResult: NormalizedAttachmentResult = {
          success: true,
          data: {
            original_data: [], // Empty for combined results (not used in UI)
            normalized_data: allNormalizedData,
            comparison_stats: {
              total_rows: totalRows,
              make_matches: totalMakeMatches,
              model_matches: totalModelMatches,
              no_matches: totalNoMatches,
              average_confidence: processedCount > 0 ? totalConfidence / processedCount : 0,
            },
            detailed_results: [], // Empty array for combined results
            individual_files: allResults.map((r, idx) => ({
              filename: validAttachments[idx].name,
              data: r.data!,
            })),
          },
        };

        const result = combinedResult;

        if (result.success && result.data) {
          console.log(`✅ Auto-normalization successful for email ${email.id}`);
          
          // Update lead status (create lead if it doesn't exist)
          setLeads(prevLeads => {
            const existingLead = prevLeads.find(l => l.emailId === email.id);
            if (existingLead) {
              // Update existing lead
              return prevLeads.map(lead => {
                if (lead.emailId === email.id) {
                  return {
                    ...lead,
                    status: ExtractionStatus.PARSED,
                    data: result.data as any, // Store normalized data
                  };
                }
                return lead;
              });
            } else {
              // Create new lead if it doesn't exist
              console.log(`📝 Creating new lead for email ${email.id}`);
              return [...prevLeads, {
                id: `lead-${email.id}`,
                userId: session?.user?.id || 'unknown',
                emailId: email.id,
                status: ExtractionStatus.PARSED,
                data: result.data as any,
              }];
            }
          });

          // Mark email as read in Gmail (silently fail if read-only scope)
          // Note: In read-only mode, emails won't be marked as read in Gmail, but will be marked in UI
          try {
            const markedAsRead = await markEmailAsRead(email.id);
            // Update email's isRead status in state (even if Gmail marking failed)
            setEmails(prevEmails => {
              return prevEmails.map(e => {
                if (e.id === email.id) {
                  return { ...e, isRead: true };
                }
                return e;
              });
            });
            if (markedAsRead) {
              console.log(`✅ Email ${email.id} marked as read in Gmail`);
            } else {
              // Silently continue - read-only mode doesn't support marking as read in Gmail
              console.log(`📧 Email ${email.id} normalized (marked as read in UI only - read-only mode)`);
            }
          } catch (error) {
            // Silently handle errors - still mark as read in UI
            setEmails(prevEmails => {
              return prevEmails.map(e => {
                if (e.id === email.id) {
                  return { ...e, isRead: true };
                }
                return e;
              });
            });
            console.log(`📧 Email ${email.id} normalized (marked as read in UI only - read-only mode)`);
          }
        } else {
          console.error(`❌ Auto-normalization failed for email ${email.id}:`, result.error);
          
          // Update lead status to ERROR
          setLeads(prevLeads => {
            return prevLeads.map(lead => {
              if (lead.emailId === email.id) {
                return {
                  ...lead,
                  status: ExtractionStatus.ERROR,
                };
              }
              return lead;
            });
          });
        }
      } catch (error) {
        console.error(`❌ Error auto-normalizing email ${email.id}:`, error);
        
        // Update lead status to ERROR
        setLeads(prevLeads => {
          return prevLeads.map(lead => {
            if (lead.emailId === email.id) {
              return {
                ...lead,
                status: ExtractionStatus.ERROR,
              };
            }
            return lead;
          });
        });
      }

      // Progressive delay between emails to avoid rate limits
      // Start with 2 seconds, increase if processing many emails
      const delayMs = emailsToProcess.length > 5 ? 2000 : 1500;
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }

    console.log(`✅ Auto-normalization complete for ${emailsToProcess.length} email(s)`);
  };

  // Not logged in - show landing page
  if (!session) {
    return (
      <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
        <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 pt-32">
          <section className="relative overflow-hidden rounded-3xl border border-neutral-200 bg-white p-10 shadow-xl transition-colors dark:border-white/10 dark:bg-linear-to-br dark:from-black/90 dark:via-[#161616]/95 dark:to-[#101010]">
            <div className="absolute -right-24 top-1/2 h-64 w-64 -translate-y-1/2 rounded-full bg-[hsl(var(--primary))]/20 blur-3xl dark:bg-[hsl(var(--primary))]/10" />
            
            <div className="relative z-10 text-center">
              <h2 className="text-4xl font-bold text-neutral-900 sm:text-5xl dark:text-white mb-4">
                Extract Leads from Gmail
              </h2>
              <p className="text-lg text-neutral-600 dark:text-neutral-300 mb-8 max-w-2xl mx-auto">
                Connect your Gmail account and automatically extract Name and Mobile Number from email attachments (Excel, CSV, Word, PDF).
              </p>
              
              <Button
                onClick={handleGoogleSignIn}
                className="bg-primary text-white hover:bg-primary/90 px-8 py-6 text-lg font-semibold rounded-lg"
                size="lg"
              >
                <svg className="w-6 h-6 mr-3" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
                  <path fill="#FFC107" d="M43.611,20.083H42V20H24v8h11.303c-1.649,4.657-6.08,8-11.303,8c-6.627,0-12-5.373-12-12c0-6.627,5.373-12,12-12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C12.955,4,4,12.955,4,24c0,11.045,8.955,20,20,20c11.045,0,20-8.955,20-20C44,22.659,43.862,21.35,43.611,20.083z"/>
                  <path fill="#FF3D00" d="M6.306,14.691l6.571,4.819C14.655,15.108,18.961,12,24,12c3.059,0,5.842,1.154,7.961,3.039l5.657-5.657C34.046,6.053,29.268,4,24,4C16.318,4,9.656,8.337,6.306,14.691z"/>
                  <path fill="#4CAF50" d="M24,44c5.166,0,9.86-1.977,13.409-5.192l-6.19-5.238C29.211,35.091,26.715,36,24,36c-5.222,0-9.619-3.317-11.283-7.946l-6.522,5.025C9.505,39.556,16.227,44,24,44z"/>
                  <path fill="#1976D2" d="M43.611,20.083H42V20H24v8h11.303c-0.792,2.237-2.231,4.166-4.087,5.574l6.19,5.238C44.464,36.333,48,30.886,48,24C48,22.659,47.862,21.35,47.611,20.083z"/>
                </svg>
                Sign in with Google
              </Button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // Logged in - show dashboard
  const selectedEmail = selectedEmailId ? emails.find(e => e.id === selectedEmailId) ?? null : null;
  const selectedLead = selectedEmailId ? leads.find(l => l.emailId === selectedEmailId) ?? null : null;

  return (
    <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
      {/* Connection Status Bar */}
      <div className="bg-white/60 dark:bg-black/60 backdrop-blur-lg border-b border-white/10 dark:border-white/5 pt-20 pb-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              {gmailConnected ? (
                <Badge className="bg-green-500 text-white">
                  <CheckCircleIcon className="w-4 h-4 mr-1" />
                  Gmail Connected
                </Badge>
              ) : (
                <Button
                  onClick={handleConnectGmail}
                  disabled={isConnecting}
                  className="bg-primary text-white hover:bg-primary/90"
                  size="sm"
                >
                  <LinkIcon className={`w-4 h-4 mr-2 ${isConnecting ? 'animate-spin' : ''}`} />
                  {isConnecting ? 'Connecting...' : 'Connect Gmail'}
                </Button>
              )}
              
              {lastSyncTime && (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Last sync: {lastSyncTime.toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Navigation Tabs */}
        <div className="mb-6 border-b border-neutral-200 dark:border-neutral-700">
          <nav className="flex space-x-8">
            <button
              onClick={() => setActiveView('inbox')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                activeView === 'inbox'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-neutral-500 hover:text-neutral-700 hover:border-neutral-300 dark:text-neutral-400 dark:hover:text-neutral-300'
              }`}
            >
              Leads Inbox
            </button>
            <button
              onClick={() => setActiveView('sources')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                activeView === 'sources'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-neutral-500 hover:text-neutral-700 hover:border-neutral-300 dark:text-neutral-400 dark:hover:text-neutral-300'
              }`}
            >
              Mail Sources
            </button>
          </nav>
        </div>

        {/* Content */}
        {activeView === 'inbox' && (
          <LeadsInbox
            leads={leads}
            emails={emails}
            onSelectLead={handleSelectLead}
            onFetchEmails={handleFetchEmails}
            isFetching={isFetching}
            gmailConnected={gmailConnected}
            onRefreshGmailStatus={refreshGmailStatus}
            lastSyncTime={lastSyncTime}
            autoSyncEnabled={true}
          />
        )}

        {activeView === 'sources' && (
          <LeadMailSources onSendersUpdated={handleFetchEmails} />
        )}

        {/* Email Detail Split View */}
        {selectedEmail && (
          <EmailDetailSplitView
            email={selectedEmail}
            lead={selectedLead}
            onClose={() => setSelectedEmailId(null)}
            onUpdateLead={(updatedLead) => {
              setLeads(prev => prev.map(l => l.id === updatedLead.id ? updatedLead : l));
            }}
          />
        )}
      </main>
    </div>
  );
}

