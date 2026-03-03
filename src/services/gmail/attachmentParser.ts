'use client'

import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { GoogleGenAI } from "@google/genai";
import { SCHEMA_COLUMNS, ProcessingResult, MasterDataComparisonResult, CONTACT_BULK_UPLOAD_COLUMNS } from '@/types';

// Lazy initialization of GoogleGenAI (only used by deprecated extractLeadsFromAttachment)
let ai: GoogleGenAI | null = null;
let aiInitialized = false;

const getAI = (): GoogleGenAI | null => {
  if (!aiInitialized) {
    aiInitialized = true;
    const apiKey = process.env.NEXT_PUBLIC_GEMINI_API_KEY;
    if (!apiKey) {
      console.warn('⚠️ Gemini API key not found. LLM-based column detection will be skipped. Set NEXT_PUBLIC_GEMINI_API_KEY to enable.');
      return null;
    }
    try {
      ai = new GoogleGenAI({ apiKey });
    } catch (error) {
      console.error('❌ Failed to initialize Gemini AI:', error);
      return null;
    }
  }
  return ai;
};

export interface ExtractedLead {
  Name: string;
  'Mobile Number': string;
}

export interface NormalizedAttachmentResult {
  success: boolean;
  data?: MasterDataComparisonResult;
  error?: string;
}

/**
 * Normalize email attachment data using the same flow as Data Normalization
 * Flow: Parse → Profile → Normalize → Compare with Master Data → Return JSON
 */
