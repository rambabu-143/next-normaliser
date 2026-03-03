import { NextRequest, NextResponse } from 'next/server';
import { vehicleMasterProcessor } from '@/lib/vehicle-master-processor';
import { ApiResponse, NormalizedRow, MasterDataComparisonResult } from '@/types';

export async function POST(request: NextRequest) {
  try {
    const { normalized_data } = await request.json();

    if (!normalized_data || !Array.isArray(normalized_data) || normalized_data.length === 0) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'No normalized data provided for master data comparison'
      }, { status: 400 });
    }

    console.log(`🔍 Starting master data comparison for ${normalized_data.length} rows`);

    const originalData = [...normalized_data];
    const normalizedData: NormalizedRow[] = [];
    const detailedResults: MasterDataComparisonResult['detailed_results'] = [];
    
    let makeMatches = 0;
    let modelMatches = 0;
    let noMatches = 0;
    let totalConfidence = 0;

    // Process each row
    for (let i = 0; i < originalData.length; i++) {
      const originalRow = originalData[i];
      const changesMade: string[] = [];
      
      // Normalize with master data
      const normalizedRow = await vehicleMasterProcessor.normalizeRow(originalRow);
      
      // Track changes and confidence
      const originalMake = originalRow['Make*'] || originalRow['Make'] || '';
      const originalModel = originalRow['Model*'] || originalRow['Model'] || '';
      const normalizedMake = normalizedRow['Make*'] || normalizedRow['Make'] || '';
      const normalizedModel = normalizedRow['Model*'] || normalizedRow['Model'] || '';
      
      // Calculate confidence using actual master data matching
      const makeMatchResult = await vehicleMasterProcessor.findClosestMake(originalMake);
      const modelMatchResult = await vehicleMasterProcessor.findBestModelMatch(originalModel, originalMake);
      
      const makeConfidence = makeMatchResult.confidence;
      const modelConfidence = modelMatchResult.confidence;
      const avgConfidence = (makeConfidence + modelConfidence) / 2;
      totalConfidence += avgConfidence;
      
      // Count matches based on confidence (not just changes)
      // A match is successful if confidence is high enough (>= 0.6 threshold)
      const MAKE_MATCH_THRESHOLD = 0.6;
      const MODEL_MATCH_THRESHOLD = 0.6;
      
      if (makeConfidence >= MAKE_MATCH_THRESHOLD && normalizedMake) {
        makeMatches++;
      }
      
      if (modelConfidence >= MODEL_MATCH_THRESHOLD && normalizedModel) {
        modelMatches++;
      }
      
      // Track actual changes (for detailed reporting)
      if (originalMake !== normalizedMake && normalizedMake) {
        changesMade.push(`Make: "${originalMake}" → "${normalizedMake}"`);
      }
      
      if (originalModel !== normalizedModel && normalizedModel) {
        changesMade.push(`Model: "${originalModel}" → "${normalizedModel}"`);
      }
      
      // Count no matches only if both make and model have low confidence
      if (makeConfidence < MAKE_MATCH_THRESHOLD && modelConfidence < MODEL_MATCH_THRESHOLD) {
        noMatches++;
      }
      
      // Determine row color based on confidence
      let rowColor: 'green' | 'yellow' | 'red' = 'green';
      if (modelConfidence === 0) {
        rowColor = 'red'; // No match
      } else if (modelConfidence < 0.5) {
        rowColor = 'yellow'; // Low confidence
      }

      // Store detailed result
      detailedResults.push({
        row_index: i,
        original_make: originalMake,
        original_model: originalModel,
        normalized_make: normalizedMake,
        normalized_model: normalizedModel,
        make_confidence: makeConfidence,
        model_confidence: modelConfidence,
        make_method: makeMatchResult.method,
        model_method: modelMatchResult.method,
        changes_made: changesMade,
        row_color: rowColor,
        llm_output_model: originalModel // Original LLM model for verification
      });
      
      normalizedData.push(normalizedRow);
    }

    const comparisonStats = {
      total_rows: originalData.length,
      make_matches: makeMatches,
      model_matches: modelMatches,
      no_matches: noMatches,
      average_confidence: totalConfidence / originalData.length
    };

    const result: MasterDataComparisonResult = {
      original_data: originalData,
      normalized_data: normalizedData,
      comparison_stats: comparisonStats,
      detailed_results: detailedResults
    };

    console.log(`✅ Master data comparison completed:`, comparisonStats);

    return NextResponse.json<ApiResponse<MasterDataComparisonResult>>({
      success: true,
      data: result,
      message: `Successfully compared ${originalData.length} rows with master data`
    });

  } catch (error) {
    console.error('Master data comparison error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: 'Internal server error during master data comparison'
    }, { status: 500 });
  }
}
