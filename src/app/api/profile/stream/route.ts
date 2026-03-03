import { NextRequest } from 'next/server';
import { AIParserService } from '@/lib/ai-parser';
import { ProgressStream } from '@/lib/progress-tracker';
import { normaliseProfile, heuristicProfileDetection } from '@/lib/profile-utils';

export async function POST(request: NextRequest) {
  const stream = new ProgressStream();
  
  // Create the response stream
  const responseStream = stream.createStream();
  
  // Start processing in background
  processProfileWithProgress(request, stream).catch(error => {
    console.error('Profile streaming error:', error);
    stream.sendError('Analysis failed: ' + error.message);
  });
  
  return new Response(responseStream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

async function processProfileWithProgress(request: NextRequest, stream: ProgressStream) {
  try {
    const body = await request.json();
    const preview_data = body.preview_data ?? body.rows2D;

    if (!preview_data || !Array.isArray(preview_data)) {
      stream.sendError('Invalid preview data provided');
      return;
    }

    const startTime = Date.now();
    const rowCount = preview_data.length;
    const columnCount = preview_data[0]?.length || 0;

    // AI-only progress tracking
    const totalUnits = 5; // AI processing steps only
    let doneUnits = 0;

    const sendProgress = (message: string, increment: number = 1) => {
      doneUnits = Math.min(totalUnits, doneUnits + increment);
      const progress = Math.min(99, Math.round((doneUnits / totalUnits) * 100));
      const elapsed = (Date.now() - startTime) / 1000;
      const eta = progress > 0 ? Math.max(0, (elapsed * (100 - progress)) / progress) : undefined;

      stream.sendUpdate({
        step: 'analysis',
        progress,
        message,
        estimatedTimeRemaining: eta,
        currentItem: doneUnits,
        totalItems: totalUnits,
      });
      return progress;
    };

    sendProgress('Preparing AI analysis...', 0);

    const aiParser = new AIParserService();
    
    // AI-first approach: Only use fallback if AI is explicitly unavailable (no API key)
    if (!aiParser.isAvailable()) {
      // No AI key configured - use heuristic fallback
      sendProgress('AI unavailable, using basic pattern matching...', 1);
      const heuristicProfile = heuristicProfileDetection(preview_data);
      const fallbackResult = normaliseProfile(preview_data, heuristicProfile);

      sendProgress('Processing heuristic results...', 1);
      sendProgress('Generating field map...', 1);
      sendProgress('Finalizing fallback results...', 1);

      stream.sendUpdate({
        step: 'complete',
        progress: 100,
        message: 'Basic analysis completed (AI unavailable)',
        estimatedTimeRemaining: 0,
        result: fallbackResult,
        meta: {
          usedFallback: true,
          reason: 'AI key not configured'
        }
      });
      
      stream.complete();
      return;
    }

    // AI is available - use it exclusively
    console.log('AI analysis starting...', { rowCount, columnCount });

    sendProgress('Sending data to AI for analysis...', 1);

    const aiStartTime = Date.now();
    const aiTimeout = 60000; // 60s timeout to match Responses API call
    const profilePromise = aiParser.callGPTProfile(preview_data);
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('AI request timed out')), aiTimeout)
    );

    // Progress updates during AI processing (GPT-5 Nano is fast)
    const progressInterval = setInterval(() => {
      const elapsed = (Date.now() - aiStartTime) / 1000;
      const currentProgress = Math.min(70, 20 + Math.round((elapsed / 60) * 50));
      stream.sendUpdate({
        step: 'analysis',
        progress: currentProgress,
        message: `AI analyzing structure... (${Math.round(elapsed)}s)`,
        estimatedTimeRemaining: Math.max(0, 60 - elapsed),
        currentItem: doneUnits,
        totalItems: totalUnits,
      });
    }, 1000); // Update every 1s for faster feedback

    try {
      const profile = await Promise.race([profilePromise, timeoutPromise]);
      clearInterval(progressInterval);

      const aiElapsed = (Date.now() - aiStartTime) / 1000;
      console.log(`AI response received in ${aiElapsed}s`);

      sendProgress('AI response received, processing results...', 1);
      const response = normaliseProfile(preview_data, profile as any);
      sendProgress('Validating field mappings...', 1);

      sendProgress('Finalizing results...', 1);

      const totalElapsed = (Date.now() - startTime) / 1000;
      console.log(`Total analysis time: ${totalElapsed}s`);
      
      stream.sendUpdate({
        step: 'complete',
        progress: 100,
        message: `AI analysis completed successfully (${totalElapsed.toFixed(1)}s)`,
        estimatedTimeRemaining: 0,
        result: response,
        meta: {
          elapsedSeconds: totalElapsed,
          aiDurationSeconds: aiElapsed,
          usedFallback: false
        }
      });
      
      stream.complete();
    } catch (aiError) {
      clearInterval(progressInterval);
      console.error('AI profiling error:', aiError);
      
      // AI error occurred - return error instead of falling back
      stream.sendError(`AI analysis failed: ${aiError instanceof Error ? aiError.message : 'Unknown error'}`);
    }

  } catch (error) {
    console.error('Profile API error:', error);
    stream.sendError('Internal server error');
  }
}