export async function normalizeAttachmentData(
  attachment: { name: string; type: string; content?: string }
): Promise<NormalizedAttachmentResult> {
  console.log(`🔄 Starting normalization for attachment: ${attachment.name} (type: ${attachment.type}, content length: ${attachment.content?.length || 0})`);
  
  if (!attachment.content) {
    console.error('❌ Attachment content is missing');
    return { success: false, error: 'Attachment content is missing' };
  }

  if (attachment.content.length === 0) {
    console.error('❌ Attachment content is empty');
    return { success: false, error: 'Attachment content is empty' };
  }

  try {
    // Step 1: Parse attachment to get rows (same as BasicFlow: upload → parse → get all rows)
    // In BasicFlow: file → /api/upload → parse → preview_data (all rows)
    // Here: attachment → parseAttachmentToRows → parsedData (all rows)
    console.log(`📂 Step 1: Parsing attachment "${attachment.name}" to extract all rows (same as BasicFlow upload/parse step)...`);
    let parsedData: any[][];
    try {
      parsedData = await parseAttachmentToRows(attachment);
    } catch (parseError) {
      console.error('❌ Failed to parse attachment:', parseError);
      console.error('❌ Parse error details:', {
        name: attachment.name,
        type: attachment.type,
        contentLength: attachment.content?.length,
        contentPreview: attachment.content?.substring(0, 100),
        error: parseError instanceof Error ? parseError.message : String(parseError),
        stack: parseError instanceof Error ? parseError.stack : undefined
      });
      return { 
        success: false, 
        error: `Failed to parse attachment "${attachment.name}": ${parseError instanceof Error ? parseError.message : String(parseError)}` 
      };
    }
    
    if (!parsedData || parsedData.length === 0) {
      console.error(`❌ No data parsed from attachment: ${attachment.name}`);
      return { success: false, error: `No data found in attachment "${attachment.name}". The file may be empty or in an unsupported format.` };
    }

    console.log(`✅ Step 1 complete: Parsed ${parsedData.length} rows from attachment (same as BasicFlow's /api/upload result)`);

    // Step 2: Prepare preview data (first 50 rows for LLM scanning) - EXACTLY same as BasicFlow
    // In BasicFlow: const preview = fullData.slice(0, Math.min(50, fullData.length));
    // Here: const preview = parsedData.slice(0, Math.min(50, parsedData.length));
    const preview = parsedData.slice(0, Math.min(50, parsedData.length));
    console.log(`📋 Step 2: Prepared first ${preview.length} rows for LLM profiling (EXACTLY same as BasicFlow: preview = fullData.slice(0, 50))`);

    // Step 3: Send to LLM for profiling - EXACTLY same as BasicFlow
    // In BasicFlow: fetch('/api/profile', { body: JSON.stringify({ preview_data: preview }) })
    // Here: fetch('/api/profile', { body: JSON.stringify({ preview_data: preview }) })
    // The LLM reads these 50 rows to understand file structure and identify columns
    console.log(`🤖 Step 3: Sending first 50 rows to LLM for profiling (LLM reads file structure, identifies columns, detects dates/phones - EXACTLY same as BasicFlow)...`);
    const profResp = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preview_data: preview }),
    });
    
    if (!profResp.ok) {
      const errorText = await profResp.text();
      console.error(`❌ Profile API failed: ${profResp.status} - ${errorText}`);
      return { success: false, error: `Profile failed: ${errorText}` };
    }
    
    const profJson = await profResp.json();
    if (!profJson.success) {
      console.error(`❌ Profile API returned error: ${profJson.error}`);
      return { success: false, error: profJson.error || 'Profile failed' };
    }
    
    const profile = profJson.data as { header_row_index: number; columns: string[]; field_map: Record<string, string> };
    console.log(`✅ Step 3 complete: LLM profiling successful. Header row: ${profile.header_row_index}, Columns: ${profile.columns?.length || 0}, Field map:`, profile.field_map);
    
    // Step 4: Build vendor row objects from parsed data (same as BasicFlow)
    console.log(`📊 Step 4: Building vendor row objects from parsed data...`);
    const headerIdx = Math.max(0, profile.header_row_index || 0);
    const headerRow = (parsedData[headerIdx] && parsedData[headerIdx].length > 0) 
      ? parsedData[headerIdx] 
      : (profile.columns || []);
    
    // Ensure unique, stable header names (same as BasicFlow)
    const createUniqueHeaders = (rawHeaders: string[]): string[] => {
      const seen = new Map<string, number>();
      return rawHeaders.map((header: any, idx: number) => {
        const base = String(header ?? `Column_${idx + 1}`).trim();
        const lower = base.toLowerCase();
        const count = seen.get(lower) ?? 0;
        seen.set(lower, count + 1);
        return count === 0 ? base : `${base}_${count + 1}`;
      });
    };
    
    const headers = Array.isArray(headerRow) && headerRow.length
      ? createUniqueHeaders(headerRow.map((col: unknown, idx: number) => String(col ?? `Column_${idx + 1}`)))
      : createUniqueHeaders((profile.columns || []).map((col: unknown, idx: number) => String(col ?? `Column_${idx + 1}`)));
    
    const rows: Record<string, string>[] = [];
    for (let i = headerIdx + 1; i < parsedData.length; i++) {
      const r = parsedData[i] || [];
      const obj: Record<string, string> = {};
      headers.forEach((h: any, idx: number) => {
        obj[String(h)] = sanitizeText(r[idx]);
      });
      const hasAny = Object.values(obj).some(v => String(v).trim().length > 0);
      if (hasAny) rows.push(obj);
    }

    // Step 5: Client-side dedup (same key as BasicFlow: phone|email|make|model)
    const fieldMap = profile.field_map || {};
    const phoneCol = fieldMap.phone || 'phone';
    const emailCol = fieldMap.email || 'email';
    const makeCol = fieldMap.make || 'make';
    const modelCol = fieldMap.model || 'model';
    const norm = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const keyFor = (r: Record<string, string>) => [norm(r[phoneCol]), norm(r[emailCol]), norm(r[makeCol]), norm(r[modelCol])].join('|');
    const dedupMap = new Map<string, Record<string, string>>();
    for (const row of rows) {
      const key = keyFor(row);
      if (!dedupMap.has(key)) dedupMap.set(key, row);
    }
    const dedupedRows = Array.from(dedupMap.values());

    // Debug logging
    console.log(`✅ Step 4 complete: Built ${rows.length} vendor rows (deduped: ${dedupedRows.length})`);
    console.log(`📊 Attachment parsing stats: parsedData=${parsedData.length}, headerIdx=${headerIdx}, rows=${rows.length}, dedupedRows=${dedupedRows.length}`);
    
    // Validate we have rows to normalize
    if (rows.length === 0) {
      // Check if file only has header row
      if (parsedData.length === headerIdx + 1) {
        return { 
          success: false, 
          error: `Attachment "${attachment.name}" only contains header row(s) and no data rows. Please ensure the file has data rows below the header.` 
        };
      }
      // Check if all rows were filtered out (empty rows)
      if (parsedData.length > headerIdx + 1) {
        return { 
          success: false, 
          error: `No valid data rows found after header. All ${parsedData.length - headerIdx - 1} row(s) appear to be empty.` 
        };
      }
      // Generic error
      return { 
        success: false, 
        error: `No data rows found after header (parsedData has ${parsedData.length} rows, header index is ${headerIdx})` 
      };
    }
    
    // Use deduped rows if available, otherwise use original rows (in case deduplication filtered everything)
    const rowsToNormalize = dedupedRows.length > 0 ? dedupedRows : rows;
    
    if (dedupedRows.length === 0) {
      console.warn('⚠️ All rows were filtered out during deduplication. Using original rows instead.');
    }
    
    console.log(`📤 Step 6: Sending ${rowsToNormalize.length} rows to /api/normalize for normalization...`);

    // CRITICAL FIX: If field_map.date is missing but "Added Date" column exists, add it
    if (!profile.field_map.date && rows.length > 0 && rows[0]['Added Date']) {
      console.log('📅 CLIENT-SIDE FIX: Adding "Added Date" to field_map.date');
      profile.field_map.date = 'Added Date';
    }

    // Step 6: Normalize via existing endpoint (same as BasicFlow)
    const normResp = await fetch('/api/normalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        rows: rowsToNormalize, 
        field_map: profile.field_map, 
        target_headers: SCHEMA_COLUMNS 
      }),
    });
    
    if (!normResp.ok) {
      const errorText = await normResp.text();
      console.error(`❌ Normalization API failed: ${normResp.status} - ${errorText}`);
      return { success: false, error: `Normalization failed: ${errorText}` };
    }
    
    const normJson = await normResp.json();
    if (!normJson.success) {
      console.error(`❌ Normalization API returned error: ${normJson.error}`);
      return { success: false, error: normJson.error || 'Normalization failed' };
    }
    
    let processing: ProcessingResult = normJson.data;
    console.log(`✅ Step 6 complete: Normalized ${processing.normalized_data?.length || 0} rows`);

    // Step 7: Extract dates from vendor data if AI missed them (same as BasicFlow)
    console.log(`📅 Step 7: Extracting dates from vendor data if needed...`);
    if (processing.normalized_data && processing.normalized_data.length > 0) {
      console.log('📅 CLIENT-SIDE: Checking if dates need to be extracted...');
      
      // Find date column: first check profile, then search vendor data for date-like columns
      let dateCol = profile.field_map?.date;
      
      // Use rowsToNormalize for date detection (same as normalization)
      const rowsForDateDetection = rowsToNormalize.length > 0 ? rowsToNormalize : rows;
      
      if (!dateCol && rowsForDateDetection.length > 0) {
        // Search for date-like columns in vendor data
        const dateLikeColumns = Object.keys(rowsForDateDetection[0]).filter(key => 
          /date|Date|DATE|added|Added|created|Created|timestamp|Timestamp|creation|Creation/i.test(key)
        );
        
        if (dateLikeColumns.length > 0) {
          // Try to find a column that actually contains date values
          for (const col of dateLikeColumns) {
            // Check first few rows to see if this column has date-like values
            let hasDateValues = false;
            for (let i = 0; i < Math.min(5, rowsForDateDetection.length); i++) {
              const value = rowsForDateDetection[i]?.[col];
              if (value && String(value).trim()) {
                const dateStr = String(value).trim();
                // Check if it looks like a date (DD-MM-YYYY, YYYY-MM-DD, etc.)
                if (/^\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}/.test(dateStr) || 
                    /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}/.test(dateStr) ||
                    /^\d{1,2}[-\/]\w{3}[-\/]\d{4}/i.test(dateStr)) {
                  hasDateValues = true;
            break;
          }
        }
      }
      
            if (hasDateValues) {
              dateCol = col;
              console.log(`📅 CLIENT-SIDE: Found date column "${col}" by scanning vendor data`);
              break;
            }
          }
          
          // If no column with date values found, use the first date-like column name
          if (!dateCol && dateLikeColumns.length > 0) {
            dateCol = dateLikeColumns[0];
            console.log(`📅 CLIENT-SIDE: Using first date-like column "${dateCol}" as fallback`);
          }
        }
      }
      
      // Final fallback
      if (!dateCol) {
        dateCol = 'Added Date';
      }
      
      // Check rowsForDateDetection for date column
      const hasDateCol = rowsForDateDetection.length > 0 && rowsForDateDetection[0][dateCol];
      let actualDateCol = dateCol;
      
      if (hasDateCol || (rowsForDateDetection.length > 0 && rowsForDateDetection[0][actualDateCol])) {
        console.log(`📅 CLIENT-SIDE: Found date column "${actualDateCol}", extracting dates...`);
        // Helper function to format date (same as BasicFlow)
        const formatDate = (dateValue: any): string => {
          if (!dateValue) return "";
          let dateStr = String(dateValue).trim();
          if (!dateStr) return "";
          
          // Remove day of week prefix if present (e.g., "Wednesday,", "Mon,", "Monday,")
          dateStr = dateStr.replace(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun),?\s+/i, '');
          
          // Check if this looks like a text-based date (e.g., "13 January 2024", "Jan 01 2024") BEFORE removing time
          // If it's a text date, skip the aggressive time removal that splits by spaces
          const isTextDate = /^(\d{1,2}\s+[a-z]{3,}\s+\d{4}|[a-z]{3,}\s+\d{1,2},?\s+\d{4})$/i.test(dateStr);
          
          // Remove time if present (handles both space and dot separators: "20-07-2025 17.44" or "20-07-2025 17:44" or "19-09-2025 18:13" or "2:35 PM")
          // Only do aggressive splitting if it's NOT a text-based date
          if (!isTextDate) {
          // First check if it matches date-with-time pattern (DD-MM-YYYY HH:MM)
          const dateWithTimePattern = /^(\d{1,2}[-\/]\d{1,2}[-\/]\d{4})\s+\d{1,2}[:\.]\d{1,2}/;
          if (dateWithTimePattern.test(dateStr)) {
            const match = dateStr.match(dateWithTimePattern);
            if (match) {
              dateStr = match[1]; // Extract just the date part
            } else {
              // Remove time patterns like "2:35 PM", "14:30:00", etc.
              dateStr = dateStr.replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM|am|pm)?/i, '');
                // Only split if there's a T separator (ISO format) or dot (not spaces for text dates)
                if (dateStr.includes('T') || dateStr.includes('.')) {
                  dateStr = dateStr.split(/T|\./)[0];
                }
            }
          } else {
            // Remove time patterns like "2:35 PM", "14:30:00", etc.
            dateStr = dateStr.replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM|am|pm)?/i, '');
              // Only split if there's a T separator (ISO format) or dot (not spaces for text dates)
              if (dateStr.includes('T') || dateStr.includes('.')) {
                dateStr = dateStr.split(/T|\./)[0];
              }
            }
          } else {
            // For text dates, only remove explicit time patterns if present
            dateStr = dateStr.replace(/\s+\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM|am|pm)?/i, '');
          }
          
          // Try DD-MMM-YYYY format (e.g., "16-Oct-2025")
          const mmmDatePattern = /^(\d{1,2})[-/](\w{3})[-/](\d{4})$/i;
          if (mmmDatePattern.test(dateStr)) {
            const match = dateStr.match(mmmDatePattern);
            if (match) {
              const day = match[1].padStart(2, '0');
              const monthStr = match[2].toLowerCase();
              const year = match[3];
              const monthMap: Record<string, string> = {
                'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
                'may': '05', 'jun': '06', 'jul': '07', 'aug': '08',
                'sep': '09', 'oct': '10', 'nov': '11', 'dec': '12'
              };
              const month = monthMap[monthStr];
              if (month) return `${day}-${month}-${year}`;
            }
          }
          
          // Try text-based date formats: "1 jan 2001", "01 January 2025", "Jan 2 2023", "nov 3 2022", "Jan 01 2024"
          // Shared month map
              const monthMap: Record<string, string> = {
                'january': '01', 'jan': '01',
                'february': '02', 'feb': '02',
                'march': '03', 'mar': '03',
                'april': '04', 'apr': '04',
                'may': '05',
                'june': '06', 'jun': '06',
                'july': '07', 'jul': '07',
                'august': '08', 'aug': '08',
                'september': '09', 'sep': '09', 'sept': '09',
                'october': '10', 'oct': '10',
                'november': '11', 'nov': '11',
                'december': '12', 'dec': '12'
              };
          
          // Pattern 1: "D MMM YYYY" or "DD MMM YYYY" (e.g., "1 jan 2001", "01 jan 2001", "01 January 2024", "2 January 2024", "6 Jan 2024", "18 Nov 2024", "20 November 2024")
          // More flexible: allows 3+ characters for month (handles "Jan", "January", "November", etc.)
          const dayMonthYearPattern1 = /^(\d{1,2})\s+([a-z]{3,})\s+(\d{4})$/i;
          if (dayMonthYearPattern1.test(dateStr)) {
            const match = dateStr.match(dayMonthYearPattern1);
            if (match) {
              const day = match[1].padStart(2, '0');
              const monthStr = match[2].toLowerCase();
              const year = match[3];
              
              // Check if month name matches (try full match first, then partial match)
              let month = monthMap[monthStr];
              if (!month) {
                // Try to find matching month by checking if monthStr starts with any month name
                for (const [key, value] of Object.entries(monthMap)) {
                  if (monthStr.startsWith(key) || key.startsWith(monthStr)) {
                    month = value;
                    break;
                  }
                }
              }
              
              if (month) return `${day}-${month}-${year}`;
            }
          }
          
          // Pattern 2: "MMM D YYYY" or "MMMM D YYYY" (e.g., "Jan 2 2023", "January 2 2023", "Jan 01 2024", "December 01 2024", "Dec 11 2024")
          // More flexible: allows 3+ characters for month and optional comma
          const monthDayYearPattern = /^([a-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/i;
          if (monthDayYearPattern.test(dateStr)) {
            const match = dateStr.match(monthDayYearPattern);
            if (match) {
              const monthStr = match[1].toLowerCase();
              const day = match[2].padStart(2, '0');
              const year = match[3];
              
              // Check if month name matches (try full match first, then partial match)
              let month = monthMap[monthStr];
              if (!month) {
                // Try to find matching month by checking if monthStr starts with any month name
                for (const [key, value] of Object.entries(monthMap)) {
                  if (monthStr.startsWith(key) || key.startsWith(monthStr)) {
                    month = value;
                    break;
                  }
                }
              }
              
              if (month) return `${day}-${month}-${year}`;
            }
          }
          
          // CRITICAL: Try DD-MM-YYYY format explicitly (before JavaScript Date constructor)
          // JavaScript Date() interprets "20-07-2025" as MM-DD-YYYY and fails because 20 is not a valid month
          const ddmmYYYYPattern = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/;
          if (ddmmYYYYPattern.test(dateStr)) {
            const match = dateStr.match(ddmmYYYYPattern);
            if (match) {
              const day = match[1].padStart(2, '0');
              const month = match[2].padStart(2, '0');
              const year = parseInt(match[3], 10);
              
              // Validate: day 1-31, month 1-12, year 1900-2100
              const dayNum = parseInt(day, 10);
              const monthNum = parseInt(month, 10);
              
              if (dayNum >= 1 && dayNum <= 31 && monthNum >= 1 && monthNum <= 12 && year >= 1900 && year <= 2100) {
                // Validate the date is actually valid (e.g., not 31-02-2025)
                const testDate = new Date(year, monthNum - 1, dayNum);
                if (testDate.getFullYear() === year && testDate.getMonth() === monthNum - 1 && testDate.getDate() === dayNum) {
                  return `${day}-${month}-${year}`;
                }
              }
            }
          }
          
          // Try JavaScript Date constructor (fallback for other formats)
          // BUT: Don't use this for text-based dates as it can misinterpret them
          if (!isTextDate) {
          try {
            const date = new Date(dateStr);
            if (!isNaN(date.getTime())) {
              const day = String(date.getDate()).padStart(2, '0');
              const month = String(date.getMonth() + 1).padStart(2, '0');
              const year = date.getFullYear();
              if (year >= 1900 && year <= 2100) {
                return `${day}-${month}-${year}`;
              }
            }
          } catch (e) {
            // Continue
            }
          }
          
          return "";
        };
        
        // Extract dates and add to normalized data
        // Note: processing.normalized_data[idx] corresponds to dedupedRows[idx] (order is preserved)
        processing.normalized_data = processing.normalized_data.map((normalizedRow: any, idx: number) => {
          const contactDateHeader = 'Contact Date (DD-MM-YYYY)*';
          
          // Only fill if empty
          if (!normalizedRow[contactDateHeader] || String(normalizedRow[contactDateHeader]).trim() === '') {
            // Get corresponding vendor row (normalization preserves order - uses rowsToNormalize)
            const vendorRow = idx < rowsToNormalize.length ? rowsToNormalize[idx] : null;
            
            if (vendorRow) {
              // Use the found date column
              const dateValue = vendorRow[actualDateCol] || vendorRow[dateCol];
              
              if (dateValue) {
                const formattedDate = formatDate(dateValue);
                if (formattedDate) {
                  normalizedRow[contactDateHeader] = formattedDate;
                  console.log(`📅 CLIENT-SIDE: Extracted date for row ${idx}: "${dateValue}" → "${formattedDate}"`);
                } else {
                  console.log(`📅 CLIENT-SIDE: Failed to format date "${dateValue}" for row ${idx}`);
                }
              } else {
                console.log(`📅 CLIENT-SIDE: No date found for row ${idx} (vendorRow: ${!!vendorRow}, dateCol: ${actualDateCol}, available cols: ${Object.keys(vendorRow).join(', ')})`);
              }
            } else {
              console.log(`📅 CLIENT-SIDE: No vendor row found for index ${idx}`);
            }
          }
          return normalizedRow;
        });
      } else {
        console.log(`📅 CLIENT-SIDE: No date column found (dateCol: ${dateCol}, rows: ${rows.length}, rowsToNormalize: ${rowsToNormalize.length})`);
      }
    }

    // Step 8: Replace "Online" with "Digital" in Source* column (same as BasicFlow)
    if (processing.normalized_data && processing.normalized_data.length > 0) {
      const sourceColumn = 'Source*';
      processing.normalized_data = processing.normalized_data.map((row: any) => {
        if (row[sourceColumn] === 'Online') {
          row[sourceColumn] = 'Digital';
        }
        return row;
      });
    }

    // Step 9: Compare with master data (same as BasicFlow)
    const compareResp = await fetch('/api/compare-master-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ normalized_data: processing.normalized_data }),
    });
    
    if (!compareResp.ok) {
      return { success: false, error: 'Failed to compare with master data' };
    }
    
    const compareData = await compareResp.json();
    if (!compareData.success) {
      return { success: false, error: compareData.error || 'Comparison failed' };
    }
    
    let comparisonResult: MasterDataComparisonResult = compareData.data;

    // Apply Source* replacement to comparison data as well
    if (comparisonResult.normalized_data && comparisonResult.normalized_data.length > 0) {
      const sourceColumn = 'Source*';
      comparisonResult.normalized_data = comparisonResult.normalized_data.map((row: any) => {
        if (row[sourceColumn] === 'Online') {
          row[sourceColumn] = 'Digital';
        }
        return row;
      });
    }

    // Format data to match ContactPlus format (same as BasicFlow export)
    const formattedData = formatToContactPlusFormat(comparisonResult.normalized_data);
    
    return { 
      success: true, 
      data: {
        ...comparisonResult,
        normalized_data: formattedData
      }
    };
  } catch (error: unknown) {
    console.error('Error normalizing attachment:', error);
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error occurred' 
    };
  }
}

