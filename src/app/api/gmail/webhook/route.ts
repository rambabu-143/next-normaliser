import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/services/gmail/supabaseClient';

/**
 * Google Cloud Pub/Sub webhook endpoint for Gmail push notifications
 * 
 * This endpoint receives push notifications from Gmail when new messages arrive
 * The notification includes a historyId that we can use to fetch new messages
 * 
 * POST /api/gmail/webhook
 * 
 * @returns {Promise<NextResponse>} HTTP 200 if processed successfully
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Verify this is a valid Pub/Sub message
    const body = await request.json();
    
    // Pub/Sub sends messages wrapped in a specific structure
    if (!body.message || !body.message.data) {
      console.error('Invalid Pub/Sub message format');
      return NextResponse.json({
        error: 'Invalid message format'
      }, { status: 400 });
    }

    // 2. Decode the base64-encoded message data
    const messageData = JSON.parse(
      Buffer.from(body.message.data, 'base64').toString('utf-8')
    );

    console.log('Received Gmail push notification:', messageData);

    // 3. Extract email address from the notification
    // Gmail push notifications include the user's email address
    const emailAddress = messageData.emailAddress;
    const historyId = messageData.historyId;

    if (!emailAddress || !historyId) {
      console.error('Missing emailAddress or historyId in notification');
      return NextResponse.json({
        error: 'Missing required fields'
      }, { status: 400 });
    }

    // 4. Look up user by email address in Supabase
    const { data: users } = await supabase.auth.admin.listUsers();
    const user = users?.users.find(u => u.email === emailAddress);

    if (!user) {
      console.log(`No user found for email: ${emailAddress}`);
      return NextResponse.json({
        error: 'User not found'
      }, { status: 404 });
    }

    // 5. Update the user's watch state with new historyId
    const { error: updateError } = await supabase
      .from('gmail_watch_state')
      .update({
        last_notification_history_id: historyId,
        last_notification_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);

    if (updateError) {
      console.error('Failed to update watch state:', updateError);
      // Don't fail - we'll still return 200 to avoid retries
    }

    // 6. Trigger a fetch for this user's new messages
    // We could use Supabase realtime to notify the frontend,
    // or store a job in the database to be processed
    const { error: jobError } = await supabase
      .from('gmail_fetch_jobs')
      .insert({
        user_id: user.id,
        history_id: historyId,
        status: 'pending',
        created_at: new Date().toISOString(),
      });

    if (jobError) {
      console.error('Failed to create fetch job:', jobError);
      // Don't fail - we'll still return 200 to avoid retries
    }

    console.log(`✅ Gmail push notification processed for ${emailAddress}, historyId: ${historyId}`);

    // 7. Return 200 to acknowledge we received the notification
    return NextResponse.json({
      success: true,
      message: 'Notification received and queued for processing'
    });

  } catch (error) {
    console.error('Error processing Gmail webhook:', error);
    
    // Still return 200 to avoid Pub/Sub retries
    // We should handle errors gracefully and not cause message redelivery
    return NextResponse.json({
      success: false,
      error: 'Error processing notification'
    });
  }
}

/**
 * Handle Pub/Sub verification requests
 * Google Cloud Pub/Sub sends a verification request when you first set up the subscription
 * 
 * GET /api/gmail/webhook
 */
export async function GET(request: NextRequest) {
  try {
    const challenge = request.nextUrl.searchParams.get('challenge');
    
    if (!challenge) {
      return NextResponse.json({
        error: 'Missing challenge parameter'
      }, { status: 400 });
    }

    console.log('Pub/Sub verification challenge received:', challenge);

    // Return the challenge to verify endpoint ownership
    return new NextResponse(challenge, {
      headers: {
        'Content-Type': 'text/plain',
      },
    });

  } catch (error) {
    console.error('Error handling Pub/Sub verification:', error);
    return NextResponse.json({
      error: 'Verification failed'
    }, { status: 500 });
  }
}

