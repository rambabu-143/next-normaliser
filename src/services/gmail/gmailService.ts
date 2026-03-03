import { Email } from '@/types/gmail';
import { gmailOAuth } from './gmailOAuthService';
import { allowedSendersService } from './allowedSendersService';

// Helper function to decode Base64 URL-safe strings
function base64UrlDecode(str: string) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) {
    str += '=';
  }
  try {
    return atob(str);
  } catch (e) {
    console.error("Failed to decode base64 string:", str, e);
    return "";
  }
}

// Function to find the plain text or HTML part of an email's payload
function getEmailBody(payload: any): string {
    if (payload.body.data) {
        return base64UrlDecode(payload.body.data);
    }
    
    if (payload.parts) {
        let body = '';
        // Prefer text/html over text/plain
        const htmlPart = payload.parts.find((part: any) => part.mimeType === 'text/html');
        if (htmlPart && htmlPart.body.data) {
            return base64UrlDecode(htmlPart.body.data);
        }

        const textPart = payload.parts.find((part: any) => part.mimeType === 'text/plain');
        if (textPart && textPart.body.data) {
            body = base64UrlDecode(textPart.body.data);
        } else if (payload.parts[0]?.parts) {
            // Handle nested parts
            const nestedTextPart = payload.parts[0].parts.find((part: any) => part.mimeType === 'text/plain');
            if (nestedTextPart && nestedTextPart.body.data) {
                body = base64UrlDecode(nestedTextPart.body.data);
            }
        }
        return body;
    }
    return '';
}

// Function to extract attachments from email payload
function extractAttachments(payload: any): any[] {
    const attachments: any[] = [];
    
    function processParts(parts: any[]) {
        if (!parts) return;
        
        for (const part of parts) {
            // Check if this part is an attachment
            if (part.filename && part.body && part.body.attachmentId) {
                console.log(`Found attachment: ${part.filename} (${part.mimeType})`);
                attachments.push({
                    id: part.body.attachmentId,
                    name: part.filename,
                    type: part.mimeType,
                    size: part.body.size || 0,
                    content: null, // Will be fetched separately if needed
                });
            }
            
            // Recursively process nested parts
            if (part.parts) {
                processParts(part.parts);
            }
        }
    }
    
    if (payload.parts) {
        processParts(payload.parts);
    }
    
    return attachments;
}

// Request queue to prevent concurrent/rapid requests
let isFetching = false;
let lastFetchTime = 0;
const MIN_FETCH_INTERVAL_MS = 2000; // Minimum 2 seconds between requests

// Store last fetched email date for incremental queries
const getLastFetchedDate = (): Date | null => {
  if (typeof window === 'undefined') return null;
  const stored = localStorage.getItem('gmail_last_fetched_date');
  return stored ? new Date(stored) : null;
};

const setLastFetchedDate = (date: Date): void => {
  if (typeof window === 'undefined') return;
  localStorage.setItem('gmail_last_fetched_date', date.toISOString());
};

