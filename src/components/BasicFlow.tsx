'use client';

import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { UploadZone } from '@/components/UploadZone';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { AlertTriangle, Download, Upload, FileSpreadsheet, ArrowRight, CloudUpload, CheckCircle2 } from 'lucide-react';
import { SCHEMA_COLUMNS, CONTACT_BULK_UPLOAD_COLUMNS, type ProcessingResult, type MasterDataComparisonResult } from '@/types';
import { downloadFile, normalizeMakeModel } from '@/lib/utils';
import { canonicalizeMakeName, matchMakeInText, getKnownMakes } from '@/lib/make-aliases';

const KNOWN_MAKES = getKnownMakes();
import { sanitizeText } from '@/lib/file-processor';

type DataSource = 'olx' | 'cardekho' | 'gaadi' | 'igwheels' | 'carwale' | 'cartrade' | 'cars24' | 'spinny' | 'droom' | 'justdial' | 'other';

export function BasicFlow() {
  const [file, setFile] = useState<File | null>(null);
  const [dataSource, setDataSource] = useState<DataSource | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [comparisonResult, setComparisonResult] = useState<MasterDataComparisonResult | null>(null);
  const [showDownloadSuccess, setShowDownloadSuccess] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentStep, setCurrentStep] = useState<string>('');

  const handleFileSelect = (f: File) => {
    setFile(f);
    setError(null);
    setResult(null);
    setComparisonResult(null);
  };


  const canProcess = useMemo(() => !!file, [file]);

  // Helper function to update progress
  const updateProgress = (percentage: number, step: string) => {
    setProgress(percentage);
    setCurrentStep(step);
  };

  async function resolveCanonicalForRows(rows: any[]): Promise<Record<string, { make_name?: string; model_name?: string }>> {
    if (!rows || rows.length === 0) return {};
    
    // OPTIMIZATION: Use already-computed comparison results if available
    // This prevents duplicate API calls during download/export
    if (comparisonResult && comparisonResult.normalized_data && comparisonResult.normalized_data.length > 0) {
      console.log('✅ Using cached comparison results (avoiding duplicate API call)');
      
      // Transform cached comparison results to match expected format
      const mapping: Record<string, { make_name?: string; model_name?: string }> = {};
      const normalizedData = comparisonResult.normalized_data as any[];
      
      for (const row of normalizedData) {
        const nm = normalizeMakeModel(row['Make*'] || row['Make'] || '');
        const nmo = normalizeMakeModel(row['Model'] || row['Model*'] || '');
        const key = `${nm}|${nmo}`;
        
        if (key && !mapping[key]) {
          mapping[key] = {
            make_name: row['Make*'] || row['Make'] || undefined,
            model_name: row['Model'] || row['Model*'] || undefined,
          };
        }
      }
      
      return mapping;
    }
    
    // Fallback: Only call API if comparison results not available
    console.warn('⚠️ Comparison results not cached, calling API (this should be rare)');
    try {
      const resp = await fetch('/api/compare-master-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ normalized_data: rows }),
      });
      
      if (!resp.ok) {
        console.warn('Master data comparison failed, using original values');
        return {};
      }
      
      const json = await resp.json();
      if (!json.success || !json.data?.normalized_data) {
        console.warn('Master data comparison returned no data, using original values');
        return {};
      }
      
      // Transform response to match expected format: { "key": { make_name, model_name } }
      const mapping: Record<string, { make_name?: string; model_name?: string }> = {};
      const normalizedData = json.data.normalized_data as any[];
      
      for (const row of normalizedData) {
        const nm = normalizeMakeModel(row['Make*'] || row['Make'] || '');
        const nmo = normalizeMakeModel(row['Model'] || row['Model*'] || '');
        const key = `${nm}|${nmo}`;
        
        if (key && !mapping[key]) {
          mapping[key] = {
            make_name: row['Make*'] || row['Make'] || undefined,
            model_name: row['Model'] || row['Model*'] || undefined,
          };
        }
      }
      
      return mapping;
    } catch (error) {
      console.error('Error in resolveCanonicalForRows:', error);
      return {}; // Return empty map on error - code will use original values
    }
  }

  async function processFile() {
    if (!file) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);
    setComparisonResult(null);
    setShowDownloadSuccess(false); // Reset success message
    setProgress(0);
    setCurrentStep('Starting...');
    try {
      // Step 1: Upload & Read File (0-10%)
      updateProgress(0, 'Reading file...');
      // Start incremental progress updates during API call
      let uploadProgress = 0;
      let uploadInterval: NodeJS.Timeout | null = setInterval(() => {
        uploadProgress += 1;
        if (uploadProgress < 10) {
          updateProgress(uploadProgress, `Reading file... (${uploadProgress}%)`);
        } else {
          if (uploadInterval) {
            clearInterval(uploadInterval);
            uploadInterval = null;
          }
        }
      }, 150);
      
      // Use the same upload endpoint as Advanced to get consistent sheet parsing
      const form = new FormData();
      form.append('file', file);
      form.append('readAll', 'true');
      const upResp = await fetch('/api/upload', { method: 'POST', body: form });
      
      // Clear interval once API call completes
      if (uploadInterval) {
        clearInterval(uploadInterval);
        uploadInterval = null;
      }
      
      if (!upResp.ok) throw new Error(await upResp.text());
      const upJson = await upResp.json();
      if (!upJson.success) throw new Error(upJson.error || 'Upload failed');
      const fullData: any[][] = upJson.data.preview_data as any[][];
      updateProgress(10, 'File read successfully');

      const preview = fullData.slice(0, Math.min(50, fullData.length));

      // Step 2: AI Profiling (10-25%)
      updateProgress(10, 'AI analyzing file structure...');
      // Start incremental progress updates during API call
      let profilingProgress = 10;
      let profilingInterval: NodeJS.Timeout | null = setInterval(() => {
        profilingProgress += 1;
        if (profilingProgress < 25) {
          updateProgress(profilingProgress, `AI analyzing file structure... (${profilingProgress}%)`);
        } else {
          if (profilingInterval) {
            clearInterval(profilingInterval);
            profilingInterval = null;
          }
        }
      }, 200);
      
      let profile: { header_row_index: number; columns: string[]; field_map: Record<string, string> };
      try {
        // Profile using server endpoint
        const profResp = await fetch('/api/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preview_data: preview }),
        });
        
        // Clear interval once API call completes
        if (profilingInterval) {
          clearInterval(profilingInterval);
          profilingInterval = null;
        }
        
        if (!profResp.ok) throw new Error(await profResp.text());
        const profJson = await profResp.json();
        if (!profJson.success) throw new Error(profJson.error || 'Profile failed');
        profile = profJson.data as { header_row_index: number; columns: string[]; field_map: Record<string, string> };
        updateProgress(25, 'File structure analyzed');
        
        // Debug: Check if date field was detected
        console.log('📅 Profile field_map.date:', profile.field_map?.date || 'NOT FOUND');
        console.log('📅 Profile columns:', profile.columns);
        console.log('📅 Full field_map:', profile.field_map);
      } catch (profileError) {
        // Re-throw to be caught by outer catch
        throw profileError;
      }

        // Build vendor row objects from fullData using profile header index
      const headerIdx = Math.max(0, profile.header_row_index || 0);
      const headerRow = (fullData[headerIdx] && fullData[headerIdx].length > 0) ? fullData[headerIdx] : (profile.columns || []);
      // Ensure unique, stable header names (matches Advanced flow)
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
      
      // Step 3: Building Rows (25-30%)
      updateProgress(25, 'Building data rows...');
      let buildingProgress = 25;
      const totalRowsToBuild = fullData.length - headerIdx - 1;
      const buildingIntervalMs = Math.max(50, Math.min(200, Math.floor(totalRowsToBuild / 10)));
      let buildingInterval: NodeJS.Timeout | null = setInterval(() => {
        buildingProgress += 1;
        if (buildingProgress < 30) {
          updateProgress(buildingProgress, `Building data rows... (${buildingProgress}%)`);
        } else {
          if (buildingInterval) {
            clearInterval(buildingInterval);
            buildingInterval = null;
          }
        }
      }, buildingIntervalMs);
      
      const rows: Record<string, string>[] = [];
      for (let i = headerIdx + 1; i < fullData.length; i++) {
        const r = fullData[i] || [];
        const obj: Record<string, string> = {};
        headers.forEach((h: any, idx: number) => {
          obj[String(h)] = sanitizeText(r[idx]);
        });
        const hasAny = Object.values(obj).some(v => String(v).trim().length > 0);
        if (hasAny) rows.push(obj);
      }
      
      // Clear interval once building completes
      if (buildingInterval) {
        clearInterval(buildingInterval);
        buildingInterval = null;
      }
      updateProgress(30, 'Rows built');
      
      // Debug: Check first row for date values
      if (rows.length > 0) {
        console.log('📅 First vendor row keys:', Object.keys(rows[0]));
        console.log('📅 First vendor row sample:', Object.fromEntries(Object.entries(rows[0]).slice(0, 10)));
        // Check for date-like columns
        const dateLikeColumns = Object.keys(rows[0]).filter(key => 
          /date|Date|DATE|added|Added|created|Created|timestamp|Timestamp/i.test(key)
        );
        console.log('📅 Date-like columns found:', dateLikeColumns);
        if (dateLikeColumns.length > 0) {
          dateLikeColumns.forEach(col => {
            console.log(`📅 Column "${col}" value:`, rows[0][col]);
          });
        }
      }

      // Client-side dedup (same key as Advanced: phone|email|make|model)
      const fieldMap = profile.field_map || {};
      const phoneCol = fieldMap.phone || 'phone';
      const emailCol = fieldMap.email || 'email';
      const makeCol = fieldMap.make || 'make';
      const modelCol = fieldMap.model || 'model';
      // Step 4: Deduplication (30-35%)
      updateProgress(30, 'Removing duplicates...');
      let dedupProgress = 30;
      const dedupIntervalMs = Math.max(50, Math.min(150, Math.floor(rows.length / 10)));
      let dedupInterval: NodeJS.Timeout | null = setInterval(() => {
        dedupProgress += 1;
        if (dedupProgress < 35) {
          updateProgress(dedupProgress, `Removing duplicates... (${dedupProgress}%)`);
        } else {
          if (dedupInterval) {
            clearInterval(dedupInterval);
            dedupInterval = null;
          }
        }
      }, dedupIntervalMs);
      
      const norm = (v: any) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const keyFor = (r: Record<string, string>) => [norm(r[phoneCol]), norm(r[emailCol]), norm(r[makeCol]), norm(r[modelCol])].join('|');
      const dedupMap = new Map<string, Record<string, string>>();
      for (const row of rows) {
        const key = keyFor(row);
        if (!dedupMap.has(key)) dedupMap.set(key, row);
      }
      const dedupedRows = Array.from(dedupMap.values());
      
      // Clear interval once deduplication completes
      if (dedupInterval) {
        clearInterval(dedupInterval);
        dedupInterval = null;
      }
      updateProgress(35, `Removed ${rows.length - dedupedRows.length} duplicates`);

      // CRITICAL FIX: If field_map.date is missing but "Added Date" column exists, add it
      if (!profile.field_map.date && rows.length > 0 && rows[0]['Added Date']) {
        console.log('📅 CLIENT-SIDE FIX: Adding "Added Date" to field_map.date');
        profile.field_map.date = 'Added Date';
      }
      
      // Step 5: AI Normalization (35-60%)
      updateProgress(35, 'AI normalizing data...');
      // Start incremental progress updates during API call
      let normalizationProgress = 35;
      const normalizationIntervalMs = Math.max(150, Math.min(400, Math.floor(dedupedRows.length / 5)));
      let normalizationInterval: NodeJS.Timeout | null = setInterval(() => {
        normalizationProgress += 1;
        if (normalizationProgress < 60) {
          updateProgress(normalizationProgress, `AI normalizing data... (${normalizationProgress}%)`);
        } else {
          if (normalizationInterval) {
            clearInterval(normalizationInterval);
            normalizationInterval = null;
          }
        }
      }, normalizationIntervalMs);
      
      let processing: ProcessingResult;
      try {
        // Normalize via existing endpoint (same as Advanced)
        const normResp = await fetch('/api/normalize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: dedupedRows, field_map: profile.field_map, target_headers: SCHEMA_COLUMNS }),
        });
        
        // Clear interval once API call completes
        if (normalizationInterval) {
          clearInterval(normalizationInterval);
          normalizationInterval = null;
        }
        
        if (!normResp.ok) throw new Error(await normResp.text());
        const normJson = await normResp.json();
        if (!normJson.success) throw new Error(normJson.error || 'Normalization failed');
        processing = normJson.data;
        updateProgress(60, 'Data normalized');
      } catch (normalizationError) {
        // Clear interval on error
        if (normalizationInterval) {
          clearInterval(normalizationInterval);
          normalizationInterval = null;
        }
        throw normalizationError;
      }
      
      // Step 6: Date Extraction (60-70%)
      updateProgress(60, 'Extracting dates...');
      // Start incremental progress for date extraction
      let dateProgress = 60;
      const dateTotalRows = processing.normalized_data?.length || 0;
      let dateInterval: NodeJS.Timeout | null = null;
      if (dateTotalRows > 0) {
        const dateIntervalMs = Math.max(50, Math.min(200, Math.floor(dateTotalRows / 20)));
        dateInterval = setInterval(() => {
          dateProgress += 1;
          if (dateProgress < 70) {
            updateProgress(dateProgress, `Extracting dates... (${dateProgress}%)`);
          } else {
            if (dateInterval) {
              clearInterval(dateInterval);
              dateInterval = null;
            }
          }
        }, dateIntervalMs);
      }
      
      // CRITICAL FIX: Extract dates from vendor data if AI missed them
      if (processing.normalized_data && processing.normalized_data.length > 0) {
        console.log('📅 CLIENT-SIDE: Checking if dates need to be extracted...');
        
        // Find date column: first check profile, then search vendor data for date-like columns
        let dateCol = profile.field_map?.date;
        
        if (!dateCol && rows.length > 0) {
          // Search for ANY column that contains date values (not just date-like column names)
          // This ensures we catch dates even in columns with unexpected names
          console.log('📅 CLIENT-SIDE: Scanning ALL columns for date values...');
          
          // First, try columns with date-like names
          const dateLikeColumns = Object.keys(rows[0]).filter(key => 
            /date|Date|DATE|added|Added|created|Created|timestamp|Timestamp|creation|Creation|time|Time|TIME/i.test(key)
          );
          
          // Then, scan ALL columns (including those without date-like names)
          const allColumns = Object.keys(rows[0]);
          
          // Combine both lists, prioritizing date-like column names
          const columnsToCheck = [...new Set([...dateLikeColumns, ...allColumns])];
          
          if (columnsToCheck.length > 0) {
            // Try to find a column that actually contains date values
            for (const col of columnsToCheck) {
              // Check first few rows to see if this column has date-like values
              let hasDateValues = false;
              let dateValueCount = 0;
              
              for (let i = 0; i < Math.min(10, rows.length); i++) {
                const value = rows[i]?.[col];
                if (value && String(value).trim()) {
                  const dateStr = String(value).trim();
                  // Check if it looks like a date (DD-MM-YYYY, YYYY-MM-DD, Excel serial numbers, etc.)
                  if (/^\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}/.test(dateStr) || 
                      /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}/.test(dateStr) ||
                      /^\d{1,2}[-\/]\w{3}[-\/]\d{4}/i.test(dateStr) ||
                      /^\d{1,2}\s+\w{3}\s+\d{4}/i.test(dateStr) ||
                      (/^\d+$/.test(dateStr) && parseInt(dateStr) >= 1 && parseInt(dateStr) <= 50000)) {
                    hasDateValues = true;
                    dateValueCount++;
                    if (dateValueCount >= 2) break; // Found enough dates to confirm
                  }
                }
              }
              
              if (hasDateValues && dateValueCount >= 1) {
                dateCol = col;
                console.log(`📅 CLIENT-SIDE: Found date column "${col}" with ${dateValueCount} date value(s) by scanning vendor data`);
                break;
              }
            }
            
            // If no column with date values found, use the first date-like column name as fallback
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
        
        const hasDateCol = rows.length > 0 && rows[0][dateCol];
        
        if (hasDateCol) {
          console.log(`📅 CLIENT-SIDE: Found date column "${dateCol}", extracting dates...`);
          // Helper function to format date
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
              // Get corresponding vendor row (normalization preserves order)
              const vendorRow = idx < dedupedRows.length ? dedupedRows[idx] : null;
              
              if (vendorRow && vendorRow[dateCol]) {
                const dateValue = vendorRow[dateCol];
                const formattedDate = formatDate(dateValue);
                if (formattedDate) {
                  normalizedRow[contactDateHeader] = formattedDate;
                  console.log(`📅 CLIENT-SIDE: Extracted date for row ${idx}: "${dateValue}" → "${formattedDate}"`);
                } else {
                  console.log(`📅 CLIENT-SIDE: Failed to format date "${dateValue}" for row ${idx}`);
                }
              } else {
                console.log(`📅 CLIENT-SIDE: No date found for row ${idx} (vendorRow: ${!!vendorRow}, dateCol: ${dateCol})`);
              }
            }
            return normalizedRow;
          });
          
          // Update ready_data and review_data too
          if (processing.ready_data) {
            processing.ready_data = processing.ready_data.map((row: any, idx: number) => {
              const originalIdx = processing.normalized_data.findIndex((r: any) => r === row);
              if (originalIdx >= 0) {
                return processing.normalized_data[originalIdx];
              }
              return row;
            });
          }
        }
      }
      updateProgress(70, 'Dates extracted');
      
      // Step 7: Make/Model Splitting (70-80%)
      updateProgress(70, 'Splitting make and model...');
      // Start incremental progress for make/model splitting
      let makeModelProgress = 70;
      const makeModelTotalRows = processing.normalized_data?.length || 0;
      let makeModelInterval: NodeJS.Timeout | null = null;
      if (makeModelTotalRows > 0) {
        const makeModelIntervalMs = Math.max(80, Math.min(250, Math.floor(makeModelTotalRows / 15)));
        makeModelInterval = setInterval(() => {
          makeModelProgress += 1;
          if (makeModelProgress < 80) {
            updateProgress(makeModelProgress, `Splitting make and model... (${makeModelProgress}%)`);
          } else {
            if (makeModelInterval) {
              clearInterval(makeModelInterval);
              makeModelInterval = null;
            }
          }
        }, makeModelIntervalMs);
      }
      
      // CRITICAL FIX: Enforce make/model split on client-side (ensures splitting happens even if server-side failed)
      if (processing.normalized_data && processing.normalized_data.length > 0 && dedupedRows.length > 0) {
        console.log('🔧 CLIENT-SIDE: Enforcing make/model split...');
        const modelCol = profile.field_map?.model || 'model';
        
        // Helper function to split make/model
        const splitMakeModel = (value: string): { make: string | null; model: string | null } => {
          if (!value || !value.trim()) {
            return { make: null, model: null };
          }
          
          const trimmedValue = value.trim();
          const lowerValue = trimmedValue.toLowerCase();
          
          const detected = matchMakeInText(trimmedValue);
          if (detected && detected.start === 0) {
            const modelPart = trimmedValue.substring(detected.end).trim();
            if (modelPart) {
                return {
                make: canonicalizeMakeName(detected.canonical),
                model: modelPart,
                };
              }
            }
            
          for (const manufacturer of KNOWN_MAKES) {
            const lowerManufacturer = manufacturer.toLowerCase();
            if (lowerValue.startsWith(lowerManufacturer) && trimmedValue.length > manufacturer.length) {
              const remainder = trimmedValue.substring(manufacturer.length).trim();
              if (remainder) {
                  return {
                  make: canonicalizeMakeName(manufacturer),
                  model: remainder,
                  };
              }
            }
          }
          
          return { make: null, model: null };
        };
        
        let splitCount = 0;
        
        // Create a map to match normalized rows with vendor rows by phone number (more reliable than index)
        const vendorRowMap = new Map<string, Record<string, any>>();
        const phoneCol = profile.field_map?.phone || 'phone';
        dedupedRows.forEach((vendorRow: any) => {
          const phone = vendorRow[phoneCol] ? String(vendorRow[phoneCol]).replace(/\D/g, '').slice(-10) : '';
          if (phone) {
            vendorRowMap.set(phone, vendorRow);
          }
        });
        
        // First pass: collect all rows that need Make lookup from master data
        const rowsNeedingMakeLookup: Array<{ idx: number; model: string; row: any }> = [];
        
        processing.normalized_data = processing.normalized_data.map((normalizedRow: any, idx: number) => {
          // Try to find vendor row by phone number first (more reliable)
          let vendorRow: Record<string, any> | undefined;
          const normalizedPhone = normalizedRow['Mobile Number*'] ? String(normalizedRow['Mobile Number*']).replace(/\D/g, '').slice(-10) : '';
          if (normalizedPhone && vendorRowMap.has(normalizedPhone)) {
            vendorRow = vendorRowMap.get(normalizedPhone);
          } else {
            // Fallback to index-based matching
            vendorRow = dedupedRows[idx];
          }
          
          if (!vendorRow) {
            console.log(`⚠️ CLIENT-SIDE: No vendor row found for normalized row ${idx} (phone: ${normalizedPhone || 'none'})`);
            return normalizedRow;
          }
          
          // Get vendor model value
          let vendorModelValue = '';
          if (modelCol && vendorRow[modelCol]) {
            vendorModelValue = String(vendorRow[modelCol]).trim();
          } else {
            // Try case-insensitive match
            const modelColLower = modelCol.toLowerCase();
            for (const [key, value] of Object.entries(vendorRow)) {
              if (key.toLowerCase() === modelColLower && value) {
                vendorModelValue = String(value).trim();
                break;
              }
            }
          }
          
          // Log if vendor model value is missing
          if (!vendorModelValue) {
            console.log(`⚠️ CLIENT-SIDE: No vendor model value found for row ${idx} (modelCol: "${modelCol}", vendorRow keys: ${Object.keys(vendorRow).join(', ')})`);
          }
          
          const currentMake = String(normalizedRow['Make*'] || '').trim();
          const currentModel = String(normalizedRow['Model'] || '').trim();
          
          // Check vendor model value first (most reliable)
          if (vendorModelValue) {
            const vendorSplit = splitMakeModel(vendorModelValue);
            if (vendorSplit.make && vendorSplit.model) {
              // Always set Make if empty or if Model contains the make
              const makeNeedsSet = !currentMake || 
                currentMake === '' ||
                (currentModel && currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()));
              
              if (makeNeedsSet) {
                normalizedRow['Make*'] = vendorSplit.make;
                splitCount++;
              }
              
              // Always fix Model if it contains make or matches vendor value
              const modelNeedsFix = !currentModel || 
                currentModel === '' ||
                currentModel.toLowerCase().includes(vendorSplit.make.toLowerCase()) ||
                currentModel === vendorModelValue ||
                currentModel.toLowerCase() === vendorModelValue.toLowerCase();
              
              if (modelNeedsFix) {
                normalizedRow['Model'] = vendorSplit.model;
              }
              
              if (makeNeedsSet || modelNeedsFix) {
                console.log(`🔧 CLIENT-SIDE: Split row ${idx}: "${vendorModelValue}" → Make="${vendorSplit.make}", Model="${vendorSplit.model}"`);
              }
            }
          }
          
          // Also check current Model value if Make is still empty (even if vendor value was checked)
          // This handles cases where vendor value doesn't contain make but normalized Model does
          if (!normalizedRow['Make*'] || normalizedRow['Make*'].trim() === '') {
            if (currentModel) {
              const modelSplit = splitMakeModel(currentModel);
              if (modelSplit.make && modelSplit.model) {
                normalizedRow['Make*'] = modelSplit.make;
                normalizedRow['Model'] = modelSplit.model;
                splitCount++;
                console.log(`🔧 CLIENT-SIDE: Split row ${idx} from Model: "${currentModel}" → Make="${modelSplit.make}", Model="${modelSplit.model}"`);
              } else {
                // If Model doesn't contain make, collect for batch master data lookup
                const modelToLookup = currentModel || vendorModelValue;
                if (modelToLookup) {
                  rowsNeedingMakeLookup.push({ idx, model: modelToLookup, row: normalizedRow });
                }
              }
            }
          }
          
          // Final check: if Model still contains make name, split it
          const finalModel = String(normalizedRow['Model'] || '').trim();
          const finalMake = String(normalizedRow['Make*'] || '').trim();
          if (finalModel && finalMake) {
            // Check if Model still contains the Make name (shouldn't happen, but double-check)
            if (finalModel.toLowerCase().includes(finalMake.toLowerCase()) && finalModel !== finalMake) {
              const modelSplit = splitMakeModel(finalModel);
              if (modelSplit.make && modelSplit.model && modelSplit.make.toLowerCase() === finalMake.toLowerCase()) {
                normalizedRow['Model'] = modelSplit.model;
                console.log(`🔧 CLIENT-SIDE: Fixed Model for row ${idx}: "${finalModel}" → "${modelSplit.model}" (removed make)`);
              }
            }
          }
          
          return normalizedRow;
        });
        
        // Second pass: Batch lookup Make from master data for rows that need it
        if (rowsNeedingMakeLookup.length > 0) {
          console.log(`🔍 CLIENT-SIDE: Looking up Make from master data for ${rowsNeedingMakeLookup.length} row(s)...`);
          
          try {
            // Use the existing compare-master-data API which already has master data lookup
            // We'll call it with just the rows that need Make lookup
            const lookupRows = rowsNeedingMakeLookup.map(item => item.row);
            const lookupResp = await fetch('/api/compare-master-data', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ normalized_data: lookupRows }),
            });
            
            if (lookupResp.ok) {
              const lookupData = await lookupResp.json();
              if (lookupData.success && lookupData.normalized_data) {
                // Update the rows with Make from master data
                lookupData.normalized_data.forEach((normalizedRow: any, lookupIdx: number) => {
                  const originalIdx = rowsNeedingMakeLookup[lookupIdx].idx;
                  const originalRow = processing.normalized_data[originalIdx];
                  
                  // If master data found a Make, use it
                  if (normalizedRow['Make*'] && !originalRow['Make*']) {
                    processing.normalized_data[originalIdx]['Make*'] = normalizedRow['Make*'];
                    splitCount++;
                    console.log(`🔧 CLIENT-SIDE: Found Make="${normalizedRow['Make*']}" from master data for Model="${rowsNeedingMakeLookup[lookupIdx].model}" (row ${originalIdx})`);
                  }
                });
              }
            }
          } catch (error) {
            console.log(`⚠️ CLIENT-SIDE: Master data lookup failed:`, error);
          }
        }
        
        // Update ready_data and review_data too
        if (processing.ready_data) {
          processing.ready_data = processing.ready_data.map((row: any) => {
            const originalIdx = processing.normalized_data.findIndex((r: any) => 
              r['Mobile Number*'] === row['Mobile Number*'] && 
              r['First Name*'] === row['First Name*']
            );
            if (originalIdx >= 0) {
              return processing.normalized_data[originalIdx];
            }
            return row;
          });
        }
        
        if (processing.review_data) {
          processing.review_data = processing.review_data.map((row: any) => {
            const originalIdx = processing.normalized_data.findIndex((r: any) => 
              r['Mobile Number*'] === row['Mobile Number*'] && 
              r['First Name*'] === row['First Name*']
            );
            if (originalIdx >= 0) {
              return processing.normalized_data[originalIdx];
            }
            return row;
          });
        }
        
        if (splitCount > 0) {
          console.log(`✅ CLIENT-SIDE: Split make/model for ${splitCount} row(s)`);
        }
      }
      
      // Clear make/model interval and set final progress
      if (makeModelInterval) {
        clearInterval(makeModelInterval);
        makeModelInterval = null;
      }
      updateProgress(80, 'Make/model split complete');
      
      // Step 8: Source Assignment (80-85%)
      updateProgress(80, 'Setting source information...');
      // Start incremental progress for source assignment
      let sourceProgress = 80;
      const sourceTotalRows = processing.normalized_data?.length || 0;
      let sourceInterval: NodeJS.Timeout | null = null;
      if (sourceTotalRows > 0) {
        const sourceIntervalMs = Math.max(50, Math.min(150, Math.floor(sourceTotalRows / 20)));
        sourceInterval = setInterval(() => {
          sourceProgress += 1;
          if (sourceProgress < 85) {
            updateProgress(sourceProgress, `Setting source information... (${sourceProgress}%)`);
          } else {
            if (sourceInterval) {
              clearInterval(sourceInterval);
              sourceInterval = null;
            }
          }
        }, sourceIntervalMs);
      }
      
      // POST-PROCESSING: Set Source* and Sub Source* columns
      if (processing.normalized_data && processing.normalized_data.length > 0) {
        const sourceColumn = 'Source*';
        const subSourceColumn = 'Sub Source*';
        
        // Map data source to Sub Source value
        const getSubSourceValue = (ds: DataSource | null): string => {
          if (!ds) return '';
          switch (ds) {
            case 'olx': return 'OLX';
            case 'cardekho': return 'CarDekho';
            case 'gaadi': return 'Gaadi';
            case 'igwheels': return 'igWheels';
            case 'carwale': return 'CarWale';
            case 'cartrade': return 'CarTrade';
            case 'cars24': return 'Cars24';
            case 'spinny': return 'Spinny';
            case 'droom': return 'Droom';
            case 'justdial': return 'JustDial';
            case 'other': return 'Other';
            default: return '';
          }
        };
        
        const subSourceValue = getSubSourceValue(dataSource);
        let replacedCount = 0;
        let setCount = 0;
        let subSourceSetCount = 0;
        
        processing.normalized_data = processing.normalized_data.map((row: any) => {
          // Set Source* to "Digital" if missing or "Online"
          const currentSource = row[sourceColumn];
          if (!currentSource || currentSource === '' || currentSource === 'Online' || String(currentSource).trim() === '' || currentSource === undefined) {
            row[sourceColumn] = 'Digital';
            if (currentSource === 'Online') {
              replacedCount++;
            } else {
              setCount++;
            }
          }
          
          // Set Sub Source* from selected data source
          if (subSourceValue && (!row[subSourceColumn] || row[subSourceColumn].trim() === '' || row[subSourceColumn] === undefined)) {
            row[subSourceColumn] = subSourceValue;
            subSourceSetCount++;
          }
          
          return row;
        });
        
        // Update ready_data if it exists
        if (processing.ready_data) {
          processing.ready_data = processing.ready_data.map((row: any) => {
            const currentSource = row[sourceColumn];
            if (!currentSource || currentSource === '' || currentSource === 'Online' || String(currentSource).trim() === '' || currentSource === undefined) {
              row[sourceColumn] = 'Digital';
            }
            if (subSourceValue && (!row[subSourceColumn] || row[subSourceColumn].trim() === '' || row[subSourceColumn] === undefined)) {
              row[subSourceColumn] = subSourceValue;
            }
            return row;
          });
        }
        
        // Update review_data if it exists
        if (processing.review_data) {
          processing.review_data = processing.review_data.map((row: any) => {
            const currentSource = row[sourceColumn];
            if (!currentSource || currentSource === '' || currentSource === 'Online' || String(currentSource).trim() === '' || currentSource === undefined) {
              row[sourceColumn] = 'Digital';
            }
            if (subSourceValue && (!row[subSourceColumn] || row[subSourceColumn].trim() === '' || row[subSourceColumn] === undefined)) {
              row[subSourceColumn] = subSourceValue;
            }
            return row;
          });
        }
        
        if (replacedCount > 0) {
          console.log(`🔄 Replaced "Online" with "Digital" in Source* column for ${replacedCount} row(s)`);
        }
        if (setCount > 0) {
          console.log(`✅ Set Source* to "Digital" for ${setCount} row(s) (was missing/empty)`);
        }
        if (subSourceSetCount > 0) {
          console.log(`✅ Set Sub Source* to "${subSourceValue}" for ${subSourceSetCount} row(s)`);
        }
      }
      
      // Clear interval once source assignment completes
      if (sourceInterval) {
        clearInterval(sourceInterval);
        sourceInterval = null;
      }
      updateProgress(85, 'Source information set');
      
      setResult(processing);

      // Step 9: Master Data Comparison (85-95%)
      updateProgress(85, 'Comparing with master data...');
      // BASIC MODE: Auto-compare with master data after LLM processing
      console.log('🔄 Basic Mode: Auto-comparing with master data...');
      
      // Start incremental progress updates during API call
      const totalRows = processing.normalized_data.length;
      let currentProgress = 85;
      let progressInterval: NodeJS.Timeout | null = null;
      
      // Calculate interval based on row count (faster for smaller files, slower for larger)
      const intervalMs = Math.max(100, Math.min(500, Math.floor(totalRows / 2)));
      
      progressInterval = setInterval(() => {
        currentProgress += 1;
        if (currentProgress < 95) {
          updateProgress(currentProgress, `Comparing with master data... (${currentProgress}%)`);
        } else {
          if (progressInterval) {
            clearInterval(progressInterval);
            progressInterval = null;
          }
        }
      }, intervalMs);
      
      try {
        const compareResp = await fetch('/api/compare-master-data', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            normalized_data: processing.normalized_data
          }),
        });

        // Clear the interval once API call completes
        if (progressInterval) {
          clearInterval(progressInterval);
          progressInterval = null;
        }

        if (!compareResp.ok) {
          throw new Error('Failed to compare with master data');
        }

        const compareData = await compareResp.json();
        if (compareData.success) {
          const comparisonData = compareData.data;
          
          // CRITICAL: Apply Source* replacement to comparison data as well
          if (comparisonData.normalized_data && comparisonData.normalized_data.length > 0) {
            const sourceColumn = 'Source*';
            let replacedCount = 0;
            
            comparisonData.normalized_data = comparisonData.normalized_data.map((row: any) => {
              if (row[sourceColumn] === 'Online') {
                row[sourceColumn] = 'Digital';
                replacedCount++;
              }
              return row;
            });
            
            if (replacedCount > 0) {
              console.log(`🔄 Applied "Online" → "Digital" replacement to comparison data: ${replacedCount} row(s)`);
            }
          }
          
          setComparisonResult(comparisonData);
          console.log('✅ Master data comparison completed:', comparisonData.comparison_stats);
          updateProgress(95, 'Master data comparison complete');
          
          // Step 10: Preparing Download (95-100%)
          updateProgress(95, 'Preparing download...');
          // Start incremental progress for download preparation
          let downloadProgress = 95;
          let downloadInterval: NodeJS.Timeout | null = setInterval(() => {
            downloadProgress += 1;
            if (downloadProgress < 100) {
              updateProgress(downloadProgress, `Preparing download... (${downloadProgress}%)`);
            } else {
              if (downloadInterval) {
                clearInterval(downloadInterval);
                downloadInterval = null;
              }
            }
          }, 100);
          
          // BASIC MODE: Auto-download after comparison
          console.log('📥 Basic Mode: Triggering auto-download in 500ms...');
          // Capture result in closure to prevent Fast Refresh from clearing it
          const capturedResult = processing;
          // Use setTimeout to ensure React has finished rendering/state updates
          setTimeout(async () => {
            console.log('📥 Calling downloadReadyXLSXWithData now...');
            try {
              await downloadReadyXLSXWithData(comparisonData, capturedResult);
              
              // Clear interval once download completes
              if (downloadInterval) {
                clearInterval(downloadInterval);
                downloadInterval = null;
              }
              
              updateProgress(100, 'Complete!');
              console.log('✅ Auto-download completed successfully');
            } catch (err) {
              // Clear interval on error
              if (downloadInterval) {
                clearInterval(downloadInterval);
                downloadInterval = null;
              }
              console.error('❌ Auto-download failed:', err);
            }
          }, 500);
        } else {
          throw new Error(compareData.error || 'Comparison failed');
        }
      } catch (compareError) {
        // Clear interval on error
        if (progressInterval) {
          clearInterval(progressInterval);
          progressInterval = null;
        }
        console.error('Master data comparison error:', compareError);
        // Don't fail the entire process if comparison fails
        // User can still download without comparison
      }
    } catch (e: any) {
      setError(e?.message || 'Processing failed');
      setProgress(0);
      setCurrentStep('');
    } finally {
      setIsProcessing(false);
    }
  }

  // Helper function to download with optional comparison data and result parameters
  async function downloadReadyXLSXWithData(
    comparisonData?: MasterDataComparisonResult | null,
    capturedResult?: ProcessingResult | null
  ) {
    console.log('📥 downloadReadyXLSXWithData called with comparisonData:', !!comparisonData, 'capturedResult:', !!capturedResult);
    
    // Use captured result if provided, otherwise fall back to state
    const resultToUse = capturedResult || result;
    
    if (!resultToUse) {
      console.warn('⚠️ No result available for download');
      return;
    }
    
    // Use provided comparison data, or fall back to state
    const dataToUse = comparisonData || comparisonResult;
    console.log('📊 Using comparison data:', !!dataToUse);
    
    // BASIC MODE: Use comparison result data if available (auto-compared), otherwise use original data
    let sourceData = dataToUse ? dataToUse.normalized_data : resultToUse.normalized_data;
    
    // CRITICAL: Apply Source* replacement before export
    if (sourceData && Array.isArray(sourceData) && sourceData.length > 0) {
      const sourceColumn = 'Source*';
      let replacedCount = 0;
      sourceData = sourceData.map((row: any, idx: number) => {
        const currentValue = row[sourceColumn];
        // Debug first few rows
        if (idx < 3) {
          console.log(`🔍 Row ${idx} Source* value:`, currentValue, `(type: ${typeof currentValue})`);
        }
        // Check for exact match, case-insensitive, and trim whitespace
        if (currentValue && String(currentValue).trim() === 'Online') {
          row[sourceColumn] = 'Digital';
          replacedCount++;
          if (idx < 3) {
            console.log(`✅ Row ${idx}: Replaced "Online" → "Digital"`);
          }
        }
        return row;
      });
      console.log(`🔄 Applied "Online" → "Digital" replacement before export: ${replacedCount} row(s) replaced`);
      
      // Verify first few rows after replacement
      if (sourceData.length > 0) {
        console.log('🔍 Sample Source* values after replacement:', 
          sourceData.slice(0, 3).map((r: any, i: number) => `Row ${i}: "${r[sourceColumn]}"`).join(', '));
      }
    }
    
    const sourceRows: any[] = sourceData as any[];
    console.log('📋 Source rows count:', sourceRows?.length || 0);
    
    if (!sourceRows || sourceRows.length === 0) {
      alert('No data available for export');
      return;
    }

    // OPTIMIZATION: If using comparison data, it's already normalized - no need for resolveCanonicalForRows
    // The comparison result already has correct make/model from master data matching
    const exportRows = sourceRows.map((r: any, index: number) => {
      // BASIC MODE: Clean format - no debug columns
      // Data from comparison result is already normalized, use it directly
      const out: any = {
        ...r,
        // Make and Model are already correct from comparison result
        'Make*': r['Make*'] || r['Make'] || '',
        'Model': r['Model'] || r['Model*'] || '',
      };
      
      // CRITICAL: Ensure Source* is "Digital" (final safety check)
      if (out['Source*'] && String(out['Source*']).trim() === 'Online') {
        out['Source*'] = 'Digital';
        if (index < 3) {
          console.log(`🔄 Final safety check: Row ${index} Source* changed to "Digital"`);
        }
      }
      
      delete out._confidence_overall;
      delete out._reasons;
      delete out.normalized_make;
      delete out.normalized_model;
      return out;
    });
    
    // Final verification before export
    const sourceValues = exportRows.slice(0, 5).map((r: any) => r['Source*']);
    console.log('🔍 Final export Source* values (first 5 rows):', sourceValues);

    const wb = XLSX.utils.book_new();
    // Reconstruct rows to include ONLY ContactPlus headers in correct order (CLEAN FORMAT)
    const toContactBulkRow = (row: any) => {
      const get = (k: string) => (row && row[k] != null ? String(row[k]) : "").trim();
      const clamp = (s: string, n: number) => (s ? s.slice(0, n) : "");
      const subSourceFromSelection = (() => {
        if (!dataSource) return '';
        switch (dataSource) {
          case 'olx': return 'OLX';
          case 'cardekho': return 'CarDekho';
          case 'gaadi': return 'Gaadi';
          case 'igwheels': return 'igWheels';
          case 'carwale': return 'CarWale';
          case 'cartrade': return 'CarTrade';
          case 'cars24': return 'Cars24';
          case 'spinny': return 'Spinny';
          case 'droom': return 'Droom';
          case 'justdial': return 'JustDial';
          case 'other': return 'Other';
          default: return '';
        }
      })();
      const out: any = {};
      out["Location*"] = get("Location*");
      out["Branch/Dealer Code*"] = get("Branch/Dealer Code*");
      out["Employee Name*"] = get("Employee Name*");
      out["Contact Date (DD-MM-YYYY)*"] = get("Contact Date (DD-MM-YYYY)*");
      out["First Name* (40 Characters)"] = clamp(get("First Name*"), 40);
      out["Last Name (40 Characters)"] = clamp(get("Last Name"), 40);
      out["Mobile Number* (10 numerical)"] = get("Mobile Number* (10 numerical)");
      out["Alternate Mobile Number (10 numerical)"] = "";
      out["Email ID"] = get("Email ID");
      out["Make*"] = get("Make*");
      out["Model*"] = get("Model");
      // BASIC MODE: No debug columns (LLM Output Model, Match Status, Match Confidence)
      // CRITICAL: Use Source* from row (should be "Digital" after replacement), fallback to "Digital" if missing
      const sourceValue = get("Source*") || "Digital";
      out["Source*"] = sourceValue === "Online" ? "Digital" : sourceValue;
      out["Sub Source*"] = subSourceFromSelection;
      out["Enquiry Segment"] = "";
      out["Customer Type"] = "";
      out["Company Name (50 Characters)"] = clamp(get("Company Name (50 Characters)"), 50);
      out["PIN Code (6 numerical)"] = get("Pincode");
      out["Customer Budget Min"] = "";
      out["Customer Budget Max"] = "";
      out["Retail Fianace Type"] = "";
      out["Expected Plan"] = "";
      return out;
    };
    const filteredRows = exportRows.map(toContactBulkRow);
    const ws = XLSX.utils.json_to_sheet(filteredRows, { header: [...CONTACT_BULK_UPLOAD_COLUMNS] as unknown as string[] });
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const filename = resultToUse.ready_data?.length ? 'ready_to_import.xlsx' : 'all_normalized_data.xlsx';
    
    // Download the file (force download, don't open)
    console.log('📥 Creating download link for:', filename);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.target = '_self'; // Don't open in new tab
    link.rel = 'noopener noreferrer'; // Security
    link.style.display = 'none';
    document.body.appendChild(link);
    
    console.log('📥 Clicking download link...');
    link.click();
    
    // Cleanup
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      console.log('🧹 Cleaned up download link');
    }, 100);
    
    // Show success message
    console.log('✅ Setting success message to true');
    setShowDownloadSuccess(true);
    console.log('✅ showDownloadSuccess state updated');
    
    // Store in sessionStorage to persist across Fast Refresh
    sessionStorage.setItem('downloadSuccess', Date.now().toString());
    
    setTimeout(() => {
      console.log('⏰ Hiding success message after 5 seconds');
      setShowDownloadSuccess(false);
      sessionStorage.removeItem('downloadSuccess');
    }, 5000); // Hide after 5 seconds
    
    console.log('✅ Download triggered:', filename);
  }

  // Wrapper function for button click (uses state)
  async function downloadReadyXLSX() {
    await downloadReadyXLSXWithData(comparisonResult);
  }

  // Removed auto-processing - user must click "Optimize My File" button

  // Restore success message after Fast Refresh (development only)
  useEffect(() => {
    const downloadSuccessTime = sessionStorage.getItem('downloadSuccess');
    if (downloadSuccessTime) {
      const elapsed = Date.now() - parseInt(downloadSuccessTime);
      if (elapsed < 5000) {
        // Still within 5 second window
        setShowDownloadSuccess(true);
        const remaining = 5000 - elapsed;
        setTimeout(() => {
          setShowDownloadSuccess(false);
          sessionStorage.removeItem('downloadSuccess');
        }, remaining);
      } else {
        // Expired, clean up
        sessionStorage.removeItem('downloadSuccess');
      }
    }
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      {/* How It Works */}
      <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-lg transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
        <CardHeader>
          <CardTitle className="text-center">How It Works</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
            <div className="flex items-center gap-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-white/10 dark:bg-black/20">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15">
                <CloudUpload className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold">1. Upload</div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300">Upload your Excel/CSV lead file</div>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-white/10 dark:bg-black/20">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15">
                <FileSpreadsheet className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold">2. Optimize</div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300">We clean and normalize to ContactPlus</div>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-white/10 dark:bg-black/20">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15">
                <Download className="h-5 w-5 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold">3. Upload to CYEPRO</div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300">Download and bulk upload in CYEPRO</div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Upload + Vendor + CTA */}
      <Card className="border border-neutral-200 bg-white text-neutral-900 shadow-lg transition-colors dark:border-white/10 dark:bg-white/4 dark:text-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" />
            Upload Your Lead File
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <UploadZone onFileSelect={handleFileSelect} />

          {/* Source buttons */}
          <div className="space-y-2">
            <div className="text-sm text-neutral-600 dark:text-neutral-300">Where did you get these leads from?</div>
            <div className="flex flex-wrap gap-2">
              {[
                { key: 'cardekho', label: 'CarDekho' },
                { key: 'gaadi', label: 'Gaadi' },
                { key: 'igwheels', label: 'igWheels' },
                { key: 'carwale', label: 'CarWale' },
                { key: 'cartrade', label: 'CarTrade' },
                { key: 'cars24', label: 'Cars24' },
                { key: 'spinny', label: 'Spinny' },
                { key: 'droom', label: 'Droom' },
                { key: 'olx', label: 'OLX' },
                { key: 'justdial', label: 'JustDial' },
                { key: 'other', label: 'Other' },
              ].map((opt) => (
                <Button
                  key={opt.key}
                  type="button"
                  variant={dataSource === (opt.key as DataSource) ? 'default' : 'outline'}
                  onClick={() => setDataSource(opt.key as DataSource)}
                  className={dataSource === (opt.key as DataSource)
                    ? 'bg-primary text-white hover:bg-[#b20710]'
                    : undefined}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          {/* Progress Bar */}
          {isProcessing && (
            <div className="w-full space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-neutral-600 dark:text-neutral-400">
                  {currentStep}
                </span>
                <span className="font-medium text-neutral-900 dark:text-white">
                  {Math.round(progress)}%
                </span>
              </div>
              <Progress value={progress} className="h-2" />
            </div>
          )}
   
          {/* Actions - BASIC MODE: Simple Download Button */}
          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <Button
              onClick={processFile}
              disabled={!file || isProcessing}
              className="bg-primary text-white hover:bg-[#b20710]"
            >
              {isProcessing ? 'Optimizing…' : 'Optimize My File'}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            
            {/* BASIC MODE: Single Download Button (for re-downloading) */}
            <Button
              onClick={downloadReadyXLSX}
              disabled={!result || isProcessing}
              variant="outline"
              className="border-neutral-300 text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
            >
              <Download className="mr-2 h-4 w-4" />
              Download XLSX
            </Button>
          </div>

          {(!file) && (
            <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              Upload a file to begin.
            </div>
          )}
          {error && <div className="text-sm text-red-600 dark:text-red-400">{error}</div>}
        </CardContent>
      </Card>

      {/* Success Message with Animation */}
      {showDownloadSuccess && (
        <div className="fixed bottom-8 right-8 z-50 animate-in slide-in-from-bottom-5 fade-in duration-500">
          <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 px-6 py-4 shadow-lg dark:border-green-500/40 dark:bg-green-500/10">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 dark:bg-green-500/20">
              <CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400 animate-in zoom-in duration-300" />
            </div>
            <div>
              <div className="text-sm font-semibold text-green-900 dark:text-green-200">
                Download Complete!
              </div>
              <div className="text-xs text-green-700 dark:text-green-300">
                Your file has been downloaded successfully
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


