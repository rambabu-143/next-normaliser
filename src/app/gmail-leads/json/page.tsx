'use client'

import React, { useState, useEffect } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/services/gmail/supabaseClient';
import { gmailOAuth } from '@/services/gmail/gmailOAuthService';
import { fetchLatestEmails } from '@/services/gmail/gmailService';
import { Email } from '@/types/gmail';
import { extractLeadsFromAttachment, ExtractedLead } from '@/services/gmail/attachmentParser';
import { MailIcon, RefreshCwIcon, CheckCircleIcon, AlertTriangleIcon } from '@/components/gmail/Icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export default function LeadsJsonPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [latestEmail, setLatestEmail] = useState<Email | null>(null);
  const [extractedJson, setExtractedJson] = useState<ExtractedLead[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Check authentication
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        checkGmailAndLoadLatest();
      }
    });

    // Check Gmail connection
    const checkGmailConnection = async () => {
      await gmailOAuth.loadTokenFromStorage();
      const isConnected = gmailOAuth.isConnected();
      setGmailConnected(isConnected);
    };

    if (session) {
      checkGmailConnection();
      checkGmailAndLoadLatest();
    }

    // Auto-refresh every 5 minutes
    const interval = setInterval(() => {
      if (session && gmailConnected) {
        checkGmailAndLoadLatest();
      }
    }, 5 * 60 * 1000);

    return () => {
      subscription.unsubscribe();
      clearInterval(interval);
    };
  }, [session, gmailConnected]);

  const checkGmailAndLoadLatest = async () => {
    if (!gmailConnected) {
      await gmailOAuth.loadTokenFromStorage();
      const isConnected = gmailOAuth.isConnected();
      setGmailConnected(isConnected);
      if (!isConnected) return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const emails = await fetchLatestEmails();
      
      if (emails.length > 0) {
        // Get the latest email (first one from the list)
        const latest = emails[0];
        setLatestEmail(latest);
        
        // Extract JSON from attachments
        if (latest.attachments && latest.attachments.length > 0) {
          await extractJsonFromEmail(latest);
        } else {
          setExtractedJson([]);
        }
      } else {
        setLatestEmail(null);
        setExtractedJson([]);
      }
      
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('Error fetching latest email:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch emails');
    } finally {
      setIsLoading(false);
    }
  };

  const extractJsonFromEmail = async (email: Email) => {
    if (!email.attachments || email.attachments.length === 0) {
      setExtractedJson([]);
      return;
    }

    setIsExtracting(true);
    const allLeads: ExtractedLead[] = [];

    try {
      for (const attachment of email.attachments) {
        try {
          const leads = await extractLeadsFromAttachment(attachment);
          allLeads.push(...leads);
        } catch (error) {
          console.error(`Failed to extract from ${attachment.name}:`, error);
        }
      }

      setExtractedJson(allLeads);
    } catch (error) {
      console.error('Error extracting JSON:', error);
      setError('Failed to extract JSON from attachments');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleManualRefresh = async () => {
    await checkGmailAndLoadLatest();
  };

  const handleExportJson = () => {
    const jsonStr = JSON.stringify(extractedJson, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leads_${latestEmail?.id || 'latest'}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyJson = () => {
    const jsonStr = JSON.stringify(extractedJson, null, 2);
    navigator.clipboard.writeText(jsonStr);
    alert('JSON copied to clipboard!');
  };

  // Not logged in - show landing page
  if (!session) {
    return (
      <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
        <main className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="text-gray-600 dark:text-gray-400 mb-4">Please sign in to view leads JSON</p>
            <Button onClick={() => window.location.href = '/gmail-leads'} className="bg-primary text-white hover:bg-primary/90">
              Go to Sign In
            </Button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
      {/* Status Bar */}
      <div className="bg-white/60 dark:bg-black/60 backdrop-blur-lg border-b border-white/10 dark:border-white/5 pt-20 pb-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4">
              {gmailConnected ? (
                <Badge className="bg-green-500 text-white">
                  <CheckCircleIcon className="w-4 h-4 mr-1" />
                  Gmail Connected
                </Badge>
              ) : (
                <Badge className="bg-yellow-500 text-white">
                  <AlertTriangleIcon className="w-4 h-4 mr-1" />
                  Gmail Not Connected
                </Badge>
              )}
              
              {lastSyncTime && (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Last sync: {lastSyncTime.toLocaleTimeString()}
                </span>
              )}
            </div>
            
            <Button
              onClick={handleManualRefresh}
              disabled={isLoading}
              variant="outline"
              size="sm"
              className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
            >
              <RefreshCwIcon className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
              {isLoading ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Latest Email Section - Top */}
        <div className="mb-6 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Latest Email</h2>
            {latestEmail && (
              <Badge className="bg-blue-500 text-white">
                {new Date(latestEmail.receivedAt).toLocaleString()}
              </Badge>
            )}
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
              <span className="ml-3 text-gray-600 dark:text-gray-400">Loading latest email...</span>
            </div>
          ) : latestEmail ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-gray-500 dark:text-gray-400">From</label>
                  <p className="text-base text-gray-900 dark:text-white font-medium mt-1">{latestEmail.from}</p>
                </div>

                <div>
                  <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Received At</label>
                  <p className="text-base text-gray-900 dark:text-white mt-1">
                    {new Date(latestEmail.receivedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Subject</label>
                <p className="text-base text-gray-900 dark:text-white mt-1">{latestEmail.subject || '(No subject)'}</p>
              </div>

              {latestEmail.attachments && latestEmail.attachments.length > 0 && (
                <div>
                  <label className="text-sm font-medium text-gray-500 dark:text-gray-400">Attachments ({latestEmail.attachments.length})</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {latestEmail.attachments.map((attachment, index) => (
                      <Badge key={index} variant="outline" className="text-xs py-1 px-2">
                        {attachment.name} {attachment.size ? `(${(attachment.size / 1024).toFixed(2)} KB)` : ''}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="mt-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
                  <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-8">
              <MailIcon className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-500 dark:text-gray-400">
                No emails found. Make sure Gmail is connected and you have added allowed senders.
              </p>
            </div>
          )}
        </div>

        {/* Extracted JSON Box - Bottom */}
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg border-2 border-primary/20 dark:border-primary/30 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Extracted JSON</h2>
              {extractedJson.length > 0 && (
                <Badge className="bg-green-500 text-white text-lg px-3 py-1">
                  {extractedJson.length} {extractedJson.length === 1 ? 'Lead' : 'Leads'}
                </Badge>
              )}
            </div>
            {extractedJson.length > 0 && (
              <div className="flex items-center gap-2">
                <Button
                  onClick={handleCopyJson}
                  variant="outline"
                  size="sm"
                  className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
                >
                  Copy JSON
                </Button>
                <Button
                  onClick={handleExportJson}
                  className="bg-primary text-white hover:bg-primary/90"
                  size="sm"
                >
                  Export JSON
                </Button>
              </div>
            )}
          </div>

          {isExtracting ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
                <p className="text-gray-500 dark:text-gray-400">Extracting leads from attachments...</p>
              </div>
            </div>
          ) : extractedJson.length > 0 ? (
            <div className="space-y-4">
              {/* JSON Viewer */}
              <div className="bg-gray-900 rounded-lg p-4 overflow-x-auto border border-gray-700">
                <pre className="text-green-400 text-sm font-mono">
                  {JSON.stringify(extractedJson, null, 2)}
                </pre>
              </div>

              {/* Planning Box - Future Database Integration */}
              <div className="bg-linear-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border-2 border-blue-200 dark:border-blue-800 rounded-lg p-5">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-blue-500 rounded-lg">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-blue-900 dark:text-blue-200 mb-2">
                      Planning: Where to Send This JSON?
                    </h3>
                    <p className="text-sm text-blue-800 dark:text-blue-300 mb-3">
                      This extracted JSON data is ready for integration. You can plan where to send it:
                    </p>
                    <ul className="text-sm text-blue-700 dark:text-blue-400 space-y-1 list-disc list-inside">
                      <li>Save to database (Supabase/PostgreSQL)</li>
                      <li>Send to API endpoint</li>
                      <li>Upload to cloud storage</li>
                      <li>Trigger webhook</li>
                      <li>Integrate with CRM system</li>
                    </ul>
                    <p className="text-xs text-blue-600 dark:text-blue-500 mt-3 italic">
                      This JSON will automatically update when a new email arrives.
                    </p>
                  </div>
                </div>
              </div>

              {/* Table View */}
              <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
                <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-3">Table View</h3>
                <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
                  <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-700">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                          Name
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                          Mobile Number
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                      {extractedJson.map((lead, index) => (
                        <tr key={index} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                          <td className="px-6 py-4 text-sm font-medium text-gray-900 dark:text-white">
                            {lead.Name || <span className="text-gray-400">-</span>}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                            {lead['Mobile Number'] || <span className="text-gray-400">-</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : latestEmail ? (
            <div className="text-center py-12">
              <div className="mb-4">
                <svg className="w-16 h-16 text-gray-400 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <p className="text-gray-500 dark:text-gray-400 mb-2">
                {latestEmail.attachments && latestEmail.attachments.length > 0
                  ? isExtracting 
                    ? 'Extracting leads...' 
                    : 'No leads extracted yet. Processing attachments...'
                  : 'No attachments found in this email.'}
              </p>
              {latestEmail.attachments && latestEmail.attachments.length > 0 && !isExtracting && (
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
                  Make sure attachments contain Name and Phone Number columns
                </p>
              )}
            </div>
          ) : (
            <div className="text-center py-12">
              <MailIcon className="w-16 h-16 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-500 dark:text-gray-400">
                No email selected. Click Refresh to load the latest email.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

