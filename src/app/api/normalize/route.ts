import { NextRequest, NextResponse } from 'next/server';
import { AIParserService } from '@/lib/ai-parser';
import { deterministicNormalize } from '@/lib/normalization';
import { validateRow } from '@/lib/validation';
import { processCompositeFields, validateBuyerName, getContactPlusMappingRecommendations } from '@/lib/enhanced-composite-splitter';
import { ApiResponse, NormalizedRow, ValidationIssue, SCHEMA_COLUMNS, ProcessingResult } from '@/types';

export async function POST(request: NextRequest) {
  try {
    const { rows, field_map, target_headers } = await request.json();

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'No rows provided for normalization'
      }, { status: 400 });
    }

    if (!field_map || typeof field_map !== 'object') {
      return NextResponse.json<ApiResponse>({
        success: false,
        error: 'Invalid field map provided'
      }, { status: 400 });
    }

    // Force ContactPlus schema (per preference #2). If clients pass custom headers, ignore them.
    const headers = [...SCHEMA_COLUMNS];
    const aiParser = new AIParserService();
    
    let uniqueNormalizedData: NormalizedRow[] = [];
    let usedFallback = false;

    const mapIndex: number[] = [];
    const seen = new Map<string, number>();
    let uniqueRows: Record<string, any>[] = [];

    // Canonical dedup key: phone|email|make|model (trimmed/lowercased)
    // Use field_map to get actual vendor column names
    const toKey = (r: Record<string, any>) => {
      const f = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const phoneCol = field_map.phone || 'phone';
      const emailCol = field_map.email || 'email';
      const makeCol = field_map.make || 'make';
      const modelCol = field_map.model || 'model';
      return [f(r[phoneCol]), f(r[emailCol]), f(r[makeCol]), f(r[modelCol])].join('|');
    };

    for (const row of rows) {
      const key = toKey(row);
      if (!seen.has(key)) {
        seen.set(key, uniqueRows.length);
        mapIndex.push(uniqueRows.length);
        uniqueRows.push(row);
      } else {
        mapIndex.push(seen.get(key)!);
      }
    }

    const dedupSavings = rows.length - uniqueRows.length;

    // Process composite vehicle fields if detected
    if (field_map._composite_vehicle_field) {
      uniqueRows = processCompositeFields(uniqueRows, field_map._composite_vehicle_field);
    }

    // Validate buyer names and add warnings
    const buyerNameField = field_map.first_name;
    if (buyerNameField) {
      const nameValidationResults = uniqueRows.slice(0, 5).map(row => {
        const name = row[buyerNameField];
        return validateBuyerName(name);
      });
      
      const invalidNames = nameValidationResults.filter(result => !result.isValid).length;
      if (invalidNames > 0) {
        console.warn(`Warning: ${invalidNames} out of 5 sample buyer names appear invalid`);
      }
    }

    // Get ContactPlus mapping recommendations
    const mappingRecommendations = getContactPlusMappingRecommendations(field_map, []);
    console.log('ContactPlus Mapping Recommendations:', mappingRecommendations);

    // Auto-tune batch size based on row count - optimized for speed
    const totalRows = rows.length;
    let batchSize: number;
    let maxWorkers: number;

    if (totalRows <= 50) {
      batchSize = 25;
      maxWorkers = 3; // Increased parallelization
    } else if (totalRows <= 200) {
      batchSize = 50; // Larger batches
      maxWorkers = 6; // More parallel workers
    } else if (totalRows <= 500) {
      batchSize = 60;
      maxWorkers = 8;
    } else if (totalRows <= 2000) {
      batchSize = 75;
      maxWorkers = 12; // Increased max workers
    } else {
      batchSize = 100; // Larger batches for big files
      maxWorkers = 15; // More parallel workers
    }

    try {
      if (aiParser.isAvailable()) {
        // Batch processing with AI + retry before fallback
        const batches = createBatches(uniqueRows, batchSize);
        const results: NormalizedRow[][] = [];

        const tryNormalize = async (b: any[]) => {
          const startTime = Date.now();
          console.log(`Starting batch with ${b.length} rows`);
          
          // Try AI first with faster timeout
          try {
            const result = await aiParser.callGPTNormalize(headers, field_map, b);
            const duration = Date.now() - startTime;
            console.log(`Batch completed in ${duration}ms`);
            return result;
          } catch (e) {
            const duration = Date.now() - startTime;
            console.warn(`AI normalization failed after ${duration}ms, using fallback`);
            return deterministicNormalize(field_map, b);
          }
        };

        console.log(`Processing ${batches.length} batches with ${maxWorkers} workers`);
        
        // Process batches in waves for maximum parallelism
        for (let i = 0; i < batches.length; i += maxWorkers) {
          const batchGroup = batches.slice(i, i + maxWorkers);
          console.log(`Starting batch group ${Math.floor(i / maxWorkers) + 1}: ${batchGroup.length} batches`);
          
          const batchPromises = batchGroup.map((batch) => tryNormalize(batch));
          const batchResults = await Promise.all(batchPromises);
          results.push(...batchResults);
          
          console.log(`Completed batch group ${Math.floor(i / maxWorkers) + 1}`);
        }

        uniqueNormalizedData = results.flat();
      } else {
        // Use deterministic normalization if AI is not available
        uniqueNormalizedData = deterministicNormalize(field_map, uniqueRows);
        usedFallback = true;
      }
    } catch (error) {
      console.error('Normalization error:', error);
      // Fallback to deterministic normalization
      uniqueNormalizedData = deterministicNormalize(field_map, uniqueRows);
      usedFallback = true;
    }

    const sanitizedUnique = uniqueNormalizedData.map((row) => sanitizeNormalizedRow(row, headers));
    
    // CRITICAL FIX: Replace "Range Rover" Make with "Land Rover" before master data comparison
    // Range Rover is a MODEL under Land Rover brand, not a separate manufacturer
    let rangeRoverCorrectedCount = 0;
    for (const row of sanitizedUnique) {
      const makeField = row["Make*"];
      if (makeField && String(makeField).trim().toLowerCase() === "range rover") {
        row["Make*"] = "Land Rover";
        rangeRoverCorrectedCount++;
        // If Model is empty, set it to "Range Rover" (since Range Rover can be a model name)
        if (!row["Model"]?.trim()) {
          row["Model"] = "Range Rover";
          if (!row._reasons) row._reasons = [];
          row._reasons.push("CORRECTED_RANGEROVER_MAKE_TO_LANDROVER");
        }
      }
    }
    if (rangeRoverCorrectedCount > 0) {
      console.log(`🔧 CORRECTED: Changed Make from "Range Rover" to "Land Rover" for ${rangeRoverCorrectedCount} row(s)`);
    }

    // CRITICAL FIX: Replace "Morris Garage" Make with "MG" before master data comparison
    // Morris Garage is the full name, but "MG" is the standard abbreviation
    let morrisGarageCorrectedCount = 0;
    for (const row of sanitizedUnique) {
      const makeField = row["Make*"];
      if (makeField && String(makeField).trim().toLowerCase() === "morris garage") {
        row["Make*"] = "MG";
        morrisGarageCorrectedCount++;
        if (!row._reasons) row._reasons = [];
        row._reasons.push("CORRECTED_MORRISGARAGE_MAKE_TO_MG");
      }
    }
    if (morrisGarageCorrectedCount > 0) {
      console.log(`🔧 CORRECTED: Changed Make from "Morris Garage" to "MG" for ${morrisGarageCorrectedCount} row(s)`);
    }

    // CRITICAL FIX: Populate Last Name from First Name* if Last Name is empty
    // Logic: If First Name* has 2+ words, move the last word to Last Name
    let lastNamePopulatedCount = 0;
    for (const row of sanitizedUnique) {
      const firstName = row["First Name*"];
      const lastName = row["Last Name"];
      
      // Only process if Last Name is empty and First Name* has content
      if ((!lastName || String(lastName).trim() === "") && firstName && String(firstName).trim() !== "") {
        const firstNameWords = String(firstName).trim().split(/\s+/);
        
        // If First Name* has 2 or more words, split them
        if (firstNameWords.length >= 2) {
          const lastWord = firstNameWords[firstNameWords.length - 1];
          const remainingWords = firstNameWords.slice(0, -1);
          
          // Update First Name* to contain all words except the last one
          row["First Name*"] = remainingWords.join(" ");
          // Set Last Name to the last word
          row["Last Name"] = lastWord;
          
          lastNamePopulatedCount++;
          if (!row._reasons) row._reasons = [];
          row._reasons.push("POPULATED_LASTNAME_FROM_FIRSTNAME");
          
          console.log(`📝 NAME SPLIT: "${firstName}" → First: "${row["First Name*"]}", Last: "${row["Last Name"]}"`);
        }
      }
    }
    if (lastNamePopulatedCount > 0) {
      console.log(`📝 POPULATED: Split names for ${lastNamePopulatedCount} row(s) where Last Name was empty`);
    }
    
    const normalizedData = mapIndex.map((idx) => cloneNormalizedRow(sanitizedUnique[idx] ?? createEmptyRow(headers), headers));

    // Validate rows and collect issues
    const issues: ValidationIssue[] = [];
    const readyRows: NormalizedRow[] = [];
    const reviewRows: NormalizedRow[] = [];

    for (let i = 0; i < normalizedData.length; i++) {
      const row = normalizedData[i];
      const rowIssues: ValidationIssue[] = [];

      // Ensure first four columns are empty (user metadata)
      for (const metaCol of headers.slice(0, 4)) {
        const value = (row as any)[metaCol];
        if (value && String(value).trim()) {
          rowIssues.push({
            row_index: i,
            code: "FIRST4_NOT_BLANK",
            detail: "User metadata fields should be empty"
          });
          (row as any)[metaCol] = "";
        }
      }

      // Validate the row
      const validationIssues = validateRow(row);
      validationIssues.forEach(issue => {
        rowIssues.push({
          ...issue,
          row_index: i
        });
      });

      // Include model-provided reasons if present
      if (row._reasons && Array.isArray(row._reasons)) {
        row._reasons.forEach(reason => {
          rowIssues.push({
            row_index: i,
            code: reason,
            detail: "from_model"
          });
        });
      }

      // Check confidence level
      const confidence = row._confidence_overall || 0;
      if (confidence < 0.82) {
        rowIssues.push({
          row_index: i,
          code: "LOW_CONFIDENCE",
          detail: "from_model"
        });
      }

      issues.push(...rowIssues);

      // Categorize rows
      const hasIssues = rowIssues.length > 0;
      if (hasIssues) {
        reviewRows.push(row);
      } else {
        readyRows.push(row);
      }
    }

    const response: ProcessingResult = {
      total_rows: normalizedData.length,
      ready_rows: readyRows.length,
      review_rows: reviewRows.length,
      success_rate: normalizedData.length > 0 ? (readyRows.length / normalizedData.length) * 100 : 0,
      issues,
      normalized_data: normalizedData,
      ready_data: readyRows,
      review_data: reviewRows,
      dedup_savings: dedupSavings,
      used_fallback: usedFallback,
    };

    return NextResponse.json<ApiResponse<ProcessingResult>>({
      success: true,
      data: response,
      message: usedFallback ? 'Used deterministic fallback normalization' : undefined
    });

  } catch (error) {
    console.error('Normalize API error:', error);
    return NextResponse.json<ApiResponse>({
      success: false,
      error: 'Internal server error'
    }, { status: 500 });
  }
}