/**
 * Parse attachment to rows (2D array)
 */
async function parseAttachmentToRows(
  attachment: { name: string; type: string; content?: string }
): Promise<any[][]> {
  const fileName = attachment.name.toLowerCase();
  const fileType = attachment.type.toLowerCase();

  // Handle Excel files - use same parsing logic as BasicFlow
  if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileType.includes('spreadsheet')) {
    // Convert base64 content to ArrayBuffer (same as BasicFlow)
    let arrayBuffer: ArrayBuffer;
    try {
      // Decode base64 to binary string, then to ArrayBuffer
      let base64Content = attachment.content!;
      
      // Remove data URI prefix if present
      if (base64Content.includes(',')) {
        base64Content = base64Content.split(',')[1];
      }
      
      // Handle URL-safe base64 (Gmail uses standard base64, but be safe)
      base64Content = base64Content.replace(/-/g, '+').replace(/_/g, '/');
      
      // Pad base64 string if needed
      while (base64Content.length % 4 !== 0) {
        base64Content += '=';
      }
      
      // Remove whitespace
      base64Content = base64Content.replace(/\s/g, '');
      
      const binaryString = atob(base64Content);
      arrayBuffer = new ArrayBuffer(binaryString.length);
      const uint8Array = new Uint8Array(arrayBuffer);
      for (let i = 0; i < binaryString.length; i++) {
        uint8Array[i] = binaryString.charCodeAt(i);
      }
    } catch (error) {
      // Fallback: use old parsing method (which has more robust base64 handling)
      console.warn('Failed to decode base64 with standard method, trying old Excel parsing:', error);
    return await parseExcelToRows(attachment.content!, attachment.name);
  }

    // Use readExcelSafely and detectBestSheet from file-processor (same as BasicFlow)
    const { readExcelSafely, detectBestSheet } = await import('@/lib/file-processor');
    const { sheetName } = detectBestSheet(arrayBuffer);
    return readExcelSafely(arrayBuffer, undefined, undefined, sheetName); // Read all rows, no header skip
  }

  // Handle CSV files - use same parsing logic as BasicFlow
  if (fileName.endsWith('.csv') || fileType.includes('csv') || fileType.includes('text')) {
    console.log(`📄 Parsing CSV file: ${attachment.name} (content length: ${attachment.content?.length || 0})`);
    
    // Convert base64 content to ArrayBuffer (same as BasicFlow)
    // Use same robust base64 handling as parseExcelToRows
    let arrayBuffer: ArrayBuffer;
    try {
      let base64Content = attachment.content!.trim();
      
      // Remove data URI prefix if present
      if (base64Content.includes(',')) {
        base64Content = base64Content.split(',')[1];
      }
      
      // Clean and normalize base64 (same as parseExcelToRows)
      // Remove ALL whitespace first (including newlines, tabs, etc.)
      base64Content = base64Content.replace(/\s+/g, '');
      // Handle URL-safe base64
      base64Content = base64Content.replace(/-/g, '+').replace(/_/g, '/');
      
      // Pad base64 string if needed
      while (base64Content.length % 4 !== 0) {
        base64Content += '=';
      }
      
      // Validate base64 characters (after cleaning)
      if (!/^[A-Za-z0-9+/=]+$/.test(base64Content)) {
        throw new Error('Invalid base64 characters detected after cleaning');
      }
      
      const binaryString = atob(base64Content);
      arrayBuffer = new ArrayBuffer(binaryString.length);
      const uint8Array = new Uint8Array(arrayBuffer);
      for (let i = 0; i < binaryString.length; i++) {
        uint8Array[i] = binaryString.charCodeAt(i);
      }
      
      console.log(`✅ CSV base64 decoded successfully: ${arrayBuffer.byteLength} bytes`);
    } catch (error) {
      // If base64 decoding fails, try more aggressive cleaning (like parseExcelToRows does)
      console.warn('⚠️ Failed to decode base64 with standard method, trying aggressive cleaning:', error);
      console.log(`📋 Base64 content preview (first 100 chars): ${attachment.content!.substring(0, 100)}`);
      
      try {
        let cleanBase64 = attachment.content!.trim();
        if (cleanBase64.includes(',')) {
          cleanBase64 = cleanBase64.split(',')[1];
        }
        cleanBase64 = cleanBase64.replace(/\s+/g, ''); // Remove all whitespace
        cleanBase64 = cleanBase64.replace(/-/g, '+').replace(/_/g, '/');
        while (cleanBase64.length % 4 !== 0) {
          cleanBase64 += '=';
        }
        
        // Try decoding again with cleaned base64
        const binaryString = atob(cleanBase64);
        arrayBuffer = new ArrayBuffer(binaryString.length);
        const uint8Array = new Uint8Array(arrayBuffer);
        for (let i = 0; i < binaryString.length; i++) {
          uint8Array[i] = binaryString.charCodeAt(i);
        }
        
        console.log(`✅ CSV base64 decoded with aggressive cleaning: ${arrayBuffer.byteLength} bytes`);
        
        // Success - use readCSVSafely
        const { readCSVSafely } = await import('@/lib/file-processor');
        const parsed = readCSVSafely(arrayBuffer, undefined, undefined);
        console.log(`📊 CSV parsed: ${parsed.length} rows`);
        return parsed;
      } catch (retryError) {
        // Final fallback: For CSV files, try decoding base64 directly to text string
        console.error('❌ Base64 decoding to ArrayBuffer failed, trying direct text decoding:', retryError);
        console.log(`📋 Base64 content preview (first 200 chars): ${attachment.content!.substring(0, 200)}`);
        
        try {
          // Try to decode base64 to text string directly (CSV files are text)
          let textContent = attachment.content!.trim();
          
          // Remove data URI prefix if present
          if (textContent.includes(',')) {
            textContent = textContent.split(',')[1];
    }
          
          // Clean base64
          textContent = textContent.replace(/\s+/g, '');
          textContent = textContent.replace(/-/g, '+').replace(/_/g, '/');
          while (textContent.length % 4 !== 0) {
            textContent += '=';
          }
          
          // Decode base64 to text string
          const csvText = atob(textContent);
          console.log(`✅ CSV decoded to text string: ${csvText.length} characters`);
          console.log(`📋 CSV text preview (first 500 chars): ${csvText.substring(0, 500)}`);
          
          // Parse CSV text directly
          const parsed = await parseCSVToRows(csvText);
          console.log(`📊 CSV parsed from text string: ${parsed.length} rows`);
          return parsed;
        } catch (textDecodeError) {
          // Last resort: try parsing the content as-is (might already be text)
          console.error('❌ Text decoding also failed, trying direct parsing:', textDecodeError);
          try {
            const parsed = await parseCSVToRows(attachment.content!);
            console.log(`📊 CSV parsed directly (no decoding): ${parsed.length} rows`);
            return parsed;
          } catch (finalError) {
            console.error('❌ All CSV parsing methods failed:', finalError);
            throw new Error(`Failed to parse CSV attachment: ${finalError instanceof Error ? finalError.message : String(finalError)}`);
          }
        }
      }
    }
    
    // Use readCSVSafely from file-processor (same as BasicFlow)
    const { readCSVSafely } = await import('@/lib/file-processor');
    const parsed = readCSVSafely(arrayBuffer, undefined, undefined); // Read all rows, no header skip
    console.log(`📊 CSV parsed successfully: ${parsed.length} rows`);
    return parsed;
  }

  throw new Error('Unsupported file format');
}

