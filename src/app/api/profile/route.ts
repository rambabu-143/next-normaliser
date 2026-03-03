import { NextRequest, NextResponse } from 'next/server';
import { AIParserService } from '@/lib/ai-parser';
import { ApiResponse, ProfileResponse } from '@/types';
import { normaliseProfile, heuristicProfileDetection } from '@/lib/profile-utils';

export async function POST(request: NextRequest) {
  try {
    const { preview_data } = await request.json();

    if (!preview_data || !Array.isArray(preview_data)) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'Invalid preview data provided'
      }, { status: 400 });
    }

    const aiParser = new AIParserService();

    // AI-first approach: Only use fallback if AI is explicitly unavailable (no API key)
    if (!aiParser.isAvailable()) {
      // No AI key configured - use heuristic fallback
      const heuristicProfile = heuristicProfileDetection(preview_data);
      const aiResponse = normaliseProfile(preview_data, heuristicProfile);
      return NextResponse.json<ApiResponse<ProfileResponse>>({
        success: true,
        data: aiResponse,
        message: 'Heuristic analysis (AI unavailable)'
      });
    }

    // AI is available - use it exclusively
    try {
      const aiProfile = await aiParser.callGPTProfile(preview_data);
      const aiResponse = normaliseProfile(preview_data, aiProfile);
      
      return NextResponse.json<ApiResponse<ProfileResponse>>({
        success: true,
        data: aiResponse,
        message: 'AI analysis completed successfully'
      });
    } catch (aiError) {
      // AI error occurred - return error instead of falling back
      return NextResponse.json<ApiResponse>({
        success: false,
        error: `AI analysis failed: ${aiError instanceof Error ? aiError.message : 'Unknown error'}`
      }, { status: 500 });
    }

  } catch (error) {
    console.error('Profile API error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: error instanceof Error ? error.message : 'AI analysis failed'
    }, { status: 500 });
  }
}