function createBatches<T>(items: T[], batchSize: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    batches.push(items.slice(i, i + batchSize));
  }
  return batches;
}

function sanitizeNormalizedRow(row: any, headers: string[]): NormalizedRow {
  const normalized: any = {};

  headers.forEach((header) => {
    const value = row && row[header] !== undefined && row[header] !== null ? row[header] : "";
    normalized[header] = typeof value === "string" ? value : String(value ?? "");
  });

  // Strip special characters from lead names
  if (typeof normalized["First Name*"] === "string") {
    normalized["First Name*"] = sanitizeLeadName(normalized["First Name*"]); 
  }
  if (typeof normalized["Last Name"] === "string") {
    normalized["Last Name"] = sanitizeLeadName(normalized["Last Name"]);
  }

  normalized._confidence_overall = typeof row?._confidence_overall === "number" ? row._confidence_overall : 0;
  const reasons = row?._reasons;
  if (Array.isArray(reasons)) {
    normalized._reasons = reasons.map((reason: any) => String(reason));
  } else if (typeof reasons === "string" && reasons.trim()) {
    normalized._reasons = [reasons.trim()];
  } else {
    normalized._reasons = [];
  }

  return normalized as NormalizedRow;
}

function createEmptyRow(headers: string[]): NormalizedRow {
  const empty: any = {};
  headers.forEach((header) => {
    empty[header] = "";
  });
  empty._confidence_overall = 0;
  empty._reasons = [];
  return empty as NormalizedRow;
}

function cloneNormalizedRow(row: NormalizedRow, headers: string[]): NormalizedRow {
  const clone: any = {};
  headers.forEach((header) => {
    clone[header] = (row as any)[header] ?? "";
  });
  clone._confidence_overall = row._confidence_overall ?? 0;
  clone._reasons = Array.isArray(row._reasons) ? [...row._reasons] : [];
  return clone as NormalizedRow;
}

function sanitizeLeadName(value: string): string {
  const s = String(value ?? "");
  // Keep letters from any language and spaces; remove everything else
  const lettersOnly = s.normalize().replace(/[^\p{L}\s]/gu, "");
  return lettersOnly.replace(/\s+/g, " ").trim();
}
