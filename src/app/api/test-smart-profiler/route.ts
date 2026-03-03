import { NextRequest, NextResponse } from 'next/server';
import { runSmartProfilerDemo, testSpecificScenarios } from '@/lib/smart-profiler-demo';
import { ApiResponse } from '@/types';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const testType = searchParams.get('type') || 'demo';
    
    let result: any;
    
    if (testType === 'demo') {
      // Run the demo (this will log to console)
      runSmartProfilerDemo();
      result = { message: 'Demo completed - check console for output' };
    } else if (testType === 'scenarios') {
      // Run specific scenario tests
      testSpecificScenarios();
      result = { message: 'Scenario tests completed - check console for output' };
    } else {
      result = { message: 'Invalid test type. Use ?type=demo or ?type=scenarios' };
    }
    
    return NextResponse.json<ApiResponse>({
      success: true,
      data: result
    });
    
  } catch (error) {
    console.error('Smart profiler test error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: 'Test failed'
    }, { status: 500 });
  }
}