/**
 * Parse Excel to rows (2D array)
 */
async function parseExcelToRows(
  excelContent: string,
  fileName?: string
): Promise<any[][]> {
  let bytes: Uint8Array;
  
  try {
    let cleanBase64 = excelContent.trim();
    if (cleanBase64.includes(',')) {
      cleanBase64 = cleanBase64.split(',')[1];
    }
    cleanBase64 = cleanBase64.replace(/\s/g, '');
    cleanBase64 = cleanBase64.replace(/-/g, '+').replace(/_/g, '/');
    while (cleanBase64.length % 4 !== 0) {
      cleanBase64 += '=';
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      throw new Error('Invalid base64 characters detected');
    }
    const binaryString = atob(cleanBase64);
    bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
  } catch (decodeError) {
    console.error('❌ Failed to decode base64 Excel content:', decodeError);
    const encoder = new TextEncoder();
    bytes = encoder.encode(excelContent);
  }

  const workbook = XLSX.read(bytes, { 
    type: 'array',
    cellDates: true,
    cellNF: false,
    cellStyles: false,
    dense: false,
  });
  
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    return [];
  }
  
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  
  if (!worksheet) {
    return [];
  }

  // Convert to 2D array (same format as BasicFlow expects)
  return XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
}

/**
 * Parse CSV to rows (2D array)
 */
