'use client'

import React from 'react';
import { Lead, Email, ExtractionStatus } from '@/types/gmail';
import { RefreshCwIcon } from './Icons';
import { allowedSendersService, AllowedSender } from '@/services/gmail/allowedSendersService';

interface LeadsInboxProps {
  leads: Lead[];
  emails: Email[];
  onSelectLead: (lead: Lead) => void;
  onFetchEmails: () => void;
  isFetching: boolean;
  gmailConnected: boolean;
  onRefreshGmailStatus?: () => void;
  lastSyncTime?: Date | null;
  autoSyncEnabled?: boolean;
}

const getStatusChip = (status: ExtractionStatus, confidence: number) => {
  switch (status) {
    case ExtractionStatus.PARSED:
      return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">Parsed</span>;
    case ExtractionStatus.REVIEW:
      return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200">Review</span>;
    case ExtractionStatus.ERROR:
      return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200">Error</span>;
    case ExtractionStatus.PENDING:
      return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">Pending</span>;
    default:
      return null;
  }
};

const getConfidenceColor = (confidence: number) => {
  if (confidence > 0.9) return 'text-green-600 dark:text-green-400';
  if (confidence > 0.75) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
};

const LeadsInbox: React.FC<LeadsInboxProps> = ({ leads, emails, onSelectLead, onFetchEmails, isFetching, gmailConnected, onRefreshGmailStatus, lastSyncTime, autoSyncEnabled = true }) => {
  const [senderFilter, setSenderFilter] = React.useState<string>('');
  const [allowedSenders, setAllowedSenders] = React.useState<AllowedSender[]>([]);
  const [loadingSenders, setLoadingSenders] = React.useState(true);

  React.useEffect(() => {
    loadAllowedSenders();
  }, []);

  const loadAllowedSenders = async () => {
    setLoadingSenders(true);
    try {
      const senders = await allowedSendersService.getAllowedSenders();
      setAllowedSenders(senders);
    } catch (error) {
      console.error('Error loading allowed senders:', error);
    } finally {
      setLoadingSenders(false);
    }
  };

  const combinedData = leads
    .map(lead => {
      const email = emails.find(e => e.id === lead.emailId);
      return { lead, email };
    })
    .filter(item => {
      if (!item.email) return false;
      if (senderFilter && item.email.from !== senderFilter) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      // Sort by receivedAt descending (newest first)
      const dateA = new Date(a.email!.receivedAt).getTime();
      const dateB = new Date(b.email!.receivedAt).getTime();
      return dateB - dateA;
    });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Leads Inbox</h1>
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2">
            <div className={`w-2 h-2 rounded-full ${autoSyncEnabled ? 'bg-green-500' : 'bg-gray-400'}`}></div>
            <span className="text-sm text-gray-600 dark:text-gray-400">
              {autoSyncEnabled ? 'Auto-sync enabled' : 'Auto-sync disabled'}
            </span>
            {isFetching && (
              <div className="flex items-center text-sm text-blue-600 dark:text-blue-400">
                <RefreshCwIcon className="w-4 h-4 mr-1 animate-spin" />
                Syncing...
              </div>
            )}
          </div>
          
          {lastSyncTime && (
            <div className="text-xs text-gray-500 dark:text-gray-400">
              Last sync: {lastSyncTime.toLocaleTimeString()}
            </div>
          )}
          
          {gmailConnected && (
            <button
              onClick={onFetchEmails}
              disabled={isFetching}
              className="flex items-center px-3 py-2 bg-primary text-white rounded-md hover:bg-primary/90 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              title="Fetch emails from Gmail"
            >
              <RefreshCwIcon className={`w-4 h-4 mr-1 ${isFetching ? 'animate-spin' : ''}`} />
              {isFetching ? 'Fetching...' : 'Fetch Emails'}
            </button>
          )}
          
          {onRefreshGmailStatus && (
            <button
              onClick={onRefreshGmailStatus}
              className="flex items-center px-3 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 text-sm"
              title="Refresh Gmail connection status"
            >
              <RefreshCwIcon className="w-4 h-4 mr-1" />
              Refresh Status
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 max-w-xs">
          <label htmlFor="sender-filter" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Filter by Sender
          </label>
          <select
              id="sender-filter"
              name="sender-filter"
              onChange={(e) => setSenderFilter(e.target.value)}
              value={senderFilter}
              disabled={loadingSenders || allowedSenders.length === 0}
              className="mt-1 block w-full pl-3 pr-10 py-2 text-base border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
              <option value="">
                {loadingSenders ? 'Loading...' : allowedSenders.length === 0 ? 'No allowed senders' : 'All Senders'}
              </option>
              {allowedSenders.map(sender => (
                  <option key={sender.id} value={sender.email}>
                    {sender.label} ({sender.email})
                  </option>
              ))}
          </select>
          {allowedSenders.length === 0 && !loadingSenders && (
            <p className="mt-1 text-sm text-amber-600 dark:text-amber-400">
              No allowed senders configured. Go to Mail Sources to add senders.
            </p>
          )}
      </div>

      <div className="bg-white dark:bg-gray-800 shadow-md rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">From</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Subject</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Received At</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Status</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Confidence</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Lead Source</th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              {combinedData.map(({ lead, email }) => {
                const isRead = email!.isRead ?? false;
                return (
                  <tr 
                    key={lead.id} 
                    onClick={() => onSelectLead(lead)} 
                    className={`hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer ${!isRead ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {!isRead && (
                          <div className="w-2 h-2 rounded-full bg-blue-500" title="Unread - Not yet normalized"></div>
                        )}
                        <span className={`text-sm ${isRead ? 'font-normal text-gray-900 dark:text-white' : 'font-semibold text-gray-900 dark:text-white'}`}>
                          {email!.from}
                        </span>
                      </div>
                    </td>
                    <td className={`px-6 py-4 whitespace-nowrap text-sm max-w-xs truncate ${isRead ? 'text-gray-500 dark:text-gray-400' : 'font-medium text-gray-900 dark:text-white'}`}>
                      {email!.subject}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">{new Date(email!.receivedAt).toLocaleString()}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">{getStatusChip(lead.status, lead.data?.meta?.confidence ?? 0)}</td>
                    <td className={`px-6 py-4 whitespace-nowrap text-sm font-semibold ${getConfidenceColor(lead.data?.meta?.confidence ?? 0)}`}>
                      {lead.data?.meta?.confidence ? (lead.data.meta.confidence * 100).toFixed(0) + '%' : 'N/A'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">{lead.data?.meta?.lead_source || 'N/A'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {combinedData.length === 0 && (
             <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                <p>No emails found.</p>
                <p className="text-sm mt-1">Try syncing with your Gmail account or check your filters.</p>
             </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LeadsInbox;