export const fetchLatestEmails = async (isFirstTime: boolean = false): Promise<Email[]> => {
  // Prevent concurrent requests
  if (isFetching) {
    console.log('⏳ Email fetch already in progress, skipping duplicate request');
    throw new Error('Email fetch already in progress. Please wait for the current request to complete.');
  }

  // Rate limiting: prevent requests too close together
  const timeSinceLastFetch = Date.now() - lastFetchTime;
  if (timeSinceLastFetch < MIN_FETCH_INTERVAL_MS) {
    const waitTime = Math.ceil((MIN_FETCH_INTERVAL_MS - timeSinceLastFetch) / 1000);
    console.log(`⏳ Rate limiting: Please wait ${waitTime} seconds before fetching again`);
    throw new Error(`Please wait ${waitTime} seconds before fetching emails again to avoid rate limits.`);
  }

  isFetching = true;
  lastFetchTime = Date.now();

  try {
    // CRITICAL: Load token from storage first, then refresh if needed
    await gmailOAuth.loadTokenFromStorage();
    
    // Ensure we have a valid Gmail token (refresh if expired)
    const hasValidToken = await gmailOAuth.refreshTokenIfNeeded();
    if (!hasValidToken) {
      throw new Error('Gmail not connected. Please connect your Gmail account first.');
    }

    let accessToken = gmailOAuth.getAccessToken();
    if (!accessToken) {
      throw new Error('Gmail access token not available.');
    }
    
    console.log('✅ Using access token:', accessToken.substring(0, 20) + '...');

    // Get allowed senders and build Gmail search query
    const searchQuery = await allowedSendersService.getGmailSearchQuery();
    if (!searchQuery) {
      console.warn('⚠️ No allowed senders configured. Please add allowed senders in Mail Sources.');
      console.warn('⚠️ Go to "Mail Sources" tab to add email addresses that should be monitored.');
      return [];
    }

    console.log('✅ Allowed senders query:', searchQuery);

    // Build query with incremental fetch support
    let finalQuery = searchQuery;
    let maxResults = 10; // Default for incremental
    
    if (isFirstTime) {
      // First time: fetch emails (Gmail will return only what exists, up to the limit)
      // Using a reasonable limit - Gmail returns only matching emails, not all 50
      console.log('🔄 First-time fetch: Loading emails from allowed senders...');
      console.log('ℹ️ Note: maxResults=50 is just a limit - Gmail will return only emails that match your query');
      maxResults = 50; // Limit - Gmail returns only matching emails (could be 2, 10, 50, etc.)
    } else {
      // Incremental: fetch only emails after last fetch date
      const lastFetchedDate = getLastFetchedDate();
      if (lastFetchedDate) {
        // Format date for Gmail query: after:YYYY/MM/DD
        const year = lastFetchedDate.getFullYear();
        const month = String(lastFetchedDate.getMonth() + 1).padStart(2, '0');
        const day = String(lastFetchedDate.getDate()).padStart(2, '0');
        const afterDate = `${year}/${month}/${day}`;
        finalQuery = `${searchQuery} after:${afterDate}`;
        console.log(`🔄 Incremental fetch: Loading NEW emails after ${afterDate}...`);
      } else {
        console.log('🔄 No previous fetch date found, fetching latest 10 emails...');
      }
    }

    console.log('Gmail search query:', finalQuery);
    
    // 1. Fetch the list of message IDs with search query
    const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=${encodeURIComponent(finalQuery)}`;
    const listResponse = await fetch(listUrl, {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });
    
    if (!listResponse.ok) {
        // Don't parse JSON for 401 errors - we'll handle it specially
        let errorData: any = { error: { message: `HTTP ${listResponse.status}: ${listResponse.statusText}` } };
        if (listResponse.status !== 401) {
          try {
            errorData = await listResponse.json();
          } catch (e) {
            // Keep default errorData
          }
        }
        
        // Only log non-401 errors here (401 will be handled below)
        if (listResponse.status !== 401) {
          console.error('Gmail API error:', errorData);
        }
        
        // Provide specific error messages based on status code
        if (listResponse.status === 401) {
          // Token might be revoked or invalid - force refresh even if not expired
          console.log('🔄 401 Unauthorized - token may be revoked, forcing refresh...');
          try {
            // Force refresh (bypasses expiration check)
            const refreshed = await gmailOAuth.refreshTokenIfNeeded(true);
            if (refreshed) {
              // Retry the request with new token
              const newAccessToken = gmailOAuth.getAccessToken();
              if (newAccessToken) {
                console.log('✅ Token refreshed, retrying Gmail API request...');
                const retryResponse = await fetch(listUrl, {
                  headers: {
                    'Authorization': `Bearer ${newAccessToken}`
                  }
                });
                if (retryResponse.ok) {
                  // Success - parse messages and continue with normal flow
                  const retryData = await retryResponse.json();
                  const retryMessages = retryData.messages || [];
                  if (!retryMessages || retryMessages.length === 0) {
                    console.log(`ℹ️ No emails found matching query: ${finalQuery}`);
                    return [];
                  }
                  console.log(`📬 Found ${retryMessages.length} email(s) matching query (after token refresh)`);
                  // Update accessToken for subsequent requests
                  accessToken = newAccessToken;
                  // Mark that we've already parsed messages, so skip the normal json() call below
                  (listResponse as any)._messagesAlreadyParsed = true;
                  // Store retry messages to use below
                  (listResponse as any)._parsedMessages = retryMessages;
                } else {
                  // Retry also failed - token is definitely invalid
                  console.error('❌ Retry with refreshed token also failed:', retryResponse.status);
                  await gmailOAuth.disconnectGmail();
                  throw new Error('Gmail authentication expired or revoked. Please reconnect your Gmail account.');
                }
              } else {
                await gmailOAuth.disconnectGmail();
                throw new Error('Gmail authentication expired or revoked. Please reconnect your Gmail account.');
              }
            } else {
              // Refresh failed - token is invalid
              await gmailOAuth.disconnectGmail();
              throw new Error('Gmail authentication expired or revoked. Please reconnect your Gmail account.');
            }
          } catch (refreshError: any) {
            console.error('❌ Token refresh failed on 401:', refreshError);
            // If error message already says to reconnect, throw it as-is
            if (refreshError.message?.includes('reconnect')) {
              throw refreshError;
            }
            // Otherwise, clear token and throw reconnect error
            await gmailOAuth.disconnectGmail();
            throw new Error('Gmail authentication expired or revoked. Please reconnect your Gmail account.');
          }
          
          // If we get here, retry succeeded - continue with normal flow
          // (messages will be fetched below, but we need to get them from the retry response)
          // Actually, we already handled it above, so we should return early or continue
        }
        if (listResponse.status === 403) {
          throw new Error(`Gmail permissions denied: ${errorData.error?.message || 'Check your Gmail API scopes'}`);
        }
        if (listResponse.status === 400) {
          throw new Error(`Gmail API bad request: ${errorData.error?.message || 'Invalid request parameters'}`);
        }
        if (listResponse.status === 429) {
          // Rate limiting - parse retry time from error response
          let retryMessage = '60 seconds';
          let retrySeconds = 60;
          try {
            if (errorData.error?.message) {
              // Extract retry time from message like "Retry after 2025-11-11T05:45:25.136Z"
              const retryMatch = errorData.error.message.match(/Retry after (.+)/i);
              if (retryMatch) {
                const retryTime = new Date(retryMatch[1]);
                const now = new Date();
                retrySeconds = Math.ceil((retryTime.getTime() - now.getTime()) / 1000);
                if (retrySeconds > 0) {
                  retryMessage = `${retrySeconds} seconds (until ${retryTime.toLocaleTimeString()})`;
                }
              }
            }
            // Also check Retry-After header
            const retryAfterHeader = listResponse.headers.get('Retry-After');
            if (retryAfterHeader) {
              retrySeconds = parseInt(retryAfterHeader, 10);
              retryMessage = `${retrySeconds} seconds`;
            }
          } catch (e) {
            // Fallback to default
          }
          
          // Store retry time in localStorage so we can check it later
          if (typeof window !== 'undefined') {
            const retryUntil = Date.now() + (retrySeconds * 1000);
            localStorage.setItem('gmail_rate_limit_until', retryUntil.toString());
            console.warn(`⏳ Rate limit hit - will retry after ${retryMessage}`);
          }
          
          throw new Error(`Gmail API rate limit exceeded. Please wait ${retryMessage} before trying again. Too many requests are being made too quickly.`);
        }
        
        throw new Error(`Failed to fetch email list (${listResponse.status}): ${errorData.error?.message || 'Unknown error'}`);
    }

    // Parse messages (skip if we already have them from retry)
    let messages: any[] = [];
    if ((listResponse as any)._messagesAlreadyParsed) {
      messages = (listResponse as any)._parsedMessages || [];
    } else {
      const listData = await listResponse.json();
      messages = listData.messages || [];
    }
    if (!messages || messages.length === 0) {
        console.log(`ℹ️ No emails found matching query: ${finalQuery}`);
        console.log(`ℹ️ This could mean:`);
        console.log(`   - No emails from allowed senders exist in your inbox`);
        console.log(`   - All matching emails have already been fetched (incremental mode)`);
        console.log(`   - The search query is too restrictive`);
        return [];
    }
    
    console.log(`📬 Found ${messages.length} email(s) matching query`);
    
    // 2. Fetch the full content for each message ID (with rate limiting)
    // Process in batches to avoid overwhelming Gmail API
    const BATCH_SIZE = 10; // Process 10 emails at a time
    const BATCH_DELAY_MS = 500; // 500ms delay between batches
    
    const emailPromises: Promise<any>[] = [];
    
    for (let i = 0; i < messages.length; i += BATCH_SIZE) {
      const batch = messages.slice(i, i + BATCH_SIZE);
      
      const batchPromises = batch.map(async (message: { id: string }, index: number) => {
        // Small delay within batch to spread out requests
        if (index > 0) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        
      const messageResponse = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      });
      if (!messageResponse.ok) {
        console.error(`Failed to fetch email with ID: ${message.id}`);
        return null;
      }
      const emailData = await messageResponse.json();
      
        // Fetch attachment content for each attachment (with rate limiting)
      if (emailData.payload && emailData.payload.parts) {
        const attachmentPromises: Promise<any>[] = [];
        const processParts = (parts: any[]) => {
          for (const part of parts) {
            if (part.filename && part.body && part.body.attachmentId) {
              attachmentPromises.push(
                fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}/attachments/${part.body.attachmentId}`, {
                  headers: {
                    'Authorization': `Bearer ${accessToken}`
                  }
                }).then(async (attResponse) => {
                  if (attResponse.ok) {
                    const attData = await attResponse.json();
                    return {
                      id: part.body.attachmentId,
                      name: part.filename,
                      type: part.mimeType,
                      size: part.body.size || 0,
                      content: attData.data, // Base64 encoded content
                    };
                  }
                  return null;
                }).catch(err => {
                  console.error(`Failed to fetch attachment ${part.filename}:`, err);
                  return null;
                })
              );
            }
            if (part.parts) {
              processParts(part.parts);
            }
          }
        };
        
        processParts(emailData.payload.parts);
        
          // Wait for all attachment content to be fetched (with small delay between attachment fetches)
        const attachmentContents = await Promise.all(attachmentPromises);
        const validAttachments = attachmentContents.filter(att => att !== null);
        
        // Add attachment content to the email data
        if (validAttachments.length > 0) {
          console.log(`Fetched ${validAttachments.length} attachments for email ${message.id}`);
          emailData._attachments = validAttachments;
        }
      }
      
      return emailData;
    });
      
      emailPromises.push(...batchPromises);
      
      // Wait for batch to complete before starting next batch (unless it's the last batch)
      if (i + BATCH_SIZE < messages.length) {
        await Promise.all(batchPromises);
        await new Promise(resolve => setTimeout(resolve, BATCH_DELAY_MS));
      }
    }

    const fullEmails = await Promise.all(emailPromises);

    // 3. Parse the email content and map it to our Email type
    const parsedEmails: Email[] = [];
    
    for (const emailData of fullEmails.filter(Boolean)) {
        const headers = emailData.payload.headers;
        const fromHeader = headers.find((h: any) => h.name === 'From');
        const subjectHeader = headers.find((h: any) => h.name === 'Subject');
        const dateHeader = headers.find((h: any) => h.name === 'Date');

        const fromEmail = fromHeader ? fromHeader.value : 'Unknown Sender';
        
        // Extract just the email address from the "Name <email@domain.com>" format
        const extractEmailAddress = (emailString: string): string => {
          // Match email pattern in "Name <email@domain.com>" format
          const emailMatch = emailString.match(/<([^>]+)>/);
          if (emailMatch) {
            return emailMatch[1].toLowerCase().trim();
          }
          // If no angle brackets, return the string as-is (already an email)
          return emailString.toLowerCase().trim();
        };
        
        const cleanEmail = extractEmailAddress(fromEmail);
        console.log(`Processing email from: "${fromEmail}" -> extracted: "${cleanEmail}"`);
        
        // Double-check: ensure this email is from an allowed sender
        const isAllowed = await allowedSendersService.isEmailAllowed(cleanEmail);
        if (!isAllowed) {
            console.log(`Skipping email from non-allowed sender: ${cleanEmail} (original: ${fromEmail})`);
            continue;
        }
        
        console.log(`Email allowed from sender: ${cleanEmail}`);

        // Extract attachments from the email (use fetched content if available)
        const attachments = emailData._attachments || extractAttachments(emailData.payload);
        console.log(`Found ${attachments.length} attachments in email: ${emailData.id}`);

        // Check read status from emailData.labelIds (already fetched)
        const isRead = !emailData.labelIds?.includes('UNREAD');

        parsedEmails.push({
            id: emailData.id,
            userId: 'live-user', // This can be associated with the current user later
            from: fromEmail,
            subject: subjectHeader ? subjectHeader.value : 'No Subject',
            body: getEmailBody(emailData.payload),
            receivedAt: dateHeader ? new Date(dateHeader.value).toISOString() : new Date().toISOString(),
            attachments: attachments,
            isRead: isRead, // Set read status from labelIds
        });
    }

    console.log(`✅ Fetched ${parsedEmails.length} emails from allowed senders`);
    
    // Sort emails by receivedAt descending (newest first)
    parsedEmails.sort((a, b) => {
      const dateA = new Date(a.receivedAt).getTime();
      const dateB = new Date(b.receivedAt).getTime();
      return dateB - dateA; // Descending order (newest first)
    });
    
    // Update last fetched date to the most recent email's date
    if (parsedEmails.length > 0) {
      const mostRecentDate = parsedEmails.reduce((latest, email) => {
        const emailDate = new Date(email.receivedAt);
        return emailDate > latest ? emailDate : latest;
      }, new Date(parsedEmails[0].receivedAt));
      setLastFetchedDate(mostRecentDate);
      console.log(`📅 Updated last fetched date: ${mostRecentDate.toISOString()}`);
    }
    
    return parsedEmails;

  } catch (error) {
    // Reset fetching flag on error
    isFetching = false;
    console.error("Error fetching Gmail messages:", error);
    
    // Provide more specific error messages
    if (error instanceof Error) {
      // If it's already a specific error (like "Gmail not connected"), throw it as-is
      if (error.message.includes('Gmail not connected') || 
          error.message.includes('access token') ||
          error.message.includes('Failed to fetch email list')) {
        throw error;
      }
      
      // Check for common Gmail API errors
      if (error.message.includes('401') || error.message.includes('Unauthorized')) {
        throw new Error('Gmail authentication expired. Please reconnect your Gmail account.');
      }
      
      if (error.message.includes('403') || error.message.includes('Forbidden')) {
        throw new Error('Gmail permissions denied. Please check your Gmail API permissions and reconnect.');
      }
      
      if (error.message.includes('400') || error.message.includes('Bad Request')) {
        throw new Error(`Gmail API error: ${error.message}`);
      }
    }
    
    // Generic fallback error
    throw new Error(`Could not fetch emails: ${error instanceof Error ? error.message : 'Unknown error'}. You may need to sign out and sign back in to refresh your permissions.`);
  } finally {
    // Always reset fetching flag
    isFetching = false;
  }
};

