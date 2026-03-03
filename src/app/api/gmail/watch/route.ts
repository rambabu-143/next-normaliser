import { NextRequest, NextResponse } from 'next/server';
import { gmailOAuth } from '@/services/gmail/gmailOAuthService';
import { supabase } from '@/services/gmail/supabaseClient';

/**
 * Start watching Gmail mailbox for new messages
 * This will create a push notification subscription via Google Cloud Pub/Sub
 * 
 * POST /api/gmail/watch
 * 
 * @returns {Promise<NextResponse>} Watch configuration with historyId and expiration
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Check Gmail authentication
    const hasValidToken = await gmailOAuth.refreshTokenIfNeeded();
    if (!hasValidToken) {
      return NextResponse.json({
        success: false,
        error: 'Gmail not connected. Please connect your Gmail account first.'
      }, { status: 401 });
    }

    const accessToken = gmailOAuth.getAccessToken();
    if (!accessToken) {
      return NextResponse.json({
        success: false,
        error: 'Gmail access token not available.'
      }, { status: 401 });
    }

    // 2. Get current user from Supabase
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({
        success: false,
        error: 'User not authenticated.'
      }, { status: 401 });
    }

    // 3. Get or create Pub/Sub topic (for now, we'll use a simple notification endpoint)
    // In production, you'd create a Cloud Pub/Sub topic and subscribe to it
    
    // Gmail Watch API request
    // Note: For push notifications, you need to:
    // 1. Set up a Google Cloud Pub/Sub topic
    // 2. Subscribe your webhook endpoint to the topic
    // 3. Use the topic name here in the watch request
    
    const watchResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/watch', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        topicName: `projects/${process.env.GCP_PROJECT_ID}/topics/gmail-notifications`,
        labelIds: ['INBOX'], // Watch only INBOX
      }),
    });

    if (!watchResponse.ok) {
      const error = await watchResponse.json();
      console.error('Gmail Watch API error:', error);
      
      // If we don't have Pub/Sub set up yet, provide helpful error
      if (error.error?.message?.includes('topicName')) {
        return NextResponse.json({
          success: false,
          error: 'Push notifications not configured. Please set up Google Cloud Pub/Sub topic.',
          setupRequired: true,
        }, { status: 400 });
      }
      
      throw new Error(error.error?.message || 'Failed to start watching mailbox');
    }

    const watchData = await watchResponse.json();
    
    // 4. Save watch state to database
    const expiresAt = new Date(parseInt(watchData.expiration, 10));
    
    // Store watch info in Supabase
    const { error: dbError } = await supabase
      .from('gmail_watch_state')
      .upsert({
        user_id: user.id,
        history_id: watchData.historyId,
        expires_at: expiresAt.toISOString(),
        topic_name: `projects/${process.env.GCP_PROJECT_ID}/topics/gmail-notifications`,
        label_ids: ['INBOX'],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

    if (dbError) {
      console.error('Failed to save watch state:', dbError);
      // Don't fail the request if DB save fails
    }

    return NextResponse.json({
      success: true,
      data: {
        historyId: watchData.historyId,
        expiration: watchData.expiration,
        expiresAt: expiresAt.toISOString(),
        message: 'Gmail mailbox is now being watched for new messages'
      }
    });

  } catch (error) {
    console.error('Error setting up Gmail watch:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to start watching mailbox'
    }, { status: 500 });
  }
}

/**
 * Stop watching Gmail mailbox
 * DELETE /api/gmail/watch
 */
export async function DELETE(request: NextRequest) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({
        success: false,
        error: 'User not authenticated.'
      }, { status: 401 });
    }

    // Clear watch state from database
    await supabase
      .from('gmail_watch_state')
      .delete()
      .eq('user_id', user.id);

    return NextResponse.json({
      success: true,
      data: { message: 'Gmail watch stopped' }
    });

  } catch (error) {
    console.error('Error stopping Gmail watch:', error);
    return NextResponse.json({
      success: false,
      error: 'Failed to stop watching mailbox'
    }, { status: 500 });
  }
}

/**
 * Get current watch status
 * GET /api/gmail/watch
 */
export async function GET(request: NextRequest) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({
        success: false,
        error: 'User not authenticated.'
      }, { status: 401 });
    }

    const { data: watchState } = await supabase
      .from('gmail_watch_state')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!watchState) {
      return NextResponse.json({
        success: true,
        data: { isWatching: false }
      });
    }

    // Check if watch is expired
    const isExpired = new Date(watchState.expires_at) < new Date();

    return NextResponse.json({
      success: true,
      data: {
        isWatching: !isExpired,
        historyId: watchState.history_id,
        expiresAt: watchState.expires_at,
        isExpired,
      }
    });

  } catch (error) {
    console.error('Error getting Gmail watch status:', error);
    return NextResponse.json({
      success: false,
      error: 'Failed to get watch status'
    }, { status: 500 });
  }
}