function parseCSVToRows(csvContent: string): Promise<any[][]> {
  return new Promise((resolve, reject) => {
    Papa.parse(csvContent, {
      header: false,
      skipEmptyLines: true,
      complete: (parsed) => {
        if (!parsed.data || parsed.data.length === 0) {
          resolve([]);
          return;
        }
        resolve(parsed.data as any[][]);
      },
      error: (error: any) => {
        reject(error);
      },
    });
  });
}

/**
 * Sanitize text (same as BasicFlow)
 */
function sanitizeText(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/**
 * Format normalized data to simplified JSON format for email attachments
 * Only includes: Contact Date, First Name, Last Name, Mobile Number, Make, Model, Source
 */
function formatToContactPlusFormat(normalizedData: any[]): any[] {
  if (!normalizedData || normalizedData.length === 0) {
    return [];
  }

  return normalizedData.map((row: any) => {
    const get = (k: string, alt?: string) => {
      const value = (row && row[k] != null) ? String(row[k]) : (alt && row && row[alt] != null ? String(row[alt]) : "");
      return value.trim();
    };
    const clamp = (s: string, n: number) => (s ? s.slice(0, n) : "");
    
    // Simplified format: Only 7 fields as specified
    const formatted: any = {};
    
    formatted["Contact Date (DD-MM-YYYY)*"] = get("Contact Date (DD-MM-YYYY)*");
    formatted["First Name* (40 Characters)"] = clamp(get("First Name*"), 40);
    formatted["Last Name (40 Characters)"] = clamp(get("Last Name"), 40);
    formatted["Mobile Number* (10 numerical)"] = get("Mobile Number* (10 numerical)");
    formatted["Make*"] = get("Make*", "Make");
    formatted["Model*"] = get("Model*", "Model"); // Check both "Model*" and "Model" fields
    formatted["Source*"] = "Digital"; // Always "Digital" as specified
    
    return formatted;
  });
}

/**
 * Extract Name and Mobile Number from various file formats (DEPRECATED - kept for backward compatibility)
 * @deprecated Use normalizeAttachmentData instead
 */
export async function extractLeadsFromAttachment(
  attachment: { name: string; type: string; content?: string }
): Promise<ExtractedLead[]> {
  if (!attachment.content) {
    throw new Error('Attachment content is missing');
  }

  const fileName = attachment.name.toLowerCase();
  const fileType = attachment.type.toLowerCase();

  try {
    // Handle Excel files - need binary data, not decoded string
    // Support both .xls (legacy) and .xlsx (modern) formats
    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileType.includes('spreadsheet')) {
      // For Excel, pass the base64 content directly - extractFromExcel will handle decoding
      // Also pass filename to help detect format (.xls vs .xlsx)
      return await extractFromExcel(attachment.content, attachment.name);
    }

    // Handle CSV files - need decoded string
    let fileContent: string;
    try {
      fileContent = atob(attachment.content);
    } catch {
      // If already decoded, use as-is
      fileContent = attachment.content;
    }

    if (fileName.endsWith('.csv') || fileType.includes('csv') || fileType.includes('text')) {
      return await extractFromCSV(fileContent);
    }

    // Handle Word/PDF - would need special parsing, for now return empty
    if (fileName.endsWith('.pdf') || fileName.endsWith('.docx') || fileName.endsWith('.doc')) {
      // TODO: Implement PDF/Word parsing
      throw new Error('PDF and Word file parsing not yet implemented');
    }

    throw new Error('Unsupported file format');
  } catch (error: unknown) {
    console.error('Error extracting leads:', error);
    throw error;
  }
}

