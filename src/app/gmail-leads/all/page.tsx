'use client'

import React, { useState, useEffect } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/services/gmail/supabaseClient';
import { fetchLatestEmails } from '@/services/gmail/gmailService';
import { Email, Lead } from '@/types/gmail';
import { extractLeadsFromAttachment, ExtractedLead } from '@/services/gmail/attachmentParser';
import { MailIcon } from '@/components/gmail/Icons';
import { Button } from '@/components/ui/button';
import * as XLSX from 'xlsx';

interface EmailWithLeads {
  email: Email;
  leads: ExtractedLead[];
}

export default function AllLeadsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [emailsWithLeads, setEmailsWithLeads] = useState<EmailWithLeads[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        loadAllLeads();
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        loadAllLeads();
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadAllLeads = async () => {
    setIsLoading(true);
    try {
      const emails = await fetchLatestEmails();
      const emailsWithExtractedLeads: EmailWithLeads[] = [];

      for (const email of emails) {
        if (email.attachments && email.attachments.length > 0) {
          const allLeads: ExtractedLead[] = [];
          
          for (const attachment of email.attachments) {
            try {
              const leads = await extractLeadsFromAttachment(attachment);
              allLeads.push(...leads);
            } catch (error) {
              console.error(`Failed to extract from ${attachment.name}:`, error);
            }
          }

          if (allLeads.length > 0) {
            emailsWithExtractedLeads.push({ email, leads: allLeads });
          }
        }
      }

      setEmailsWithLeads(emailsWithExtractedLeads);
    } catch (error) {
      console.error('Error loading leads:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportAll = () => {
    const allLeads: ExtractedLead[] = [];
    emailsWithLeads.forEach(({ leads }) => {
      allLeads.push(...leads);
    });

    const ws = XLSX.utils.json_to_sheet(allLeads);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'All Leads');
    XLSX.writeFile(wb, 'all_leads.xlsx');
  };

  const handleExportJSON = () => {
    const allLeads: ExtractedLead[] = [];
    emailsWithLeads.forEach(({ leads }) => {
      allLeads.push(...leads);
    });

    const jsonStr = JSON.stringify(allLeads, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'all_leads.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center pt-32">
        <div className="text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">Please sign in to view leads</p>
          <Button onClick={() => window.location.href = '/gmail-leads'}>
            Go to Sign In
          </Button>
        </div>
      </div>
    );
  }

  const selectedEmail = selectedEmailId 
    ? emailsWithLeads.find(e => e.email.id === selectedEmailId) 
    : null;

  return (
    <div className="min-h-screen bg-linear-to-b from-[#f5f5f5] via-white to-white text-neutral-900 transition-colors dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black dark:text-white">
      {/* Action Bar */}
      <div className="bg-white/60 dark:bg-black/60 backdrop-blur-lg border-b border-white/10 dark:border-white/5 pt-20 pb-4">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <h1 className="text-lg font-semibold text-neutral-900 dark:text-white">All Extracted Leads</h1>
            <div className="flex items-center gap-4">
              {emailsWithLeads.length > 0 && (
                <>
                  <Button onClick={handleExportJSON} variant="outline" size="sm">
                    Export JSON
                  </Button>
                  <Button onClick={handleExportAll} className="bg-primary text-white hover:bg-primary/90" size="sm">
                    Export Excel
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          </div>
        ) : emailsWithLeads.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-500 dark:text-gray-400">No leads extracted yet.</p>
            <Button onClick={() => window.location.href = '/gmail-leads'} className="mt-4">
              Go to Inbox
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            {emailsWithLeads.map(({ email, leads }) => (
              <div
                key={email.id}
                className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-6 border border-gray-200 dark:border-gray-700"
              >
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{email.subject}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">From: {email.from}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      {new Date(email.receivedAt).toLocaleString()} • {leads.length} leads extracted
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedEmailId(selectedEmailId === email.id ? null : email.id)}
                    className="text-primary hover:text-primary/80 text-sm font-medium"
                  >
                    {selectedEmailId === email.id ? 'Hide' : 'View'} JSON
                  </button>
                </div>

                {selectedEmailId === email.id && (
                  <div className="mt-4 border-t border-gray-200 dark:border-gray-700 pt-4">
                    <div className="bg-gray-900 rounded-lg p-4 overflow-x-auto">
                      <pre className="text-green-400 text-sm">
                        {JSON.stringify(leads, null, 2)}
                      </pre>
                    </div>
                    
                    {/* Table View */}
                    <div className="mt-4 overflow-x-auto">
                      <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="bg-gray-50 dark:bg-gray-700">
                          <tr>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                              Name
                            </th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase">
                              Mobile Number
                            </th>
                          </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                          {leads.map((lead, index) => (
                            <tr key={index}>
                              <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                                {lead.Name || '-'}
                              </td>
                              <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                                {lead['Mobile Number'] || '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