/**
 * Mark an email as read by removing the UNREAD label
 * @param emailId Gmail message ID
 * @returns true if successful, false otherwise
 */
export const markEmailAsRead = async (emailId: string): Promise<boolean> => {
  try {
    // Load token first
    await gmailOAuth.loadTokenFromStorage();
    
    const hasValidToken = await gmailOAuth.refreshTokenIfNeeded();
    if (!hasValidToken) {
      console.error('Gmail not connected, cannot mark email as read');
      return false;
    }

    let accessToken = gmailOAuth.getAccessToken();
    if (!accessToken) {
      console.error('Gmail access token not available');
      return false;
    }

    // Remove UNREAD label to mark as read
    const modifyResponse = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${emailId}/modify`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          removeLabelIds: ['UNREAD'],
        }),
      }
    );

    if (!modifyResponse.ok) {
      // Handle 401 by refreshing token and retrying
      if (modifyResponse.status === 401) {
        console.log('🔄 401 on markEmailAsRead - refreshing token...');
        const refreshed = await gmailOAuth.refreshTokenIfNeeded(true);
        if (refreshed) {
          const newAccessToken = gmailOAuth.getAccessToken();
          if (newAccessToken) {
            // Retry with new token
            const retryResponse = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${emailId}/modify`,
              {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${newAccessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  removeLabelIds: ['UNREAD'],
                }),
              }
            );
            if (retryResponse.ok) {
              console.log(`✅ Email ${emailId} marked as read (after token refresh)`);
              return true;
            } else {
              // Retry also failed
              const retryErrorText = await retryResponse.text().catch(() => 'Unable to read error response');
              console.error(`❌ Failed to mark email as read after token refresh: HTTP ${retryResponse.status} ${retryResponse.statusText}`, retryErrorText);
              return false;
            }
          }
        }
        // Token refresh failed
        console.error('❌ Failed to refresh token for markEmailAsRead');
        return false;
      }
      
      // Handle other error statuses
      let errorMessage = `HTTP ${modifyResponse.status}: ${modifyResponse.statusText}`;
      let isScopeError = false;
      
      try {
        const errorText = await modifyResponse.text();
        if (errorText) {
          try {
            const errorJson = JSON.parse(errorText);
            errorMessage = errorJson.error?.message || errorJson.message || errorText;
            
            // Check for insufficient scopes error - fail silently (read-only mode)
            if (errorMessage.includes('insufficient authentication scopes') || errorMessage.includes('insufficient_scope')) {
              isScopeError = true;
              // Silently fail - read-only mode doesn't support marking emails as read
              // The email will still be marked as read in the UI, but not in Gmail
              return false;
            }
          } catch {
            errorMessage = errorText || errorMessage;
          }
        }
      } catch (parseError) {
        // If we can't parse the error, use the status message
        console.warn('Could not parse error response:', parseError);
      }
      
      // Only log errors if it's not a scope issue (scope errors are handled silently)
      if (!isScopeError) {
        console.error(`❌ Failed to mark email as read (${emailId}):`, errorMessage);
      }
      return false;
    }

    console.log(`✅ Email ${emailId} marked as read`);
    return true;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorDetails = error instanceof Error ? error.stack : undefined;
    console.error(`❌ Error marking email as read (${emailId}):`, errorMessage, errorDetails ? `\n${errorDetails}` : '');
    return false;
  }
};