/**
 * Use LLM to intelligently understand data structure and identify Name and Phone Number columns
 * Enhanced version that analyzes data content, not just headers
 */
async function identifyColumnsWithLLM(
  headers: string[],
  sampleRows: any[],
  maxRows: number = 10
): Promise<{ nameColumn: string | null; phoneColumn: string | null }> {
  const aiInstance = getAI();
  
  // If AI is not available, return null to use keyword matching fallback
  if (!aiInstance) {
    console.log('⚠️ LLM not available, will use keyword matching instead');
    return { nameColumn: null, phoneColumn: null };
  }

  try {
    // Prepare sample data for LLM analysis
    const sampleData = sampleRows.slice(0, maxRows).map((row, idx) => {
      const rowData: Record<string, any> = {};
      headers.forEach((header, colIdx) => {
        rowData[header] = row[header] || row[colIdx] || '';
      });
      return rowData;
    });
    const prompt = `You are an expert data analyst. Your task is to understand the data structure FIRST, then identify which columns contain person names and phone numbers.

CRITICAL INSTRUCTIONS:
1. FIRST: Analyze the overall data structure - what type of data is this? (leads, contacts, customers, etc.)
2. SECOND: Examine ACTUAL CELL CONTENT in each column, not just header names
3. THIRD: Identify columns containing person names (could be in any format: full name, first name, last name, customer name, buyer name, etc.)
4. FOURTH: Identify columns containing phone/mobile numbers (could be in any format: 10-digit Indian numbers, with/without country codes, spaces, dashes, etc.)

DATA ANALYSIS RULES:
- For NAMES: Look for human names (not company names, websites, or IDs). Names typically:
  * Contain 1-4 words
  * May have titles (Mr., Mrs., Dr.)
  * May be split across multiple columns (First Name, Last Name)
  * Avoid columns with "ltd", "pvt", ".com", "www", company indicators
  
- For PHONE NUMBERS: Look for Indian mobile numbers (10 digits after normalization):
  * May include country code (+91, 91)
  * May include leading zero (0)
  * May have spaces, dashes, parentheses: (91) 98765-43210, 98765 43210, etc.
  * After removing all non-digits: should be 10-12 digits
  * If starts with 91 and length 12 → drop 91 (10 digits remain)
  * If starts with 0 and length 11 → drop 0 (10 digits remain)
  * Final length must be EXACTLY 10 digits

Headers: ${JSON.stringify(headers)}
Sample Data (first ${maxRows} rows): ${JSON.stringify(sampleData, null, 2)}

Return a JSON object with:
{
  "nameColumn": "exact header name of the column containing person names (check ALL columns for name-like content), or null if not found",
  "phoneColumn": "exact header name of the column containing phone/mobile numbers (check ALL columns for 10-digit numbers), or null if not found",
  "analysis": "brief explanation of what type of data this is and why you chose these columns"
}

Important: 
- Analyze CONTENT, not just headers
- If name is split across columns, choose the column with FIRST NAME or FULL NAME
- If multiple phone columns exist, choose the one with most valid 10-digit numbers
- Return ONLY the JSON object, no additional text.`;

    const response = await aiInstance.models.generateContent({
      model: "gemini-2.0-flash-exp",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const jsonStr = response.text?.trim() || '';
    if (!jsonStr) {
      throw new Error("Empty response from AI");
    }

    const result = JSON.parse(jsonStr);
    console.log('LLM identified columns:', result);
    if (result.analysis) {
      console.log('LLM Analysis:', result.analysis);
    }
    
    return {
      nameColumn: result.nameColumn || null,
      phoneColumn: result.phoneColumn || null,
    };
  } catch (error) {
    console.error('Error using LLM to identify columns:', error);
    return { nameColumn: null, phoneColumn: null };
  }
}
function extractFromCSV(csvContent: string): Promise<ExtractedLead[]> {
  return new Promise((resolve, reject) => {
    const results: ExtractedLead[] = [];
    
    Papa.parse(csvContent, {
      header: true,
      skipEmptyLines: true,
      complete: async (parsed) => {
        try {
          if (!parsed.data || parsed.data.length === 0) {
            console.warn('CSV has no data rows');
            resolve([]);
            return;
          }

          const headers = parsed.meta.fields || [];
          console.log('CSV Headers found:', headers);
          
          // Expanded keyword matching for Name columns
          const nameKeywords = [
            'name', 'full name', 'first name', 'last name', 'user name', 'username', 
            'fullname', 'customer name', 'client name', 'person name', 'contact name',
            'firstname', 'lastname', 'first_name', 'last_name', 'full_name',
            'customer_name', 'client_name', 'person_name', 'contact_name'
          ];
          
          const phoneKeywords = [
            'mobile number', 'phone number', 'contact number', 'mobile', 'phone', 'contact',
            'mobilenumber', 'phonenumber', 'contactnumber', 'mobile_number', 'phone_number',
            'contact_number', 'cell', 'cell number', 'cellnumber', 'whatsapp', 'whatsapp number'
          ];
          
          // Try LLM first if available, otherwise use keyword matching
          let nameColumnName: string | null = null;
          let mobileColumnName: string | null = null;
          
          const llmResult = await identifyColumnsWithLLM(headers, parsed.data.slice(0, Math.min(10, parsed.data.length)));
          
          if (llmResult.nameColumn) {
            nameColumnName = llmResult.nameColumn;
          }
          if (llmResult.phoneColumn) {
            mobileColumnName = llmResult.phoneColumn;
          }
          
          // Fallback to keyword matching if LLM didn't find columns or wasn't available
          if (!nameColumnName || !mobileColumnName) {
            console.log('🔍 Using keyword matching to identify columns...');
            const nameColumnIndex = findColumn(headers, nameKeywords);
            const mobileColumnIndex = findColumn(headers, phoneKeywords);
            
            if (!nameColumnName && nameColumnIndex !== null) {
              nameColumnName = headers[nameColumnIndex];
              console.log('✅ Keyword matching found name column:', nameColumnName);
            }
            
            if (!mobileColumnName && mobileColumnIndex !== null) {
              mobileColumnName = headers[mobileColumnIndex];
              console.log('✅ Keyword matching found phone column:', mobileColumnName);
            }
          }
          
          const nameColumnIndex = nameColumnName ? headers.indexOf(nameColumnName) : null;
          const mobileColumnIndex = mobileColumnName ? headers.indexOf(mobileColumnName) : null;
          
          console.log('Final columns:', { 
            nameColumnIndex, 
            nameColumnName, 
            mobileColumnIndex, 
            mobileColumnName
          });

          console.log('Final columns:', { 
            nameColumnIndex, 
            nameColumnName, 
            mobileColumnIndex, 
            mobileColumnName, 
            headers,
            firstRow: parsed.data[0] 
          });

          if (!nameColumnName && !mobileColumnName) {
            console.warn('Could not find Name or Mobile Number columns', { headers });
            resolve([]);
            return;
          }

          // Extract data
          parsed.data.forEach((row: any, index: number) => {
            // Access row data using the actual header name from CSV
            // Also try trimmed version in case header has trailing spaces
            let nameValue = '';
            if (nameColumnName) {
              nameValue = row[nameColumnName] || row[nameColumnName.trim()] || '';
            }
            
            let mobileValue = '';
            if (mobileColumnName) {
              mobileValue = row[mobileColumnName] || row[mobileColumnName.trim()] || '';
            }
            
            const name = nameColumnName ? cleanValue(nameValue) : '';
            const mobile = mobileColumnName ? cleanMobileNumber(mobileValue) : '';

            // Debug first row
            if (index === 0) {
              console.log('First row data:', {
                rowKeys: Object.keys(row),
                nameColumnName,
                nameValue: nameValue,
                nameValueFromRow: nameColumnName ? row[nameColumnName] : undefined,
                mobileColumnName,
                mobileValue: mobileValue,
                mobileValueFromRow: mobileColumnName ? row[mobileColumnName] : undefined,
                cleanedName: name,
                cleanedMobile: mobile
              });
            }

            // Only add if we have at least one field
            if (name || mobile) {
              results.push({
                Name: name || '',
                'Mobile Number': mobile || '',
              });
            }
          });

          console.log(`Extracted ${results.length} leads from CSV`);
          resolve(results);
        } catch (error) {
          console.error('Error in CSV parsing complete callback:', error);
          reject(error);
        }
      },
      error: (error: unknown) => {
        console.error('CSV parsing error:', error);
        reject(error);
      },
    });
  });
}

/**
 * Extract Name and Mobile Number from Excel content
 * Supports both .xls (legacy Excel) and .xlsx (modern Excel) formats
 * @param excelContent - Base64-encoded Excel file content or ArrayBuffer/Uint8Array
 * @param fileName - Optional filename to detect format (.xls vs .xlsx)
 */
async function extractFromExcel(
  excelContent: string | ArrayBuffer | Uint8Array,
  fileName?: string
): Promise<ExtractedLead[]> {
  const results: ExtractedLead[] = [];

  try {
    let bytes: Uint8Array;
    
    // Handle different input types
    if (excelContent instanceof ArrayBuffer) {
      bytes = new Uint8Array(excelContent);
    } else if (excelContent instanceof Uint8Array) {
      bytes = excelContent;
    } else if (typeof excelContent === 'string') {
      // Try to decode as base64
      try {
        // Clean the base64 string (remove data URL prefix if present, whitespace, etc.)
        let cleanBase64 = excelContent.trim();
        
        // Remove data URL prefix if present (e.g., "data:application/vnd.ms-excel;base64,")
        if (cleanBase64.includes(',')) {
          cleanBase64 = cleanBase64.split(',')[1];
        }
        
        // Remove whitespace and newlines
        cleanBase64 = cleanBase64.replace(/\s/g, '');
        
        // Handle URL-safe base64 (replace - with + and _ with /)
        cleanBase64 = cleanBase64.replace(/-/g, '+').replace(/_/g, '/');
        
        // Add padding if needed (base64 strings must be multiple of 4)
        while (cleanBase64.length % 4 !== 0) {
          cleanBase64 += '=';
        }
        
        // Validate base64 format before decoding
        if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
          throw new Error('Invalid base64 characters detected');
        }
        
        // Decode base64 to binary string
        const binaryString = atob(cleanBase64);
        bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
      } catch (decodeError) {
        console.error('❌ Failed to decode base64 Excel content:', decodeError);
        // If base64 decode fails, try treating as binary string
        console.log('⚠️ Trying to convert string directly to bytes...');
        const encoder = new TextEncoder();
        bytes = encoder.encode(excelContent);
      }
    } else {
      throw new Error('Invalid Excel content type. Expected string (base64), ArrayBuffer, or Uint8Array.');
    }

    // Detect file format from filename or content
    const isXLS = fileName?.toLowerCase().endsWith('.xls') && !fileName.toLowerCase().endsWith('.xlsx');
    const fileFormat = isXLS ? 'xls' : 'xlsx';
    
    console.log(`📊 Reading Excel file (format: ${fileFormat}, size: ${bytes.length} bytes)`);

    // Parse Excel file - XLSX library automatically detects .xls and .xlsx formats
    // For .xls files, it uses the CFB (Compound File Binary) parser
    const workbook = XLSX.read(bytes, { 
      type: 'array',
      // Additional options for better compatibility with both formats
      cellDates: true,  // Parse dates
      cellNF: false,   // Don't parse number formats
      cellStyles: false, // Don't parse styles (faster)
      dense: false,    // Use sparse mode (better for large files)
    });
    
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      console.warn('⚠️ Excel file has no sheets');
      return results;
    }
    
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    
    if (!worksheet) {
      console.warn('⚠️ Excel file has no worksheet data');
      return results;
    }
    
    console.log(`✅ Successfully parsed ${fileFormat.toUpperCase()} file with ${workbook.SheetNames.length} sheet(s), using sheet: "${firstSheetName}"`);

    // Convert to JSON with header names
    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

    if (jsonData.length === 0) return results;

    // First row is headers
    const headers = (jsonData[0] || []).map((h: any) => String(h || '').trim());
    
    // Expanded keyword matching
    const nameKeywords = [
      'name', 'full name', 'first name', 'last name', 'user name', 'username', 
      'fullname', 'customer name', 'client name', 'person name', 'contact name',
      'firstname', 'lastname', 'first_name', 'last_name', 'full_name',
      'customer_name', 'client_name', 'person_name', 'contact_name'
    ];
    
    const phoneKeywords = [
      'mobile number', 'phone number', 'contact number', 'mobile', 'phone', 'contact',
      'mobilenumber', 'phonenumber', 'contactnumber', 'mobile_number', 'phone_number',
      'contact_number', 'cell', 'cell number', 'cellnumber', 'whatsapp', 'whatsapp number'
    ];
    
    console.log('Excel Headers found:', headers);

    // Try LLM first if available, otherwise use keyword matching
    let nameColumnIndex: number | null = null;
    let mobileColumnIndex: number | null = null;
    
    // Try LLM-based column identification (if Gemini API key is available)
    const llmResult = await identifyColumnsWithLLM(
      headers, 
      jsonData.slice(1, Math.min(11, jsonData.length)).map(row => {
        const rowObj: Record<string, any> = {};
        headers.forEach((header, idx) => {
          rowObj[header] = row[idx] || '';
        });
        return rowObj;
      })
    );
    
    if (llmResult.nameColumn) {
      nameColumnIndex = headers.indexOf(llmResult.nameColumn);
    }
    if (llmResult.phoneColumn) {
      mobileColumnIndex = headers.indexOf(llmResult.phoneColumn);
    }
    
    // Fallback to keyword matching if LLM didn't find columns or wasn't available
    if (nameColumnIndex === null || mobileColumnIndex === null) {
      console.log('🔍 Using keyword matching to identify columns...');
      const keywordNameIndex = findColumn(headers, nameKeywords);
      const keywordMobileIndex = findColumn(headers, phoneKeywords);
      
      if (nameColumnIndex === null && keywordNameIndex !== null) {
        nameColumnIndex = keywordNameIndex;
        console.log('✅ Keyword matching found name column:', headers[nameColumnIndex]);
      }
      
      if (mobileColumnIndex === null && keywordMobileIndex !== null) {
        mobileColumnIndex = keywordMobileIndex;
        console.log('✅ Keyword matching found phone column:', headers[mobileColumnIndex]);
      }
    }
    
    console.log('Final Excel columns:', { nameColumnIndex, mobileColumnIndex });

    if (nameColumnIndex === null && mobileColumnIndex === null) {
      console.warn('Could not find Name or Mobile Number columns', { headers });
      return results;
    }

    // Extract data from rows (skip header row)
    for (let i = 1; i < jsonData.length; i++) {
      const row = jsonData[i];
      if (!row || row.length === 0) continue;

      const name = nameColumnIndex !== null ? cleanValue(row[nameColumnIndex] || '') : '';
      const mobile = mobileColumnIndex !== null ? cleanMobileNumber(row[mobileColumnIndex] || '') : '';

      // Only add if we have at least one field
      if (name || mobile) {
        results.push({
          Name: name || '',
          'Mobile Number': mobile || '',
        });
      }
    }
    
    console.log(`Extracted ${results.length} leads from Excel`);
  } catch (error: unknown) {
    console.error('Excel parsing error:', error);
    throw error;
  }

  return results;
}

