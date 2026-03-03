import { NextRequest, NextResponse } from 'next/server';
import { AIParserService } from '@/lib/ai-parser';
import { deterministicNormalize } from '@/lib/normalization';
import { validateRow } from '@/lib/validation';
import { ProgressEstimator, ProgressStream } from '@/lib/progress-tracker';
import { ApiResponse, NormalizedRow, ValidationIssue, SCHEMA_COLUMNS, ProcessingResult } from '@/types';
import { getKnownMakes } from '@/lib/make-aliases';

export async function POST(request: NextRequest) {
  const stream = new ProgressStream();
  
  // Create the response stream
  const responseStream = stream.createStream();
  
  // Start processing in background
  processNormalizeWithProgress(request, stream).catch(error => {
    console.error('Normalize streaming error:', error);
    stream.sendError('Processing failed: ' + error.message);
  });
  
  return new Response(responseStream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

async function processNormalizeWithProgress(request: NextRequest, stream: ProgressStream) {
  try {
    const { target_headers, field_map_hint, rows, domain } = await request.json();

    // Backward compatibility with old format
    const field_map = field_map_hint || (await request.json()).field_map;

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      stream.sendError('No rows provided for normalization');
      return;
    }

    if (!field_map || typeof field_map !== 'object') {
      stream.sendError('Invalid field map provided');
      return;
    }

    // Domain context for better AI understanding
    const domainContext = domain || {
      makes: getKnownMakes(),
      fuel_aliases: {"petrol":"Petrol","diesel":"Diesel","cng":"CNG","ev":"Electric","electric":"Electric","hybrid":"Hybrid"},
      trans_aliases: {"manual":"MT","imt":"MT","automatic":"AT","amt":"AMT","cvt":"CVT","ivt":"CVT","dct":"DCT","dsg":"DSG"}
    };

    const startTime = Date.now();
    const totalRows = rows.length;
    
    // Estimate processing time
    const estimatedTime = ProgressEstimator.estimateProcessingTime(totalRows, 50, true);
    
    // Send initial progress
    stream.sendUpdate({
      step: 'processing',
      progress: 0,
      message: 'Starting normalization...',
      estimatedTimeRemaining: estimatedTime,
      currentItem: 0,
      totalItems: totalRows
    });

    // Force ContactPlus schema
    const headers = [...SCHEMA_COLUMNS];
    const aiParser = new AIParserService();
    
    let uniqueNormalizedData: NormalizedRow[] = [];
    let usedFallback = false;

    // Deduplication with progress
    stream.sendUpdate({
      step: 'processing',
      progress: 5,
      message: 'Removing duplicates...',
      estimatedTimeRemaining: estimatedTime * 0.95,
      currentItem: 0,
      totalItems: totalRows
    });

    const mapIndex: number[] = [];
    const seen = new Map<string, number>();
    const uniqueRows: Record<string, any>[] = [];

    // Canonical dedup key: phone|email|make|model (trimmed/lowercased)
    const toKey = (r: Record<string, any>) => {
      const f = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      return [f(r.phone), f(r.email), f(r.make), f(r.model)].join('|');
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const key = toKey(row);
      if (!seen.has(key)) {
        seen.set(key, uniqueRows.length);
        mapIndex.push(uniqueRows.length);
        uniqueRows.push(row);
      } else {
        mapIndex.push(seen.get(key)!);
      }

      // Update progress every 10 rows
      if (i % 10 === 0) {
        const progress = Math.min(10, (i / rows.length) * 10);
        stream.sendUpdate({
          step: 'processing',
          progress,
          message: `Removing duplicates... ${i}/${rows.length}`,
          estimatedTimeRemaining: estimatedTime * (1 - progress / 100),
          currentItem: i,
          totalItems: totalRows
        });
      }
    }

    const dedupSavings = rows.length - uniqueRows.length;

    // Auto-tune batch size based on row count
    let batchSize: number;
    let maxWorkers: number;

    if (totalRows <= 50) {
      batchSize = 25;
      maxWorkers = 2;
    } else if (totalRows <= 200) {
      batchSize = 40;
      maxWorkers = 4;
    } else if (totalRows <= 500) {
      batchSize = 50;
      maxWorkers = 6;
    } else if (totalRows <= 2000) {
      batchSize = 60;
      maxWorkers = 8;
    } else {
      batchSize = 75;
      maxWorkers = 10;
    }

    stream.sendUpdate({
      step: 'processing',
      progress: 15,
      message: `Preparing batches (${Math.ceil(uniqueRows.length / batchSize)} batches)...`,
      estimatedTimeRemaining: estimatedTime * 0.85,
      currentItem: uniqueRows.length,
      totalItems: totalRows
    });

    try {
      if (aiParser.isAvailable()) {
        // Batch processing with AI + retry before fallback
        const batches = createBatches(uniqueRows, batchSize);
        const results: NormalizedRow[][] = [];

        const tryNormalize = async (b: any[]) => {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              return await aiParser.callGPTNormalize(headers, field_map, b);
            } catch (e) {
              const backoff = 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
              await new Promise(r => setTimeout(r, backoff));
            }
          }
          return deterministicNormalize(field_map, b);
        };

        let processedBatches = 0;
        const totalBatches = batches.length;

        for (let i = 0; i < batches.length; i += maxWorkers) {
          const batchGroup = batches.slice(i, i + maxWorkers);
          
          stream.sendUpdate({
            step: 'processing',
            progress: 15 + (processedBatches / totalBatches) * 70,
            message: `Processing batch ${processedBatches + 1}/${totalBatches}...`,
            estimatedTimeRemaining: estimatedTime * (1 - (15 + (processedBatches / totalBatches) * 70) / 100),
            currentItem: processedBatches * batchSize,
            totalItems: totalRows
          });

          const batchPromises = batchGroup.map((batch) => tryNormalize(batch));
          const batchResults = await Promise.all(batchPromises);
          results.push(...batchResults);
          
          processedBatches += batchGroup.length;
        }

        uniqueNormalizedData = results.flat();
      } else {
        // Use deterministic normalization if AI is not available
        stream.sendUpdate({
          step: 'processing',
          progress: 50,
          message: 'Using deterministic normalization...',
          estimatedTimeRemaining: estimatedTime * 0.5,
          currentItem: Math.floor(totalRows / 2),
          totalItems: totalRows
        });

        uniqueNormalizedData = deterministicNormalize(field_map, uniqueRows);
        usedFallback = true;
      }
    } catch (error) {
      console.error('Normalization error:', error);
      // Fallback to deterministic normalization
      uniqueNormalizedData = deterministicNormalize(field_map, uniqueRows);
      usedFallback = true;
    }

    stream.sendUpdate({
      step: 'processing',
      progress: 85,
      message: 'Validating results...',
      estimatedTimeRemaining: estimatedTime * 0.15,
      currentItem: Math.floor(totalRows * 0.85),
      totalItems: totalRows
    });

    const sanitizedUnique = uniqueNormalizedData.map((row) => sanitizeNormalizedRow(row, headers));

    // Apply synchronous post-fixes identical to non-stream API
    // 1) Morris Garage → MG (make normalization)
    {
      let mgFixCount = 0;
      for (const row of sanitizedUnique) {
        const mk = row["Make*"];
        if (mk && String(mk).trim().toLowerCase() === "morris garage") {
          row["Make*"] = "MG";
          mgFixCount++;
          if (!row._reasons) row._reasons = [];
          row._reasons.push("CORRECTED_MORRISGARAGE_MAKE_TO_MG");
        }
      }
      if (mgFixCount > 0) {
        stream.sendUpdate({ step: 'postfix', progress: 86, message: `Fixed ${mgFixCount} "Morris Garage"→"MG"`, estimatedTimeRemaining: estimatedTime * 0.14 });
      }
    }

    // 2) Populate Last Name from First Name* if empty
    {
      let nameFixCount = 0;
      for (const row of sanitizedUnique) {
        const firstName = row["First Name*"];
        const lastName = row["Last Name"];
        if ((!lastName || String(lastName).trim() === "") && firstName && String(firstName).trim() !== "") {
          const words = String(firstName).trim().split(/\s+/);
          if (words.length >= 2) {
            row["Last Name"] = words[words.length - 1];
            row["First Name*"] = words.slice(0, -1).join(' ');
            nameFixCount++;
            if (!row._reasons) row._reasons = [];
            row._reasons.push("POPULATED_LASTNAME_FROM_FIRSTNAME");
          }
        }
      }
      if (nameFixCount > 0) {
        stream.sendUpdate({ step: 'postfix', progress: 87, message: `Split names for ${nameFixCount} row(s)`, estimatedTimeRemaining: estimatedTime * 0.13 });
      }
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

      // Update progress every 50 rows
      if (i % 50 === 0) {
        const progress = 85 + (i / normalizedData.length) * 10;
        stream.sendUpdate({
          step: 'processing',
          progress,
          message: `Validating row ${i + 1}/${normalizedData.length}...`,
          estimatedTimeRemaining: estimatedTime * (1 - progress / 100),
          currentItem: i,
          totalItems: totalRows
        });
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

    stream.sendUpdate({
      step: 'processing',
      progress: 100,
      message: 'Processing complete!',
      estimatedTimeRemaining: 0,
      currentItem: totalRows,
      totalItems: totalRows
    });

    // Send final result
    stream.sendUpdate({
      step: 'complete',
      progress: 100,
      message: 'Normalization completed successfully',
      estimatedTimeRemaining: 0
    });

    stream.complete();

  } catch (error) {
    console.error('Normalize API error:', error);
    stream.sendError('Internal server error');
  }
}

// Helper functions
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