/**
 * Find column index by matching keywords (case-insensitive, flexible matching)
 */
function findColumn(headers: string[], keywords: string[]): number | null {
  for (let i = 0; i < headers.length; i++) {
    const header = String(headers[i] || '').trim(); // Trim spaces from header
    const normalizedHeader = header.toLowerCase().replace(/[\s_-]/g, '');
    
    for (const keyword of keywords) {
      const normalizedKeyword = keyword.toLowerCase().replace(/[\s_-]/g, '');
      
      // Check for exact match or contains match
      if (normalizedHeader === normalizedKeyword || 
          normalizedHeader.includes(normalizedKeyword) ||
          normalizedKeyword.includes(normalizedHeader)) {
        console.log(`Matched header "${header}" with keyword "${keyword}"`);
        return i;
      }
    }
  }
  return null;
}

/**
 * Clean and normalize value
 */
function cleanValue(value: any): string {
  if (!value) return '';
  // Convert to string, trim whitespace, and remove any quotes/apostrophes from edges
  let cleaned = String(value).trim();
  // Remove leading/trailing quotes if present
  cleaned = cleaned.replace(/^["']|["']$/g, '');
  return cleaned;
}

/**
 * Clean and normalize mobile number
 */
function cleanMobileNumber(value: any): string {
  if (!value) return '';
  
  // Convert to string and remove all non-digits
  let cleaned = String(value).replace(/\D/g, '');
  
  // Handle common formats:
  // - Remove country code (91 for India)
  if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.substring(2);
  }
  
  // - Remove leading zero
  if (cleaned.startsWith('0') && cleaned.length === 11) {
    cleaned = cleaned.substring(1);
  }
  
  // Return cleaned number (allow 10+ digits, keep as string)
  // Only return if it's a reasonable length (10-15 digits)
  if (cleaned.length >= 10 && cleaned.length <= 15) {
    return cleaned;
  }
  
  return '';
}

